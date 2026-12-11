import type { Store } from "./store";
import { paidOf, balances } from "./core";
import { CategoryIndex, categoryTree, flattenTree, loadCategories, type CategoryNode } from "./categories";
import { listExpenses } from "./expenses";
import { addDays, monthRange, startOfMonth, startOfWeek, todayISO } from "@/lib/dates";
import type { Id } from "./types";

export function dashboard(store: Store, f: { categoryId?: Id | null; from?: string | null; to?: string | null }) {
  const today = todayISO();
  const idx = new CategoryIndex(loadCategories(store));
  const catSet = f.categoryId ? new Set(idx.subtree(f.categoryId)) : null;
  const exps = [...store.col("expenses").values()].filter((e) => !e.deleted_at && (!catSet || catSet.has(e.category_id)));

  const between = (from: string | null, to: string | null) => {
    let spent = 0, paid = 0, count = 0;
    for (const e of exps) {
      if (from && e.date < from) continue;
      if (to && e.date > to) continue;
      spent += e.amount_paise;
      paid += Math.min(e.amount_paise, paidOf(store, e.id));
      count++;
    }
    return { spent, paid, count };
  };
  const main = between(f.from ?? null, f.to ?? null);
  const project = store.projects.get(store.projectId!)!;
  const budget = f.categoryId ? idx.byId.get(f.categoryId)?.budget_paise ?? null : project.budget_paise;
  const allTime = f.from || f.to ? between(null, null) : main;

  let unadjustedAdvances = 0;
  if (!f.categoryId) {
    const used = balances(store).advanceUsed;
    for (const p of store.col("payments").values()) if (!p.deleted_at && p.kind === "advance") unadjustedAdvances += p.amount_paise - (used.get(p.id) ?? 0);
  }
  let overdueCount = 0, overdueAmount = 0;
  for (const e of exps) {
    if (!e.due_date || e.due_date >= today) continue;
    const rem = e.amount_paise - paidOf(store, e.id);
    if (rem > 0) (overdueCount++, (overdueAmount += rem));
  }

  const tree = categoryTree(store, { from: f.from, to: f.to });
  const flat = flattenTree(tree);
  let level: CategoryNode[] = tree;
  if (f.categoryId) {
    const node = flat.find((n) => n.id === f.categoryId);
    level = node ? (node.children.length ? node.children : [node]) : [];
  }
  const breakdown = level.map((n) => ({ id: n.id, name: n.name, spent: n.spent, budget: n.budget_paise, paid: n.paid })).filter((n) => n.spent > 0).sort((a, b) => b.spent - a.spent);
  if (f.categoryId) {
    const node = flat.find((n) => n.id === f.categoryId);
    if (node && node.children.length && node.own_spent > 0) breakdown.push({ id: node.id, name: `${node.name} (direct)`, spent: node.own_spent, budget: null, paid: 0 });
  }
  const budgetVsActual = level.filter((n) => n.budget_paise !== null || n.spent > 0).map((n) => ({ id: n.id, name: n.name, budget: n.budget_paise ?? 0, actual: n.spent, hasBudget: n.budget_paise !== null }));

  const inRange = exps.filter((e) => (!f.from || e.date >= f.from) && (!f.to || e.date <= f.to));
  const byMonth = new Map<string, { spent: number; material: number; labour: number }>();
  for (const e of inRange) {
    const m = e.date.slice(0, 7);
    const r = byMonth.get(m) ?? { spent: 0, material: 0, labour: 0 };
    r.spent += e.amount_paise;
    if (e.cost_type === "material") r.material += e.amount_paise;
    if (e.cost_type === "labour") r.labour += e.amount_paise;
    byMonth.set(m, r);
  }
  const inRangeIds = new Set(inRange.map((e) => e.id));
  const paidByMonth = new Map<string, number>();
  for (const p of store.col("payments").values()) {
    if (p.deleted_at || p.kind !== "payment" || !p.expense_id || !inRangeIds.has(p.expense_id)) continue;
    const m = p.date.slice(0, 7);
    paidByMonth.set(m, (paidByMonth.get(m) ?? 0) + p.amount_paise);
  }
  let monthly: { month: string; spent: number; paid: number; material: number; labour: number }[] = [];
  const months = [...byMonth.keys()].sort();
  if (months.length) {
    const first = f.from ? f.from.slice(0, 7) : months[0];
    const lastData = months[months.length - 1];
    const last = f.to ? f.to.slice(0, 7) : lastData > today.slice(0, 7) ? lastData : today.slice(0, 7);
    monthly = monthRange(first + "-01", last + "-01").map((m) => ({ month: m, spent: byMonth.get(m)?.spent ?? 0, paid: paidByMonth.get(m) ?? 0, material: byMonth.get(m)?.material ?? 0, labour: byMonth.get(m)?.labour ?? 0 }));
  }
  const daily = new Map<string, number>();
  for (const e of inRange) daily.set(e.date, (daily.get(e.date) ?? 0) + e.amount_paise);
  let run = 0;
  const cumulative = [...daily.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, v]) => ({ date, total: (run += v) }));
  const ct = new Map<string, number>();
  for (const e of inRange) ct.set(e.cost_type, (ct.get(e.cost_type) ?? 0) + e.amount_paise);
  const costTypes = [...ct.entries()].map(([cost_type, spent]) => ({ cost_type, spent }));
  const { rows: recent } = listExpenses(store, { categoryIds: catSet ? [...catSet] : null, from: f.from, to: f.to }, { sort: "date", dir: "desc", limit: 8 });
  const estimate = tree.reduce((a, n) => a + Math.max(n.spent, n.budget_paise ?? 0), 0);
  const t = (a: string, b: string) => between(a, b).spent;

  return {
    project: { name: project.name, budget_paise: project.budget_paise },
    filters: f,
    totals: {
      spent: main.spent, paid: main.paid, pending: main.spent - main.paid, count: main.count, budget,
      remainingBudget: budget !== null ? budget - main.spent : null, allTimeSpent: allTime.spent, unadjustedAdvances,
      today: t(today, today), week: t(startOfWeek(today), today), month: t(startOfMonth(today), today), last30: t(addDays(today, -29), today),
      overdueCount, overdueAmount,
      estimatedFinal: f.categoryId || f.from || f.to ? null : Math.max(estimate, project.budget_paise ?? 0, allTime.spent),
    },
    breakdown, budgetVsActual, monthly, cumulative, costTypes, recent, hasCategories: flat.length > 0,
  };
}
