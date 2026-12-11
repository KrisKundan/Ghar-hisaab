import type { Store } from "./store";
import type { Id } from "./types";
import { CategoryIndex, categoryTree, flattenTree, loadCategories } from "./categories";
import { listExpenses, type ExpenseRow } from "./expenses";
import { formatDate, formatDateTime, formatMonth, startOfWeek, todayISO } from "@/lib/dates";
import { formatINR, formatQuantity, PAYMENT_STATUS_LABEL } from "@/lib/money";
import { methodLabel } from "@/lib/constants";

export type ColType = "text" | "date" | "money" | "qty" | "percent" | "int";
export type Col = { key: string; label: string; type: ColType; total?: boolean; width?: number };
export type Row = Record<string, string | number | null>;
export type Group = { label: string; rows: Row[]; subtotal: Row };
export type Report = {
  type: string;
  title: string;
  subtitle: string;
  projectName: string;
  generatedAt: string;
  columns: Col[];
  groups: Group[];
  grandTotal: Row;
  summary: { label: string; value: string }[];
};

export const REPORT_TYPES = [
  { value: "complete", label: "Complete expense report", description: "Every transaction, grouped by section" },
  { value: "daily", label: "Daily report", description: "Grouped by day" },
  { value: "weekly", label: "Weekly report", description: "Grouped by week (Mon–Sun)" },
  { value: "monthly", label: "Monthly report", description: "Grouped by month" },
  { value: "yearly", label: "Yearly report", description: "Grouped by year" },
  { value: "section", label: "Section-wise report", description: "Grouped by top-level section" },
  { value: "subsection", label: "Subsection-wise report", description: "Grouped by the exact subsection" },
  { value: "material", label: "Material-wise report", description: "Material purchases grouped by item, with quantities" },
  { value: "supplier", label: "Supplier-wise report", description: "Grouped by supplier / contractor" },
  { value: "labour", label: "Labour expenditure report", description: "Labour costs grouped by labourer / contractor" },
  { value: "pending", label: "Pending payments report", description: "Unpaid and partly paid bills" },
  { value: "payments", label: "Payment register", description: "Every payment and advance made" },
  { value: "budget", label: "Budget comparison report", description: "Budget vs actual for every section" },
] as const;

export type ReportFilters = {
  type: string;
  from?: string | null;
  to?: string | null;
  categoryId?: number | null;
  supplierId?: number | null;
  status?: string | null;
};

const TX_COLS: Col[] = [
  { key: "date", label: "Date", type: "date", width: 70 },
  { key: "title", label: "Expense", type: "text", width: 150 },
  { key: "category", label: "Section", type: "text", width: 130 },
  { key: "supplier", label: "Supplier / Contractor", type: "text", width: 110 },
  { key: "qty", label: "Qty", type: "text", width: 55 },
  { key: "rate", label: "Rate", type: "money", width: 65 },
  { key: "amount", label: "Amount", type: "money", total: true, width: 80 },
  { key: "paid", label: "Paid", type: "money", total: true, width: 80 },
  { key: "pending", label: "Pending", type: "money", total: true, width: 75 },
  { key: "status", label: "Status", type: "text", width: 60 },
];

function txRow(e: ExpenseRow): Row {
  return {
    date: e.date,
    title: e.title,
    category: e.category_path,
    supplier: e.supplier_name ?? "",
    qty: e.quantity_milli !== null ? `${formatQuantity(e.quantity_milli)}${e.unit ? " " + e.unit : ""}` : "",
    rate: e.unit_price_paise,
    amount: e.amount_paise,
    paid: e.paid,
    pending: e.remaining,
    status: PAYMENT_STATUS_LABEL[e.status],
  };
}

function totalsFor(cols: Col[], rows: Row[]): Row {
  const t: Row = {};
  for (const c of cols) if (c.total) t[c.key] = rows.reduce((a, r) => a + (Number(r[c.key]) || 0), 0);
  return t;
}

function groupBy<T>(items: T[], key: (t: T) => string, order?: (a: string, b: string) => number) {
  const m = new Map<string, T[]>();
  for (const it of items) {
    const k = key(it);
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(it);
  }
  const keys = [...m.keys()];
  if (order) keys.sort(order);
  return keys.map((k) => [k, m.get(k)!] as const);
}

