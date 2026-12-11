import { z } from "zod";
import type { Ctx } from "./core";
import { AppError, bad, notFound, put, paidOf, advanceBalance, zDate, zOptDate, zOptPaise, zOptText, zId, zPaise } from "./core";
import { CategoryIndex, loadCategories, assertCategory, restoreCategory } from "./categories";
import { newId, nowTs, type Store } from "./store";
import type { Expense, Id } from "./types";
import { COST_TYPE_VALUES, PAYMENT_METHOD_VALUES, type CostType } from "@/lib/constants";
import { formatINR, lineTotal, paymentStatus, type PaymentStatus } from "@/lib/money";
import { formatDate, todayISO } from "@/lib/dates";

export const expenseInput = z.object({
  title: z.string().trim().min(1, "Expense name is required").max(200),
  category_id: zId,
  date: zDate,
  amount_paise: zOptPaise,
  quantity_milli: z.union([z.number().int().min(0), z.null()]).optional(),
  unit: zOptText(40),
  unit_price_paise: zOptPaise,
  supplier_id: z.union([zId, z.null()]).optional(),
  supplier_name: zOptText(120),
  cost_type: z.union([z.enum(COST_TYPE_VALUES), z.null()]).optional(),
  description: zOptText(4000),
  remarks: zOptText(4000),
  due_date: zOptDate,
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  initial_payment: z
    .object({ amount_paise: zPaise, method: z.enum(PAYMENT_METHOD_VALUES).default("cash"), reference: zOptText(120), date: zOptDate })
    .nullable()
    .optional(),
  force: z.boolean().optional(),
});
export type ExpenseInput = z.infer<typeof expenseInput>;
export type ExpenseInputRaw = z.input<typeof expenseInput>;
export const expenseUpdate = expenseInput.partial().omit({ initial_payment: true });

export type ExpenseRow = Omit<Expense, "project_id" | "created_by"> & {
  supplier_name: string | null; supplier_kind: string | null; paid: number; remaining: number; status: PaymentStatus;
  attachment_count: number; category_path: string; section_id: Id; section_name: string;
};

export function resolveSupplier(ctx: Ctx, input: { supplier_id?: Id | null; supplier_name?: string | null }): Id | null {
  if (input.supplier_id) {
    if (!ctx.store.col("suppliers").get(input.supplier_id)) throw notFound("Supplier");
    return input.supplier_id;
  }
  const name = input.supplier_name?.trim();
  if (!name) return null;
  const found = [...ctx.store.col("suppliers").values()].filter((s) => !s.deleted_at && s.name.toLowerCase() === name.toLowerCase()).sort((a, b) => a.id - b.id)[0];
  if (found) return found.id;
  const ts = nowTs();
  const id = newId();
  put(ctx, "suppliers", { id, project_id: ctx.projectId, name, kind: "supplier", phone: null, service: null, address: null, notes: null, daily_wage_paise: null, is_active: 1, created_at: ts, updated_at: ts, deleted_at: null });
  return id;
}

function computeAmount(input: { amount_paise?: number | null; quantity_milli?: number | null; unit_price_paise?: number | null }): number {
  const q = input.quantity_milli;
  const p = input.unit_price_paise;
  if (q !== null && q !== undefined && p !== null && p !== undefined) return lineTotal(q, p);
  if (input.amount_paise === null || input.amount_paise === undefined) throw bad("Enter the amount, or both quantity and price per unit");
  return input.amount_paise;
}

function inferCostType(ctx: Ctx, categoryId: Id, supplierId: Id | null, given?: CostType | null): CostType {
  if (given) return given;
  const fromCat = new CategoryIndex(loadCategories(ctx.store)).costType(categoryId);
  if (fromCat) return fromCat;
  if (supplierId) {
    const kind = ctx.store.col("suppliers").get(supplierId)?.kind;
    if (kind === "labour") return "labour";
    if (kind === "contractor") return "service";
  }
  return "material";
}

function cleanTags(tags: string[]) {
  return [...new Map(tags.map((t) => [t.trim().toLowerCase(), t.trim()])).values()].filter(Boolean);
}

