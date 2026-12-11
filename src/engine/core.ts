import { z, ZodError } from "zod";
import type { Store } from "./store";
import { newId, nowTs } from "./store";
import type { Id, Op, User } from "./types";
import { isISODate } from "@/lib/dates";

export class AppError extends Error {
  constructor(public status: number, message: string, public data?: unknown) {
    super(message);
  }
}
export const notFound = (what = "Record") => new AppError(404, `${what} not found`);
export const bad = (msg: string, data?: unknown) => new AppError(400, msg, data);

export type Ctx = {
  store: Store;
  user: User;
  projectId: Id;
  params: Record<string, string>;
  query: URLSearchParams;
  body: unknown;
  /** Changes collected during a request and written together at the end (one atomic batch). */
  ops: Op[];
  /** Reverts in-memory changes if the request fails part-way. */
  undo: (() => void)[];
  log: (entity: string, entityId: Id | null, action: string, summary: string) => void;
};

export function parse<T extends z.ZodType>(ctx: Ctx, schema: T): z.infer<T> {
  return schema.parse(ctx.body ?? {});
}

export function idParam(ctx: Ctx, name = "id"): Id {
  const n = Number(ctx.params[name]);
  if (!Number.isFinite(n)) throw bad("Invalid id");
  return n;
}

export function errorMessage(e: unknown): { status: number; error: string; data?: unknown } {
  if (e instanceof AppError) return { status: e.status, error: e.message, data: e.data };
  if (e instanceof ZodError) {
    const issue = e.issues[0];
    const field = issue?.path?.join(".");
    return { status: 400, error: field ? `${field}: ${issue.message}` : issue?.message ?? "Invalid input" };
  }
  console.error(e);
  return { status: 500, error: e instanceof Error ? e.message : String(e) };
}

/** Stage a record change: applied to memory at once, persisted with the request's batch. */
export function put<T extends { id: Id }>(ctx: Ctx, coll: Op["coll"], row: T | null, id?: Id) {
  const op = { coll, id: row ? row.id : id!, data: row } as Op;
  ctx.ops.push(op);
  // Make the change visible to the rest of this request immediately.
  const m = (coll === "projects" ? ctx.store.projects : ctx.store.col(coll as never)) as Map<Id, unknown>;
  const had = m.has(op.id);
  const prev = m.get(op.id);
  if (row) m.set(op.id, row);
  else m.delete(op.id);
  ctx.undo.push(() => {
    if (had) m.set(op.id, prev);
    else m.delete(op.id);
  });
  ctx.store.version++;
}

export function makeLogger(store: Store, user: User, projectId: Id | null) {
  return (entity: string, entityId: Id | null, action: string, summary: string) =>
    store.addActivity({
      id: newId(),
      project_id: projectId,
      user: user.display_name || user.username,
      entity,
      entity_id: entityId,
      ref: entityId !== null ? `${entity}:${entityId}` : null,
      action,
      summary,
      created_at: nowTs(),
    });
}

export const active = <T extends { deleted_at?: string | null }>(r: T) => !r.deleted_at;

// ---- zod pieces ---------------------------------------------------------------
export const zDate = z.string().refine(isISODate, "must be a valid date");
export const zOptDate = z.union([zDate, z.null()]).optional();
export const zPaise = z.number().int("must be a whole number of paise").min(0, "can't be negative").max(9e14);
export const zOptPaise = z.union([zPaise, z.null()]).optional();
export const zOptText = (max = 2000) =>
  z.union([z.string().max(max), z.null()]).optional().transform((v) => (typeof v === "string" ? v.trim() || null : v ?? null));
export const zId = z.number().int().positive();

// ---- derived balances (cached per store version) --------------------------------
type Balances = { paidDirect: Map<Id, number>; paidAdjusted: Map<Id, number>; advanceUsed: Map<Id, number> };
let cache: { store: Store; version: number; b: Balances } | null = null;

export function balances(store: Store): Balances {
  if (cache && cache.store === store && cache.version === store.version) return cache.b;
  const payments = store.col("payments");
  const expenses = store.col("expenses");
  const paidDirect = new Map<Id, number>();
  const paidAdjusted = new Map<Id, number>();
  const advanceUsed = new Map<Id, number>();
  for (const p of payments.values()) {
    if (p.deleted_at || p.kind !== "payment" || p.expense_id === null) continue;
    paidDirect.set(p.expense_id, (paidDirect.get(p.expense_id) ?? 0) + p.amount_paise);
  }
  for (const a of store.col("adjustments").values()) {
    if (a.deleted_at) continue;
    const adv = payments.get(a.advance_id);
    if (!adv || adv.deleted_at) continue;
    paidAdjusted.set(a.expense_id, (paidAdjusted.get(a.expense_id) ?? 0) + a.amount_paise);
    const e = expenses.get(a.expense_id);
    if (e && !e.deleted_at) advanceUsed.set(a.advance_id, (advanceUsed.get(a.advance_id) ?? 0) + a.amount_paise);
  }
  const b = { paidDirect, paidAdjusted, advanceUsed };
  cache = { store, version: store.version, b };
  return b;
}

/** Amount paid against a bill = direct payments + advance adjustments. */
export function paidOf(store: Store, expenseId: Id) {
  const b = balances(store);
  return (b.paidDirect.get(expenseId) ?? 0) + (b.paidAdjusted.get(expenseId) ?? 0);
}
export function advanceBalance(store: Store, advanceId: Id) {
  const adv = store.col("payments").get(advanceId);
  if (!adv) return 0;
  return adv.amount_paise - (balances(store).advanceUsed.get(advanceId) ?? 0);
}

export function sum<T>(arr: Iterable<T>, f: (t: T) => number) {
  let s = 0;
  for (const x of arr) s += f(x);
  return s;
}
