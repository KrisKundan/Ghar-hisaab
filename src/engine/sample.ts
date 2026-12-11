import type { Ctx } from "./core";
import { put } from "./core";
import { createCategory, loadTemplate, CategoryIndex, loadCategories, updateCategory } from "./categories";
import { createExpense } from "./expenses";
import { createPayment, createAdjustment } from "./payments";
import { createSupplier } from "./suppliers";
import { newId, nowTs } from "./store";
import type { Id, Supplier } from "./types";
import { addDays, todayISO, dayOfWeek } from "@/lib/dates";

/**
 * Creates a separate demo project so it never mixes with real records.
 * Delete the "Sample House (demo)" project from Settings to remove it completely.
 */
/** Fills the (already created and selected) sample project in ctx with demo records. */
export function fillSampleProject(ctx: Ctx): void {
  {
    loadTemplate(ctx);
    const idx = () => new CategoryIndex(loadCategories(ctx.store));
    const find = (path: string): Id => {
      const i = idx();
      for (const [id] of i.byId) if (i.path(id, ">") === path) return id;
      return createCategory(ctx, { name: path });
    };
    const setBudget = (path: string, rupees: number) => updateCategory(ctx, find(path), { budget_paise: rupees * 100 });
    setBudget("Foundation", 9_00_000);
    setBudget("Ground Floor", 12_00_000);
    setBudget("First Floor", 9_00_000);
    setBudget("Electrical", 2_50_000);
    setBudget("Plumbing", 2_00_000);
    setBudget("Flooring", 3_50_000);

    const sup = (name: string, kind: Supplier["kind"], service: string, phone: string, wage?: number) =>
      createSupplier(ctx, { name, kind, service, phone: phone || null, daily_wage_paise: wage ? wage * 100 : null });
    const sharma = sup("Sharma Building Material", "supplier", "Cement, sand, aggregate", "98765 43210");
    const steel = sup("Gupta Steel Traders", "supplier", "TMT steel bars", "98123 45678");
    const bricks = sup("Shree Ganesh Brick Kiln", "supplier", "Red bricks", "97654 32109");
    const jcb = sup("Ramesh JCB Services", "contractor", "Excavation", "99887 76655");
    const mistri = sup("Mohan Lal (Mistri)", "contractor", "Masonry labour contract", "93456 78901");
    const elec = sup("Bright Electricals", "contractor", "Electrical work", "90123 45678");
    const raju = sup("Raju", "labour", "Helper", "", 600);
    const sunil = sup("Sunil", "labour", "Mason", "", 900);

    const today = todayISO();
    const start = addDays(today, -150);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const day = (offset: number) => {
      const d = addDays(start, offset);
      return d > today ? today : d;
    };
    const methods = ["cash", "upi", "bank_transfer", "cheque"] as const;

    type E = { off: number; title: string; cat: string; sup?: number; qty?: number; unit?: string; rate?: number; amount?: number; pay?: number; desc?: string };
    const items: E[] = [
      { off: 0, title: "Bhoomi pujan", cat: "Miscellaneous", amount: 11000, pay: 1 },
      { off: 2, title: "Building plan approval fee", cat: "Approvals and Fees", amount: 28500, pay: 1 },
      { off: 5, title: "Excavation by JCB", cat: "Foundation>Excavation", sup: jcb, qty: 22, unit: "hour", rate: 1200, pay: 1 },
      { off: 8, title: "OPC Cement 53 grade", cat: "Foundation>Cement", sup: sharma, qty: 120, unit: "bag", rate: 395, pay: 0.7 },
      { off: 8, title: "River sand", cat: "Foundation>Sand", sup: sharma, qty: 4, unit: "trolley", rate: 6500, pay: 1 },
      { off: 9, title: "20mm aggregate", cat: "Foundation>Aggregate", sup: sharma, qty: 3, unit: "trolley", rate: 5200, pay: 1 },
      { off: 10, title: "TMT steel Fe550 12mm", cat: "Foundation>Steel", sup: steel, qty: 1.85, unit: "tonne", rate: 62500, pay: 0.5 },
      { off: 10, title: "TMT steel Fe550 8mm", cat: "Foundation>Steel", sup: steel, qty: 0.62, unit: "tonne", rate: 64000, pay: 0.5 },
      { off: 30, title: "OPC Cement 53 grade", cat: "Foundation>Cement", sup: sharma, qty: 80, unit: "bag", rate: 405, pay: 1 },
      { off: 34, title: "Red bricks", cat: "Ground Floor>Brickwork", sup: bricks, qty: 12000, unit: "piece", rate: 7.5, pay: 0.6 },
      { off: 40, title: "OPC Cement 53 grade", cat: "Ground Floor>Columns", sup: sharma, qty: 60, unit: "bag", rate: 410, pay: 1 },
      { off: 45, title: "TMT steel Fe550 12mm", cat: "Ground Floor>Columns", sup: steel, qty: 1.2, unit: "tonne", rate: 63800, pay: 1 },
      { off: 52, title: "Shuttering hire", cat: "Ground Floor>Roof Casting", amount: 32000, pay: 1 },
      { off: 60, title: "OPC Cement 53 grade", cat: "Ground Floor>Roof Casting", sup: sharma, qty: 140, unit: "bag", rate: 415, pay: 0.5 },
      { off: 61, title: "Ready-mix concrete M20", cat: "Ground Floor>Roof Casting", qty: 18, unit: "cum", rate: 5400, pay: 1 },
      { off: 75, title: "Conduit pipes and boxes", cat: "Electrical", sup: elec, amount: 18650, pay: 1 },
      { off: 82, title: "CPVC pipes and fittings", cat: "Plumbing", amount: 24300, pay: 1 },
      { off: 95, title: "Red bricks", cat: "First Floor>Brickwork", sup: bricks, qty: 10000, unit: "piece", rate: 7.8, pay: 0 },
      { off: 110, title: "OPC Cement 53 grade", cat: "First Floor>Roof Casting", sup: sharma, qty: 130, unit: "bag", rate: 420, pay: 0.4 },
      { off: 128, title: "Main door (teak)", cat: "Doors and Windows", amount: 46000, pay: 0.5 },
      { off: 140, title: "Electrical wiring – first fix", cat: "Electrical", sup: elec, amount: 38000, pay: 0 },
      { off: 148, title: "Tea and snacks for workers", cat: "Miscellaneous", amount: 850, pay: 1 },
    ];
    const ids: Record<string, number> = {};
    items.forEach((it, i) => {
      const date = day(it.off);
      const qty = it.qty !== undefined ? Math.round(it.qty * 1000) : null;
      const rate = it.rate !== undefined ? Math.round(it.rate * 100) : null;
      const id = createExpense(ctx, {
        title: it.title, category_id: find(it.cat), date, supplier_id: it.sup ?? null,
        quantity_milli: qty, unit: it.unit ?? null, unit_price_paise: rate, amount_paise: it.amount !== undefined ? it.amount * 100 : null,
        description: it.desc ?? null, force: true,
      });
      ids[`${i}`] = id;
      const amount = ctx.store.col("expenses").get(id)!.amount_paise;
      const pay = Math.floor((amount * (it.pay ?? 0)) / 100) * 100;
      if (pay > 0) {
        createPayment(ctx, { kind: "payment", expense_id: id, date, amount_paise: Math.min(pay, amount), method: methods[Math.floor(rnd() * 4)], reference: null, remarks: null });
      }
      if (it.pay === 0.5 && it.off < 100) {
        const rest = amount - Math.min(pay, amount);
        if (rest > 0) createPayment(ctx, { kind: "payment", expense_id: id, date: day(it.off + 20), amount_paise: rest, method: "bank_transfer", reference: `NEFT${100000 + i}`, remarks: "Balance payment" });
      }
    });
    for (const [k, d] of [["17", -5], ["20", 10]] as const) {
      const e = ctx.store.col("expenses").get(ids[k])!;
      put(ctx, "expenses", { ...e, due_date: addDays(today, d) });
    }

    // Masonry contract with advances adjusted against running bills
    const adv1 = createPayment(ctx, { kind: "advance", supplier_id: mistri, date: day(28), amount_paise: 50000_00, method: "cash", reference: null, remarks: "Advance for ground floor masonry" });
    const bill1 = createExpense(ctx, { title: "Masonry labour – ground floor (running bill 1)", category_id: find("Ground Floor>Labour"), date: day(58), supplier_id: mistri, amount_paise: 85000_00, force: true });
    createAdjustment(ctx, { advance_id: adv1, expense_id: bill1, amount_paise: 50000_00, date: day(58), remarks: null });
    createPayment(ctx, { kind: "payment", expense_id: bill1, date: day(60), amount_paise: 25000_00, method: "upi", reference: "UPI 4129", remarks: null });
    createPayment(ctx, { kind: "advance", supplier_id: mistri, date: day(100), amount_paise: 40000_00, method: "bank_transfer", reference: "NEFT77812", remarks: "Advance for first floor" });

    // Daily labour attendance for the last 3 weeks
    for (let d = 21; d >= 1; d--) {
      const date = addDays(today, -d);
      if (dayOfWeek(date) === 6) continue; // Sunday off
      for (const [lab, wage] of [[raju, 600], [sunil, 900]] as const) {
        const r = rnd();
        const status = r > 0.9 ? "absent" : r > 0.8 ? "half" : "present";
        const ts = nowTs();
        put(ctx, "attendance", { id: newId(), project_id: ctx.projectId, supplier_id: lab, date, status, wage_paise: status === "present" ? wage * 100 : status === "half" ? wage * 50 : 0, overtime_paise: 0, notes: null, expense_id: null, created_at: ts, updated_at: ts });
      }
    }
    createPayment(ctx, { kind: "advance", supplier_id: raju, date: addDays(today, -10), amount_paise: 2000_00, method: "cash", remarks: "Labour advance" });
    for (const c of loadCategories(ctx.store)) if (c.name === "Cement" || c.name === "Miscellaneous") updateCategory(ctx, c.id, { is_favorite: 1 });
  }
}