export function findDuplicate(store: Store, e: { title: string; date: string; amount_paise: number; supplier_id: Id | null }, excludeId?: Id) {
  for (const x of store.col("expenses").values()) {
    if (x.deleted_at || x.id === excludeId) continue;
    if (x.date !== e.date || x.amount_paise !== e.amount_paise) continue;
    if (x.title.toLowerCase() === e.title.trim().toLowerCase() || (e.supplier_id !== null && x.supplier_id === e.supplier_id)) return x;
  }
  return undefined;
}

export function createExpense(ctx: Ctx, raw: ExpenseInputRaw): Id {
  const input = expenseInput.parse(raw);
  assertCategory(ctx.store, input.category_id);
  const supplierId = resolveSupplier(ctx, input);
  const amount = computeAmount(input);
  if (!input.force) {
    const dupe = findDuplicate(ctx.store, { title: input.title, date: input.date, amount_paise: amount, supplier_id: supplierId });
    if (dupe) throw new AppError(409, `Looks like a duplicate of "${dupe.title}" (${formatINR(dupe.amount_paise)} on ${formatDate(dupe.date)}).`, { duplicate: { id: dupe.id, title: dupe.title } });
  }
  const ts = nowTs();
  const id = newId();
  put(ctx, "expenses", {
    id, project_id: ctx.projectId, category_id: input.category_id, title: input.title.trim(), description: input.description ?? null, date: input.date,
    quantity_milli: input.quantity_milli ?? null, unit: input.unit ?? null, unit_price_paise: input.unit_price_paise ?? null, amount_paise: amount,
    supplier_id: supplierId, cost_type: inferCostType(ctx, input.category_id, supplierId, input.cost_type), due_date: input.due_date ?? null,
    remarks: input.remarks ?? null, tags: cleanTags(input.tags ?? []), created_by: ctx.user.id, created_at: ts, updated_at: ts, deleted_at: null,
  });
  const ip = input.initial_payment;
  if (ip && ip.amount_paise > 0) {
    if (ip.amount_paise > amount) throw bad(`Amount paid (${formatINR(ip.amount_paise)}) can't be more than the total (${formatINR(amount)}). Record extra money as an advance instead.`);
    put(ctx, "payments", {
      id: newId(), project_id: ctx.projectId, kind: "payment", expense_id: id, supplier_id: supplierId, date: ip.date ?? input.date, amount_paise: ip.amount_paise,
      method: ip.method, reference: ip.reference ?? null, remarks: null, created_at: ts, updated_at: ts, deleted_at: null,
    });
  }
  return id;
}

export function updateExpense(ctx: Ctx, id: Id, input: z.infer<typeof expenseUpdate>) {
  const cur = ctx.store.col("expenses").get(id);
  if (!cur || cur.deleted_at) throw notFound("Expense");
  const def = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined));
  const merged = { ...cur, ...def } as Expense & typeof input;
  if (input.category_id) assertCategory(ctx.store, input.category_id);
  let supplierId = cur.supplier_id;
  if ("supplier_id" in input || "supplier_name" in input) supplierId = resolveSupplier(ctx, { supplier_id: input.supplier_id ?? null, supplier_name: input.supplier_name ?? null });
  let amount = cur.amount_paise;
  if ("amount_paise" in input || "quantity_milli" in input || "unit_price_paise" in input) {
    amount = computeAmount({ amount_paise: merged.amount_paise ?? null, quantity_milli: merged.quantity_milli ?? null, unit_price_paise: merged.unit_price_paise ?? null });
  }
  const paid = paidOf(ctx.store, id);
  if (amount < paid) throw bad(`The total can't be less than what is already paid (${formatINR(paid)}). Remove or edit a payment first.`);
  if (input.force !== true && ("amount_paise" in input || "date" in input || "title" in input)) {
    const dupe = findDuplicate(ctx.store, { title: merged.title, date: merged.date, amount_paise: amount, supplier_id: supplierId }, id);
    if (dupe) throw new AppError(409, `Looks like a duplicate of "${dupe.title}" (${formatINR(dupe.amount_paise)} on ${formatDate(dupe.date)}).`, { duplicate: { id: dupe.id, title: dupe.title } });
  }
  const next: Expense = {
    ...cur,
    category_id: merged.category_id, title: merged.title.trim(), description: merged.description ?? null, date: merged.date,
    quantity_milli: merged.quantity_milli ?? null, unit: merged.unit ?? null, unit_price_paise: merged.unit_price_paise ?? null, amount_paise: amount,
    supplier_id: supplierId, cost_type: (merged.cost_type ?? cur.cost_type ?? "material") as CostType, due_date: merged.due_date ?? null,
    remarks: merged.remarks ?? null, tags: input.tags ? cleanTags(input.tags) : cur.tags, updated_at: nowTs(),
  };
  put(ctx, "expenses", next);
  return { before: cur, after: next };
}

