import { z } from "zod";
import type { Ctx } from "./core";
import { bad, notFound, put, paidOf, balances, zOptPaise, zOptText, zDate, zId, zPaise } from "./core";
import { newId, nowTs, type Store } from "./store";
import type { Id, Supplier } from "./types";
import { SUPPLIER_KIND_VALUES } from "@/lib/constants";
import { listExpenses, advancesForSupplier, createExpense } from "./expenses";
import { formatDate } from "@/lib/dates";

export const supplierInput = z.object({
  name: z.string().trim().min(1, "Name is required").max(120),
  kind: z.enum(SUPPLIER_KIND_VALUES).default("supplier"),
  phone: zOptText(40), service: zOptText(200), address: zOptText(500), notes: zOptText(4000),
  daily_wage_paise: zOptPaise,
  is_active: z.boolean().optional(),
});

export function supplierSummaries(store: Store, opts: { kind?: string | null; id?: Id; deleted?: boolean } = {}) {
  const expenses = [...store.col("expenses").values()].filter((e) => !e.deleted_at);
  const payments = [...store.col("payments").values()].filter((p) => !p.deleted_at);
  const adjUsed = balances(store).advanceUsed;
  return [...store.col("suppliers").values()]
    .filter((s) => (opts.deleted ? !!s.deleted_at : !s.deleted_at))
    .filter((s) => (opts.kind ? s.kind === opts.kind : true))
    .filter((s) => (opts.id ? s.id === opts.id : true))
    .map((s) => {
      const bills = expenses.filter((e) => e.supplier_id === s.id);
      const billed = bills.reduce((a, e) => a + e.amount_paise, 0);
      const paid_on_bills = bills.reduce((a, e) => a + Math.min(e.amount_paise, paidOf(store, e.id)), 0);
      const billIds = new Set(bills.map((e) => e.id));
      const direct = payments.filter((p) => p.kind === "payment" && p.expense_id && billIds.has(p.expense_id)).reduce((a, p) => a + p.amount_paise, 0);
      const advs = payments.filter((p) => p.kind === "advance" && p.supplier_id === s.id);
      const advances = advs.reduce((a, p) => a + p.amount_paise, 0);
      const adjusted = advs.reduce((a, p) => a + (adjUsed.get(p.id) ?? 0), 0);
      const dates = [...bills.map((e) => e.date), ...payments.filter((p) => p.supplier_id === s.id).map((p) => p.date)];
      const outstanding = billed - paid_on_bills;
      const advance_unadjusted = advances - adjusted;
      return {
        id: s.id, name: s.name, kind: s.kind, phone: s.phone, service: s.service, address: s.address, notes: s.notes, daily_wage_paise: s.daily_wage_paise,
        is_active: s.is_active, deleted_at: s.deleted_at, bill_count: bills.length, billed, paid_on_bills, outstanding, advances, advance_unadjusted,
        cash_paid: direct + advances, net_due: outstanding - advance_unadjusted, last_date: dates.length ? dates.sort().at(-1)! : null,
      };
    })
    .sort((a, b) => b.is_active - a.is_active || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}

export function supplierDetail(store: Store, id: Id) {
  const summary = supplierSummaries(store, { id })[0] ?? supplierSummaries(store, { id, deleted: true })[0];
  if (!summary) throw notFound("Supplier");
  const { rows: expenses } = listExpenses(store, { supplierId: id }, { sort: "date", dir: "desc" });
  const exps = store.col("expenses");
  const payments = [...store.col("payments").values()]
    .filter((p) => !p.deleted_at)
    .map((p) => ({ p, e: p.expense_id ? exps.get(p.expense_id) : undefined }))
    .filter(({ p, e }) => (p.supplier_id === id || e?.supplier_id === id) && (!p.expense_id || (e && !e.deleted_at)))
    .sort((a, b) => (a.p.date === b.p.date ? b.p.id - a.p.id : a.p.date < b.p.date ? 1 : -1))
    .map(({ p, e }) => ({ id: p.id, kind: p.kind, date: p.date, amount_paise: p.amount_paise, method: p.method, reference: p.reference, remarks: p.remarks, expense_id: p.expense_id, expense_title: e?.title ?? null }));
  const advances = advancesForSupplier(store, id);
  const advIds = new Set(advances.map((a) => a.id));
  const adjustments = [...store.col("adjustments").values()]
    .filter((a) => !a.deleted_at && advIds.has(a.advance_id) && exps.get(a.expense_id) && !exps.get(a.expense_id)!.deleted_at)
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .map((a) => ({ id: a.id, date: a.date, amount_paise: a.amount_paise, advance_id: a.advance_id, expense_id: a.expense_id, expense_title: exps.get(a.expense_id)!.title }));
  type L = { date: string; type: "bill" | "payment" | "advance"; ref_id: Id; description: string; debit: number; credit: number; balance?: number };
  const ledger: L[] = [
    ...expenses.map((e) => ({ date: e.date, type: "bill" as const, ref_id: e.id, description: e.title, debit: e.amount_paise, credit: 0 })),
    ...payments.map((p) => ({
      date: p.date, type: p.kind as "payment" | "advance", ref_id: p.kind === "payment" ? p.expense_id! : p.id,
      description: p.kind === "advance" ? `Advance${p.remarks ? " – " + p.remarks : ""}` : `Payment for ${p.expense_title ?? "bill"}`, debit: 0, credit: p.amount_paise,
    })),
  ].sort((a, b) => (a.date === b.date ? (a.type === "bill" ? -1 : 1) : a.date < b.date ? -1 : 1));
  let bal = 0;
  for (const l of ledger) {
    bal += l.debit - l.credit;
    l.balance = bal;
  }
  return { supplier: summary, expenses, payments, advances, adjustments, ledger: ledger.reverse() };
}

export function createSupplier(ctx: Ctx, raw: z.input<typeof supplierInput>) {
  const input = supplierInput.parse(raw);
  const ts = nowTs();
  const row: Supplier = {
    id: newId(), project_id: ctx.projectId, name: input.name, kind: input.kind, phone: input.phone, service: input.service, address: input.address, notes: input.notes,
    daily_wage_paise: input.daily_wage_paise ?? null, is_active: 1, created_at: ts, updated_at: ts, deleted_at: null,
  };
  put(ctx, "suppliers", row);
  return row.id;
}

export function findOrCreateSupplier(ctx: Ctx, name: string, kind: Supplier["kind"] = "supplier") {
  const n = name.trim();
  if (!n) throw bad("Name is required");
  const found = [...ctx.store.col("suppliers").values()].filter((s) => !s.deleted_at && s.name.toLowerCase() === n.toLowerCase()).sort((a, b) => a.id - b.id)[0];
  return found ? found.id : createSupplier(ctx, { name: n, kind });
}

// ---- labour ---------------------------------------------------------------------
export const attendanceUpsert = z.object({
  entries: z.array(z.object({
    supplier_id: zId, date: zDate, status: z.enum(["present", "half", "absent"]).nullable(),
    wage_paise: zPaise.optional(), overtime_paise: zPaise.optional(), notes: zOptText(500),
  })).max(1000),
});

function isBilled(store: Store, expenseId: Id | null) {
  if (!expenseId) return false;
  const e = store.col("expenses").get(expenseId);
  return !!e && !e.deleted_at;
}

export function getAttendance(store: Store, from: string, to: string) {
  const labourers = [...store.col("suppliers").values()]
    .filter((s) => s.kind === "labour" && !s.deleted_at)
    .sort((a, b) => b.is_active - a.is_active || a.name.localeCompare(b.name))
    .map((s) => ({ id: s.id, name: s.name, service: s.service, daily_wage_paise: s.daily_wage_paise, phone: s.phone, is_active: s.is_active }));
  const all = [...store.col("attendance").values()];
  const entries = all
    .filter((a) => a.date >= from && a.date <= to)
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .map((a) => ({ id: a.id, supplier_id: a.supplier_id, date: a.date, status: a.status, wage_paise: a.wage_paise, overtime_paise: a.overtime_paise, notes: a.notes, expense_id: a.expense_id, billed: isBilled(store, a.expense_id) ? 1 : 0 }));
  const unb = new Map<Id, { supplier_id: Id; days: number; amount: number; first: string; last: string }>();
  for (const a of all) {
    if (a.status === "absent" || isBilled(store, a.expense_id)) continue;
    const u = unb.get(a.supplier_id) ?? { supplier_id: a.supplier_id, days: 0, amount: 0, first: a.date, last: a.date };
    u.days++;
    u.amount += a.wage_paise + a.overtime_paise;
    if (a.date < u.first) u.first = a.date;
    if (a.date > u.last) u.last = a.date;
    unb.set(a.supplier_id, u);
  }
  return { labourers, entries, unbilled: [...unb.values()] };
}

export function upsertAttendance(ctx: Ctx, raw: z.input<typeof attendanceUpsert>) {
  const input = attendanceUpsert.parse(raw);
  let changed = 0;
  const all = ctx.store.col("attendance");
  for (const en of input.entries) {
    const lab = ctx.store.col("suppliers").get(en.supplier_id);
    if (!lab || lab.deleted_at || lab.kind !== "labour") throw notFound("Labourer");
    const existing = [...all.values()].find((a) => a.supplier_id === en.supplier_id && a.date === en.date);
    if (existing && isBilled(ctx.store, existing.expense_id)) throw bad(`Attendance on ${formatDate(en.date)} is already included in a wage bill. Delete that wage bill expense to change it.`);
    if (en.status === null) {
      if (existing) put(ctx, "attendance", null, existing.id);
      changed++;
      continue;
    }
    const daily = lab.daily_wage_paise ?? 0;
    const wage = en.status === "absent" ? 0 : en.wage_paise ?? (en.status === "present" ? daily : Math.round(daily / 2));
    const ts = nowTs();
    put(ctx, "attendance", {
      id: existing?.id ?? newId(), project_id: ctx.projectId, supplier_id: en.supplier_id, date: en.date, status: en.status, wage_paise: wage,
      overtime_paise: en.overtime_paise ?? 0, notes: en.notes ?? null, expense_id: null, created_at: existing?.created_at ?? ts, updated_at: ts,
    });
    changed++;
  }
  return changed;
}

export const wageBillInput = z.object({ supplier_id: zId, from: zDate, to: zDate, category_id: zId, date: zDate, title: zOptText(200) });

export function createWageBill(ctx: Ctx, raw: z.input<typeof wageBillInput>) {
  const input = wageBillInput.parse(raw);
  const lab = ctx.store.col("suppliers").get(input.supplier_id);
  if (!lab || lab.kind !== "labour") throw notFound("Labourer");
  const days = [...ctx.store.col("attendance").values()].filter(
    (a) => a.supplier_id === input.supplier_id && a.date >= input.from && a.date <= input.to && a.status !== "absent" && !isBilled(ctx.store, a.expense_id),
  );
  if (!days.length) throw bad("No unbilled working days for this labourer in that period.");
  const total = days.reduce((a, d) => a + d.wage_paise + d.overtime_paise, 0);
  const present = days.filter((d) => d.status === "present").length;
  const half = days.filter((d) => d.status === "half").length;
  const id = createExpense(ctx, {
    title: input.title || `Wages – ${lab.name} (${formatDate(input.from)} to ${formatDate(input.to)})`,
    category_id: input.category_id, date: input.date, amount_paise: total, supplier_id: lab.id, cost_type: "labour",
    description: `${present} full day${present === 1 ? "" : "s"}${half ? `, ${half} half day${half === 1 ? "" : "s"}` : ""}`, force: true,
  });
  for (const d of days) put(ctx, "attendance", { ...d, expense_id: id });
  return { id, total, days: days.length };
}