export function buildReport(store: Store, f: ReportFilters): Report {
  const project = store.projects.get(store.projectId!)!;
  const idx = new CategoryIndex(loadCategories(store, true));
  const meta = REPORT_TYPES.find((t) => t.value === f.type) ?? REPORT_TYPES[0];
  const range =
    f.from || f.to ? `${f.from ? formatDate(f.from) : "Beginning"} – ${f.to ? formatDate(f.to) : formatDate(todayISO())}` : "All dates";
  const parts = [range];
  if (f.categoryId) parts.push(`Section: ${idx.path(f.categoryId)}`);
  if (f.supplierId) {
    const s = store.col("suppliers").get(f.supplierId)?.name;
    if (s) parts.push(`Supplier: ${s}`);
  }
  const base = {
    type: meta.value,
    title: meta.label,
    subtitle: parts.join("  ·  "),
    projectName: project.name,
    generatedAt: formatDateTime(new Date().toISOString()),
  };

  if (f.type === "budget") return { ...base, ...budgetReport(store, f, project.budget_paise) };
  if (f.type === "payments") return { ...base, ...paymentRegister(store, f, idx) };

  const filters = {
    from: f.from,
    to: f.to,
    categoryId: f.categoryId,
    supplierId: f.supplierId,
    status: f.type === "pending" ? "pending" : f.status,
    costType: f.type === "material" ? "material" : f.type === "labour" ? "labour" : null,
  };
  const { rows: all } = listExpenses(store, filters, { sort: "date", dir: "asc" });

  let cols = TX_COLS;
  let groups: Group[];
  const mk = (label: string, items: ExpenseRow[], c = cols, rowFn = txRow): Group => {
    const rows = items.map(rowFn);
    return { label, rows, subtotal: totalsFor(c, rows) };
  };

  switch (f.type) {
    case "daily":
      groups = groupBy(all, (e) => e.date).map(([k, v]) => mk(formatDate(k), v));
      break;
    case "weekly":
      groups = groupBy(all, (e) => startOfWeek(e.date)).map(([k, v]) => mk(`Week of ${formatDate(k)}`, v));
      break;
    case "monthly":
      groups = groupBy(all, (e) => e.date.slice(0, 7)).map(([k, v]) => mk(formatMonth(k, true), v));
      break;
    case "yearly":
      groups = groupBy(all, (e) => e.date.slice(0, 4)).map(([k, v]) => mk(k, v));
      break;
    case "subsection":
      groups = groupBy(all, (e) => e.category_path, (a, b) => a.localeCompare(b)).map(([k, v]) => mk(k, v));
      break;
    case "material": {
      cols = [
        { key: "date", label: "Date", type: "date", width: 70 },
        { key: "title", label: "Item", type: "text", width: 150 },
        { key: "supplier", label: "Supplier", type: "text", width: 130 },
        { key: "qty", label: "Qty", type: "text", width: 70 },
        { key: "rate", label: "Rate", type: "money", width: 70 },
        { key: "amount", label: "Amount", type: "money", total: true, width: 90 },
        { key: "paid", label: "Paid", type: "money", total: true, width: 90 },
        { key: "pending", label: "Pending", type: "money", total: true, width: 90 },
      ];
      const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
      groups = groupBy(all, (e) => norm(e.title), (a, b) => a.localeCompare(b)).map(([, v]) => {
        const g = mk(v[0].title, v);
        const units = new Set(v.map((e) => e.unit ?? ""));
        if (units.size === 1 && v.every((e) => e.quantity_milli !== null)) {
          const q = v.reduce((a, e) => a + (e.quantity_milli ?? 0), 0);
          g.subtotal.qty = `${formatQuantity(q)} ${v[0].unit ?? ""}`.trim();
          if (q > 0) g.subtotal.rate = Math.round((g.subtotal.amount as number) * 1000 / q);
        }
        return g;
      });
      break;
    }
    case "supplier":
    case "labour":
    case "pending":
      groups = groupBy(all, (e) => e.supplier_name ?? "— No supplier —", (a, b) => a.localeCompare(b)).map(([k, v]) => mk(k, v));
      break;
    case "section":
    case "complete":
    default: {
      const order = new Map(flattenTree(categoryTree(store)).map((n, i) => [n.id, i]));
      groups = groupBy(all, (e) => String(e.section_id), (a, b) => (order.get(+a) ?? 1e9) - (order.get(+b) ?? 1e9)).map(([k, v]) =>
        mk(idx.byId.get(+k)?.name ?? "Unknown", v),
      );
    }
  }

  const allRows = groups.flatMap((g) => g.rows);
  const grand = totalsFor(cols, allRows);
  const summary = [
    { label: "Transactions", value: String(allRows.length) },
    { label: "Total amount", value: formatINR(Number(grand.amount ?? 0)) },
    { label: "Paid", value: formatINR(Number(grand.paid ?? 0)) },
    { label: "Pending", value: formatINR(Number(grand.pending ?? 0)) },
  ];
  return { ...base, columns: cols, groups, grandTotal: grand, summary };
}