// ---- listing -------------------------------------------------------------------
export type ExpenseFilters = {
  q?: string | null; categoryId?: Id | null; categoryIds?: Id[] | null; from?: string | null; to?: string | null; status?: string | null;
  supplierId?: Id | null; costType?: string | null; tag?: string | null; receipts?: "with" | "without" | null; overdue?: boolean; ids?: Id[] | null; deleted?: boolean;
};

export function filtersFromSearch(sp: URLSearchParams): ExpenseFilters {
  const num = (k: string) => {
    const v = sp.get(k);
    const n = v ? Number(v) : NaN;
    return Number.isFinite(n) ? n : null;
  };
  const r = sp.get("receipts");
  return {
    q: sp.get("q"), categoryId: num("category"), from: sp.get("from"), to: sp.get("to"), status: sp.get("status"), supplierId: num("supplier"),
    costType: sp.get("costType"), tag: sp.get("tag"), receipts: r === "with" || r === "without" ? r : null, overdue: sp.get("overdue") === "1",
    ids: sp.get("ids") ? sp.get("ids")!.split(",").map(Number).filter(Number.isFinite) : null,
  };
}

function decorate(store: Store, e: Expense, idx: CategoryIndex, attCount: Map<Id, number>): ExpenseRow {
  const paid = Math.min(paidOf(store, e.id), e.amount_paise);
  const sup = e.supplier_id ? store.col("suppliers").get(e.supplier_id) : undefined;
  const top = idx.topLevelOf(e.category_id);
  const { project_id, created_by, ...rest } = e;
  void project_id;
  void created_by;
  return {
    ...rest, tags: e.tags ?? [], supplier_name: sup?.name ?? null, supplier_kind: sup?.kind ?? null, paid, remaining: e.amount_paise - paid,
    status: paymentStatus(e.amount_paise, paid), attachment_count: attCount.get(e.id) ?? 0, category_path: idx.path(e.category_id),
    section_id: top, section_name: idx.byId.get(top)?.name ?? "",
  };
}

