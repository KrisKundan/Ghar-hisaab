import { z } from "zod";
import type { Ctx } from "./core";
import { bad, notFound, put, paidOf, advanceBalance, zDate, zId, zOptText, zPaise } from "./core";
import { newId, nowTs } from "./store";
import type { Id, Payment } from "./types";
import { PAYMENT_METHOD_VALUES } from "@/lib/constants";
import { formatINR } from "@/lib/money";

export const paymentInput = z.object({
  kind: z.enum(["payment", "advance"]).default("payment"),
  expense_id: z.union([zId, z.null()]).optional(),
  supplier_id: z.union([zId, z.null()]).optional(),
  date: zDate,
  amount_paise: zPaise.refine((v) => v > 0, "must be more than zero"),
  method: z.enum(PAYMENT_METHOD_VALUES).default("cash"),
  reference: zOptText(120),
  remarks: zOptText(2000),
});
export const paymentUpdate = paymentInput.pick({ date: true, amount_paise: true, method: true, reference: true, remarks: true }).partial();

function bill(ctx: Ctx, expenseId: Id) {
  const e = ctx.store.col("expenses").get(expenseId);
  if (!e || e.deleted_at) throw notFound("Expense");
  const paid = paidOf(ctx.store, e.id);
  return { ...e, paid, remaining: e.amount_paise - paid };
}

export function createPayment(ctx: Ctx, raw: z.input<typeof paymentInput>): Id {
  const input = paymentInput.parse(raw);
  const ts = nowTs();
  const base = { id: newId(), project_id: ctx.projectId, date: input.date, amount_paise: input.amount_paise, method: input.method, reference: input.reference ?? null, remarks: input.remarks ?? null, created_at: ts, updated_at: ts, deleted_at: null };
  if (input.kind === "payment") {
    if (!input.expense_id) throw bad("Choose the expense this payment is for");
    const e = bill(ctx, input.expense_id);
    if (input.amount_paise > e.remaining) {
      throw bad(e.remaining <= 0 ? `"${e.title}" is already fully paid.` : `Only ${formatINR(e.remaining)} is pending on "${e.title}". Record extra money as an advance to the supplier instead.`);
    }
    put<Payment>(ctx, "payments", { ...base, kind: "payment", expense_id: e.id, supplier_id: e.supplier_id });
    return base.id;
  }
  if (!input.supplier_id) throw bad("Choose who the advance was paid to");
  const s = ctx.store.col("suppliers").get(input.supplier_id);
  if (!s || s.deleted_at) throw notFound("Supplier");
  put<Payment>(ctx, "payments", { ...base, kind: "advance", expense_id: null, supplier_id: s.id });
  return base.id;
}

export function updatePayment(ctx: Ctx, id: Id, input: z.infer<typeof paymentUpdate>) {
  const p = ctx.store.col("payments").get(id);
  if (!p || p.deleted_at) throw notFound("Payment");
  const amount = input.amount_paise ?? p.amount_paise;
  if (p.kind === "payment" && p.expense_id) {
    const e = bill(ctx, p.expense_id);
    const max = e.remaining + p.amount_paise;
    if (amount > max) throw bad(`This payment can be at most ${formatINR(max)} (the bill total minus other payments).`);
  } else {
    const used = p.amount_paise - advanceBalance(ctx.store, id);
    if (amount < used) throw bad(`${formatINR(used)} of this advance is already adjusted against bills, so it can't be reduced below that.`);
  }
  put(ctx, "payments", {
    ...p, date: input.date ?? p.date, amount_paise: amount, method: input.method ?? p.method,
    reference: input.reference !== undefined ? input.reference : p.reference, remarks: input.remarks !== undefined ? input.remarks : p.remarks, updated_at: nowTs(),
  });
  return p;
}

export function deletePayment(ctx: Ctx, id: Id) {
  const p = ctx.store.col("payments").get(id);
  if (!p || p.deleted_at) throw notFound("Payment");
  if (p.kind === "advance") {
    const used = p.amount_paise - advanceBalance(ctx.store, id);
    if (used > 0) throw bad(`${formatINR(used)} of this advance is adjusted against bills. Remove those adjustments first.`);
  }
  put(ctx, "payments", { ...p, deleted_at: nowTs() });
  return p;
}

export function restorePayment(ctx: Ctx, id: Id) {
  const p = ctx.store.col("payments").get(id);
  if (!p || !p.deleted_at) throw notFound("Payment");
  if (p.kind === "payment" && p.expense_id) {
    const e = ctx.store.col("expenses").get(p.expense_id);
    if (e?.deleted_at) throw bad("Restore the expense first — this payment belongs to an expense in the recycle bin.");
    const b = bill(ctx, p.expense_id);
    if (p.amount_paise > b.remaining) throw bad(`Can't restore: the bill now has only ${formatINR(b.remaining)} pending.`);
  }
  put(ctx, "payments", { ...p, deleted_at: null, updated_at: nowTs() });
  return p;
}

export const adjustmentInput = z.object({
  advance_id: zId, expense_id: zId, amount_paise: zPaise.refine((v) => v > 0, "must be more than zero"), date: zDate, remarks: zOptText(500),
});

export function createAdjustment(ctx: Ctx, raw: z.input<typeof adjustmentInput>) {
  const input = adjustmentInput.parse(raw);
  const adv = ctx.store.col("payments").get(input.advance_id);
  if (!adv || adv.deleted_at || adv.kind !== "advance") throw notFound("Advance");
  const e = bill(ctx, input.expense_id);
  if (e.supplier_id !== adv.supplier_id) throw bad("The advance and the bill must belong to the same supplier/contractor.");
  const available = advanceBalance(ctx.store, adv.id);
  if (input.amount_paise > available) throw bad(`Only ${formatINR(available)} of this advance is still unadjusted.`);
  if (input.amount_paise > e.remaining) throw bad(`Only ${formatINR(e.remaining)} is pending on this bill.`);
  const id = newId();
  put(ctx, "adjustments", { id, project_id: ctx.projectId, advance_id: adv.id, expense_id: e.id, amount_paise: input.amount_paise, date: input.date, remarks: input.remarks ?? null, created_at: nowTs(), deleted_at: null });
  return id;
}

export function autoAdjust(ctx: Ctx, expenseId: Id, date: string) {
  const e = bill(ctx, expenseId);
  if (!e.supplier_id) throw bad("This expense has no supplier/contractor, so no advances can be adjusted.");
  let left = e.remaining;
  let applied = 0;
  const advs = [...ctx.store.col("payments").values()]
    .filter((p) => !p.deleted_at && p.kind === "advance" && p.supplier_id === e.supplier_id)
    .sort((a, b) => (a.date === b.date ? a.id - b.id : a.date < b.date ? -1 : 1));
  for (const a of advs) {
    if (left <= 0) break;
    const avail = advanceBalance(ctx.store, a.id);
    if (avail <= 0) continue;
    const amt = Math.min(avail, left);
    put(ctx, "adjustments", { id: newId(), project_id: ctx.projectId, advance_id: a.id, expense_id: e.id, amount_paise: amt, date, remarks: null, created_at: nowTs(), deleted_at: null });
    left -= amt;
    applied += amt;
  }
  return applied;
}

export function deleteAdjustment(ctx: Ctx, id: Id) {
  const a = ctx.store.col("adjustments").get(id);
  if (!a || a.deleted_at) throw notFound("Adjustment");
  put(ctx, "adjustments", { ...a, deleted_at: nowTs() });
  return a;
}