function budgetReport(store: Store, f: ReportFilters, projectBudget: number | null) {
  const cols: Col[] = [
    { key: "section", label: "Section", type: "text", width: 200 },
    { key: "budget", label: "Budget", type: "money", total: true, width: 90 },
    { key: "actual", label: "Actual", type: "money", total: true, width: 90 },
    { key: "remaining", label: "Remaining", type: "money", total: true, width: 90 },
    { key: "utilization", label: "Used", type: "percent", width: 55 },
    { key: "paid", label: "Paid", type: "money", total: true, width: 90 },
    { key: "pending", label: "Pending", type: "money", total: true, width: 90 },
  ];
  const tree = categoryTree(store, { from: f.from, to: f.to });
  const groups: Group[] = [];
  const roots = f.categoryId ? flattenTree(tree).filter((n) => n.id === f.categoryId) : tree;
  for (const top of roots) {
    const rows: Row[] = flattenTree([top]).map((n) => ({
      section: `${"  ".repeat(n.depth - top.depth)}${n.name}`,
      budget: n.budget_paise,
      actual: n.spent,
      remaining: n.budget_paise !== null ? n.budget_paise - n.spent : null,
      utilization: n.budget_paise ? Math.round((n.spent / n.budget_paise) * 1000) / 10 : null,
      paid: n.paid,
      pending: n.pending,
    }));
    // Subtotal = the top-level row (children already rolled into it — no double counting)
    const t = rows[0];
    groups.push({ label: top.name, rows, subtotal: { budget: t.budget, actual: t.actual, remaining: t.remaining, paid: t.paid, pending: t.pending } });
  }
  const sum = (k: string) => groups.reduce((a, g) => a + (Number(g.subtotal[k]) || 0), 0);
  const actual = sum("actual");
  const budgetTotal = !f.categoryId && projectBudget !== null ? projectBudget : sum("budget");
  const grand: Row = { budget: budgetTotal, actual, remaining: budgetTotal - actual, paid: sum("paid"), pending: sum("pending") };
  const over = flattenTree(tree).filter((n) => n.budget_paise !== null && n.spent > n.budget_paise);
  return {
    columns: cols,
    groups,
    grandTotal: grand,
    summary: [
      { label: !f.categoryId && projectBudget !== null ? "Overall budget" : "Total of section budgets", value: formatINR(budgetTotal) },
      { label: "Actual spent", value: formatINR(actual) },
      { label: "Remaining", value: formatINR(budgetTotal - actual) },
      { label: "Sections over budget", value: over.length ? over.map((o) => o.name).join(", ") : "None" },
    ],
  };
}

function paymentRegister(store: Store, f: ReportFilters, idx: CategoryIndex) {
  const cols: Col[] = [
    { key: "date", label: "Date", type: "date", width: 70 },
    { key: "type", label: "Type", type: "text", width: 60 },
    { key: "paid_to", label: "Paid to", type: "text", width: 120 },
    { key: "for", label: "For", type: "text", width: 170 },
    { key: "method", label: "Method", type: "text", width: 70 },
    { key: "reference", label: "Reference", type: "text", width: 90 },
    { key: "amount", label: "Amount", type: "money", total: true, width: 90 },
  ];
  const catSet = f.categoryId ? new Set(idx.subtree(f.categoryId)) : null;
  const exps = store.col("expenses");
  const sups = store.col("suppliers");
  const rows = [...store.col("payments").values()]
    .filter((p) => !p.deleted_at)
    .map((p) => ({ p, e: p.expense_id ? exps.get(p.expense_id) : undefined }))
    .filter(({ p, e }) => !p.expense_id || (e && !e.deleted_at))
    .filter(({ p }) => (!f.from || p.date >= f.from) && (!f.to || p.date <= f.to))
    .filter(({ p, e }) => !f.supplierId || p.supplier_id === f.supplierId || e?.supplier_id === f.supplierId)
    .filter(({ e }) => !catSet || (e && catSet.has(e.category_id)))
    .sort((a, b) => (a.p.date === b.p.date ? a.p.id - b.p.id : a.p.date < b.p.date ? -1 : 1))
    .map(({ p, e }) => ({
      date: p.date, kind: p.kind, amount_paise: p.amount_paise, method: p.method, reference: p.reference, title: e?.title ?? null,
      category_id: e?.category_id ?? null, sname: (e?.supplier_id ? sups.get(e.supplier_id)?.name : undefined) ?? (p.supplier_id ? sups.get(p.supplier_id)?.name : undefined) ?? null,
    }));
  const groups = groupBy(rows, (r) => r.date.slice(0, 7)).map(([k, v]) => {
    const rr: Row[] = v.map((r) => ({
      date: r.date,
      type: r.kind === "advance" ? "Advance" : "Payment",
      paid_to: r.sname ?? "",
      for: r.kind === "advance" ? "Advance (to be adjusted)" : `${r.title ?? ""}${r.category_id ? " · " + idx.path(r.category_id) : ""}`,
      method: methodLabel(r.method),
      reference: r.reference ?? "",
      amount: r.amount_paise,
    }));
    return { label: formatMonth(k, true), rows: rr, subtotal: totalsFor(cols, rr) };
  });
  const grand = totalsFor(cols, groups.flatMap((g) => g.rows));
  const adv = rows.filter((r) => r.kind === "advance").reduce((a, r) => a + r.amount_paise, 0);
  return {
    columns: cols,
    groups,
    grandTotal: grand,
    summary: [
      { label: "Payments", value: String(rows.length) },
      { label: "Total paid out", value: formatINR(Number(grand.amount ?? 0)) },
      { label: "of which advances", value: formatINR(adv) },
    ],
  };
}