export function listExpenses(store: Store, f: ExpenseFilters, opts: { sort?: string | null; dir?: string | null; limit?: number | null; offset?: number } = {}) {
  const cats = loadCategories(store, true);
  const idx = new CategoryIndex(cats);
  const attCount = new Map<Id, number>();
  for (const a of store.col("attachments").values()) if (!a.deleted_at && a.expense_id) attCount.set(a.expense_id, (attCount.get(a.expense_id) ?? 0) + 1);
  const catIds = f.categoryIds ?? (f.categoryId ? idx.subtree(f.categoryId) : null);
  const catSet = catIds ? new Set(catIds) : null;
  const idSet = f.ids ? new Set(f.ids) : null;
  const q = f.q?.trim().toLowerCase() || null;
  const qCats = q ? new Set(cats.filter((c) => idx.path(c.id).toLowerCase().includes(q)).map((c) => c.id)) : null;
  const qAmount = q && /^[\d,.₹\s]+$/.test(q) && /\d/.test(q) ? Math.round(parseFloat(q.replace(/[₹,\s]/g, "")) * 100) : null;
  const refsByExpense = new Map<Id, string>();
  if (q) for (const p of store.col("payments").values()) if (!p.deleted_at && p.expense_id && p.reference) refsByExpense.set(p.expense_id, (refsByExpense.get(p.expense_id) ?? "") + " " + p.reference.toLowerCase());
  const today = todayISO();

  const rows: ExpenseRow[] = [];
  for (const e of store.col("expenses").values()) {
    if (f.deleted ? !e.deleted_at : !!e.deleted_at) continue;
    if (catSet && !catSet.has(e.category_id)) continue;
    if (idSet && !idSet.has(e.id)) continue;
    if (f.from && e.date < f.from) continue;
    if (f.to && e.date > f.to) continue;
    if (f.supplierId && e.supplier_id !== f.supplierId) continue;
    if (f.costType && e.cost_type !== f.costType) continue;
    if (f.tag && !(e.tags ?? []).includes(f.tag)) continue;
    const ac = attCount.get(e.id) ?? 0;
    if (f.receipts === "with" && !ac) continue;
    if (f.receipts === "without" && ac) continue;
    if (q) {
      const sup = e.supplier_id ? store.col("suppliers").get(e.supplier_id)?.name ?? "" : "";
      const hay = [e.title, e.description, e.remarks, e.unit, sup, ...(e.tags ?? []), refsByExpense.get(e.id)].filter(Boolean).join(" ").toLowerCase();
      if (!hay.includes(q) && !qCats!.has(e.category_id) && !(qAmount !== null && e.amount_paise === qAmount)) continue;
    }
    const row = decorate(store, e, idx, attCount);
    const st = f.status;
    if (st === "paid" && row.paid < row.amount_paise) continue;
    if (st === "partial" && !(row.paid > 0 && row.paid < row.amount_paise)) continue;
    if (st === "unpaid" && !(row.paid <= 0 && row.amount_paise > 0)) continue;
    if (st === "pending" && !(row.paid < row.amount_paise)) continue;
    if (f.overdue && !(row.remaining > 0 && row.due_date && row.due_date < today)) continue;
    rows.push(row);
  }

  const dir = opts.dir === "asc" ? 1 : -1;
  const key = opts.sort ?? "date";
  const cmpVal = (r: ExpenseRow): string | number => {
    switch (key) {
      case "amount": return r.amount_paise;
      case "title": return r.title.toLowerCase();
      case "category": return r.category_path.toLowerCase();
      case "supplier": return (r.supplier_name ?? "").toLowerCase();
      case "remaining": return r.remaining;
      case "created": return r.created_at;
      case "due": return r.due_date ?? "";
      default: return r.date;
    }
  };
  rows.sort((a, b) => {
    const x = cmpVal(a), y = cmpVal(b);
    if (x < y) return -dir;
    if (x > y) return dir;
    if (a.date !== b.date) return a.date < b.date ? -dir : dir;
    return (a.id - b.id) * dir;
  });
  const totals = {
    count: rows.length,
    amount: rows.reduce((s, r) => s + r.amount_paise, 0),
    paid: rows.reduce((s, r) => s + r.paid, 0),
    remaining: rows.reduce((s, r) => s + r.remaining, 0),
  };
  const off = Math.max(0, opts.offset ?? 0);
  return { rows: opts.limit ? rows.slice(off, off + opts.limit) : rows, totals };
}

export function advancesForSupplier(store: Store, supplierId: Id) {
  return [...store.col("payments").values()]
    .filter((p) => !p.deleted_at && p.kind === "advance" && p.supplier_id === supplierId)
    .sort((a, b) => (a.date === b.date ? a.id - b.id : a.date < b.date ? -1 : 1))
    .map((p) => {
      const available = advanceBalance(store, p.id);
      return { id: p.id, date: p.date, amount_paise: p.amount_paise, method: p.method, reference: p.reference, remarks: p.remarks, adjusted: p.amount_paise - available, available };
    });
}

export async function getExpense(ctx: Ctx, id: Id) {
  const store = ctx.store;
  let row = listExpenses(store, { ids: [id] }).rows[0];
  if (!row) row = listExpenses(store, { ids: [id], deleted: true }).rows[0];
  if (!row) throw notFound("Expense");
  const payments = [...store.col("payments").values()]
    .filter((p) => p.expense_id === id && !p.deleted_at)
    .sort((a, b) => (a.date === b.date ? a.id - b.id : a.date < b.date ? -1 : 1))
    .map((p) => ({ id: p.id, kind: p.kind, date: p.date, amount_paise: p.amount_paise, method: p.method, reference: p.reference, remarks: p.remarks, created_at: p.created_at }));
  const adjustments = [...store.col("adjustments").values()]
    .filter((a) => a.expense_id === id && !a.deleted_at)
    .map((a) => ({ a, adv: store.col("payments").get(a.advance_id) }))
    .filter(({ adv }) => adv && !adv.deleted_at)
    .map(({ a, adv }) => ({ id: a.id, date: a.date, amount_paise: a.amount_paise, remarks: a.remarks, advance_id: a.advance_id, advance_date: adv!.date, advance_method: adv!.method, advance_amount: adv!.amount_paise }));
  const attachments = [...store.col("attachments").values()]
    .filter((a) => a.expense_id === id && !a.deleted_at)
    .sort((a, b) => a.id - b.id)
    .map((a) => ({ id: a.id, original_name: a.original_name, mime: a.mime, size_bytes: a.size_bytes, created_at: a.created_at }));
  const history = (await store.listActivity({ limit: 100, ref: `expense:${id}` })).map((h) => ({ id: h.id, action: h.action, summary: h.summary, created_at: h.created_at, username: h.user }));
  const availableAdvances = row.supplier_id ? advancesForSupplier(store, row.supplier_id).filter((a) => a.available > 0) : [];
  return { expense: row, payments, adjustments, attachments, history, availableAdvances };
}

export function softDeleteExpenses(ctx: Ctx, ids: Id[]) {
  const ts = nowTs();
  let count = 0;
  const set = new Set(ids);
  for (const id of ids) {
    const e = ctx.store.col("expenses").get(id);
    if (!e || e.deleted_at) continue;
    put(ctx, "expenses", { ...e, deleted_at: ts });
    count++;
  }
  for (const a of ctx.store.col("attendance").values()) if (a.expense_id && set.has(a.expense_id)) put(ctx, "attendance", { ...a, expense_id: null });
  return { ts, count };
}

export function restoreExpenses(ctx: Ctx, ids: Id[]) {
  const warnings: string[] = [];
  let restored = 0;
  for (const id of ids) {
    const e = ctx.store.col("expenses").get(id);
    if (!e || !e.deleted_at) continue;
    const cat = ctx.store.col("categories").get(e.category_id);
    if (cat?.deleted_at) {
      restoreCategory(ctx, e.category_id);
      warnings.push(`Section of "${e.title}" was in the recycle bin and has been restored too.`);
    }
    put(ctx, "expenses", { ...e, deleted_at: null, updated_at: nowTs() });
    for (const a of [...ctx.store.col("adjustments").values()]) {
      if (a.expense_id !== id || a.deleted_at) continue;
      if (advanceBalance(ctx.store, a.advance_id) < 0) {
        put(ctx, "adjustments", { ...a, deleted_at: nowTs() });
        warnings.push(`An advance adjustment on "${e.title}" was removed because that advance has since been used elsewhere.`);
      }
    }
    restored++;
  }
  return { restored, warnings };
}

export function duplicateExpense(ctx: Ctx, id: Id, date?: string) {
  const e = ctx.store.col("expenses").get(id);
  if (!e || e.deleted_at) throw notFound("Expense");
  const ts = nowTs();
  const newIdv = newId();
  put(ctx, "expenses", { ...e, id: newIdv, date: date ?? e.date, due_date: null, created_by: ctx.user.id, created_at: ts, updated_at: ts, deleted_at: null, tags: [...(e.tags ?? [])] });
  return newIdv;
}
