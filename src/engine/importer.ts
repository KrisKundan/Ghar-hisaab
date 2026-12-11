import Papa from "papaparse";
import type { Ctx } from "./core";
import { bad } from "./core";
import { ensureCategoryPath } from "./categories";
import { createExpense, findDuplicate } from "./expenses";
import { findOrCreateSupplier } from "./suppliers";
import { parseDateInput } from "@/lib/dates";
import { parseINR, parseQuantity, lineTotal } from "@/lib/money";
import { COST_TYPES, PAYMENT_METHODS, type CostType, type PaymentMethod } from "@/lib/constants";

export const TEMPLATE_HEADERS = [
  "Date", "Expense", "Section", "Subsection", "Amount", "Quantity", "Unit", "Price per unit", "Amount paid",
  "Supplier", "Payment method", "Cost type", "Description", "Remarks", "Tags", "Due date",
];

const ALIASES: Record<string, string[]> = {
  date: ["date", "bill date", "expense date", "txn date", "transaction date"],
  title: ["expense", "title", "name", "item", "expense name", "particulars", "material", "description of item"],
  section: ["section", "head", "main category"],
  subsection: ["subsection", "sub section", "sub-section", "sub category", "subcategory"],
  category: ["category", "category path", "section path"],
  amount: ["amount", "total", "total amount", "amount (₹)", "total (₹)", "amount (rs)", "value"],
  quantity: ["quantity", "qty", "qty."],
  unit: ["unit", "uom", "unit of measurement"],
  rate: ["price per unit", "rate", "unit price", "price", "rate (₹)", "price per unit (₹)"],
  paid: ["amount paid", "paid", "paid (₹)", "payment"],
  supplier: ["supplier", "vendor", "contractor", "supplier / contractor", "party", "shop"],
  method: ["payment method", "method", "mode", "payment mode"],
  costType: ["cost type", "type"],
  description: ["description", "details"],
  remarks: ["remarks", "notes", "note", "comment"],
  tags: ["tags", "tag", "labels"],
  dueDate: ["due date", "due"],
};

function canon(h: string): string | null {
  const k = h.trim().toLowerCase().replace(/\s+/g, " ");
  for (const [field, names] of Object.entries(ALIASES)) if (names.includes(k)) return field;
  return null;
}

type RawRow = Record<string, unknown>;

async function readRows(fileName: string, data: Uint8Array): Promise<RawRow[]> {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".csv") || lower.endsWith(".txt")) {
    const text = new TextDecoder().decode(data).replace(/^\uFEFF/, "");
    const parsed = Papa.parse<string[]>(text, { skipEmptyLines: true });
    const rows = parsed.data;
    const hi = rows.findIndex((r) => r.filter((c) => canon(String(c))).length >= 2);
    if (hi < 0) throw bad("Couldn't find a header row. The first row should have column names like Date, Expense, Amount.");
    const headers = rows[hi].map((h) => canon(String(h)));
    return rows.slice(hi + 1).map((r) => Object.fromEntries(headers.map((h, i) => [h ?? `_${i}`, r[i]])));
  }
  if (lower.endsWith(".xlsx") || lower.endsWith(".xlsm")) {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(data.slice().buffer as ArrayBuffer);
    const ws = wb.worksheets[0];
    if (!ws) throw bad("The workbook has no sheets.");
    const all: unknown[][] = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      const vals = (row.values as unknown[]).slice(1).map((v) => {
        if (v && typeof v === "object") {
          const o = v as { result?: unknown; text?: unknown; richText?: { text: string }[] };
          if ("result" in o) return o.result;
          if (o.richText) return o.richText.map((t) => t.text).join("");
          if ("text" in o) return o.text;
        }
        return v;
      });
      all.push(vals);
    });
    const hi = all.findIndex((r) => r.filter((c) => typeof c === "string" && canon(c)).length >= 2);
    if (hi < 0) throw bad("Couldn't find a header row in the first sheet. It should have columns like Date, Expense, Amount.");
    const headers = all[hi].map((h) => (typeof h === "string" ? canon(h) : null));
    return all.slice(hi + 1).map((r) => Object.fromEntries(headers.map((h, i) => [h ?? `_${i}`, r[i]])));
  }
  throw bad("Upload a .xlsx or .csv file.");
}

function str(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).trim();
}
function dateOf(v: unknown): string | null {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "number" && v > 20000 && v < 80000) {
    // Excel serial date
    const d = new Date(Date.UTC(1899, 11, 30) + v * 86400000);
    return d.toISOString().slice(0, 10);
  }
  return parseDateInput(str(v));
}
function moneyOf(v: unknown): number | null {
  if (typeof v === "number") return Math.round(v * 100);
  const p = parseINR(str(v));
  return p === null || Number.isNaN(p) ? (str(v) ? NaN : null) : p;
}

export type ImportPreviewRow = {
  line: number;
  status: "ok" | "error" | "duplicate";
  message?: string;
  date?: string;
  title?: string;
  category?: string;
  amount_paise?: number;
  paid_paise?: number;
  supplier?: string;
};

export async function importExpenses(
  ctx: Ctx,
  file: { name: string; data: Uint8Array },
  opts: { dryRun: boolean; includeDuplicates: boolean },
) {
  const raw = await readRows(file.name, file.data);
  const preview: ImportPreviewRow[] = [];
  const seen = new Set<string>();
  type Parsed = ImportPreviewRow & { input?: Parameters<typeof createExpense>[1] & { _path: string[]; _supplier: string | null } };
  const parsed: Parsed[] = [];
  raw.forEach((r, i) => {
    const line = i + 2;
    const title = str(r.title);
    const dateRaw = r.date;
    if (!title && !str(dateRaw) && !str(r.amount)) return; // blank
    if (/^(subtotal|grand total|total)\b/i.test(str(r._0) || title)) return; // our own export rows
    const date = dateOf(dateRaw);
    const pathParts = str(r.category)
      ? str(r.category).split(/\s*(?:›|>|\/)\s*/).filter(Boolean)
      : [str(r.section), str(r.subsection)].filter(Boolean);
    const qty = r.quantity !== undefined && str(r.quantity) ? parseQuantity(str(r.quantity)) : null;
    const rate = moneyOf(r.rate);
    let amount = moneyOf(r.amount);
    if ((amount === null || Number.isNaN(amount)) && qty !== null && !Number.isNaN(qty) && rate !== null && !Number.isNaN(rate)) amount = lineTotal(qty, rate);
    const paid = moneyOf(r.paid);
    const supplier = str(r.supplier) || null;
    const errors: string[] = [];
    if (!title) errors.push("expense name missing");
    if (!date) errors.push(`date "${str(dateRaw)}" not understood (use DD/MM/YYYY)`);
    if (!pathParts.length) errors.push("section missing");
    if (amount === null || Number.isNaN(amount)) errors.push("amount missing or invalid");
    if (amount !== null && amount < 0) errors.push("amount is negative");
    if (paid !== null && Number.isNaN(paid)) errors.push("amount paid invalid");
    if (paid && amount && paid > amount) errors.push("amount paid is more than the total");
    if (qty !== null && Number.isNaN(qty)) errors.push("quantity invalid");
    const methodRaw = str(r.method).toLowerCase();
    const method = (PAYMENT_METHODS.find((m) => m.value === methodRaw || m.label.toLowerCase() === methodRaw)?.value ??
      (methodRaw.includes("upi") || methodRaw.includes("gpay") || methodRaw.includes("phonepe") ? "upi" : methodRaw.includes("neft") || methodRaw.includes("imps") || methodRaw.includes("bank") ? "bank_transfer" : methodRaw.includes("cheq") ? "cheque" : methodRaw ? "other" : "cash")) as PaymentMethod;
    const ctRaw = str(r.costType).toLowerCase();
    const costType = (COST_TYPES.find((c) => c.value === ctRaw || c.label.toLowerCase() === ctRaw)?.value ?? null) as CostType | null;
    const base: Parsed = {
      line, status: "ok", date: date ?? undefined, title, category: pathParts.join(" › "),
      amount_paise: amount ?? undefined, paid_paise: paid ?? undefined, supplier: supplier ?? undefined,
    };
    if (errors.length) {
      parsed.push({ ...base, status: "error", message: errors.join("; ") });
      return;
    }
    const key = `${date}|${title.toLowerCase()}|${amount}`;
    let dup = seen.has(key) ? "same row appears earlier in this file" : null;
    seen.add(key);
    if (!dup) {
      const supId = supplier ? [...ctx.store.col("suppliers").values()].find((x) => !x.deleted_at && x.name.toLowerCase() === supplier.toLowerCase())?.id ?? null : null;
      const d = findDuplicate(ctx.store, { title, date: date!, amount_paise: amount!, supplier_id: supId });
      if (d) dup = "already recorded";
    }
    const dueDate = dateOf(r.dueDate);
    parsed.push({
      ...base,
      status: dup ? "duplicate" : "ok",
      message: dup ?? undefined,
      input: {
        title, category_id: 0, date: date!, amount_paise: amount!,
        quantity_milli: qty, unit: str(r.unit) || null, unit_price_paise: rate !== null && !Number.isNaN(rate) ? rate : null,
        cost_type: costType, description: str(r.description) || null, remarks: str(r.remarks) || null,
        due_date: dueDate, tags: str(r.tags) ? str(r.tags).split(/[,;]/).map((t) => t.trim()).filter(Boolean) : [],
        initial_payment: paid ? { amount_paise: paid, method, reference: null, date: date! } : null,
        force: true, _path: pathParts, _supplier: supplier,
      },
    });
  });
  if (!parsed.length) throw bad("No expense rows found in the file.");

  let created = 0;
  if (!opts.dryRun) {
    for (const p of parsed) {
      if (!p.input || p.status === "error" || (p.status === "duplicate" && !opts.includeDuplicates)) continue;
      const { _path, _supplier, ...input } = p.input;
      const categoryId = ensureCategoryPath(ctx, _path);
      const supplierId = _supplier ? findOrCreateSupplier(ctx, _supplier) : null;
      // If quantity × rate is given, keep the file's stated total (avoid recomputation drift).
      const q = input.quantity_milli ?? null;
      const r = input.unit_price_paise ?? null;
      createExpense(ctx, { ...input, category_id: categoryId, supplier_id: supplierId, supplier_name: null, unit_price_paise: q !== null && r !== null && input.amount_paise !== lineTotal(q, r) ? null : r });
      created++;
    }
  }
  for (const p of parsed) {
    const { input, ...rest } = p;
    void input;
    preview.push(rest);
  }
  return {
    rows: preview,
    counts: {
      total: preview.length,
      ok: preview.filter((r) => r.status === "ok").length,
      duplicates: preview.filter((r) => r.status === "duplicate").length,
      errors: preview.filter((r) => r.status === "error").length,
    },
    created,
  };
}

export async function templateXLSX(): Promise<Uint8Array> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Expenses");
  ws.addRow(TEMPLATE_HEADERS).font = { bold: true };
  ws.addRow(["05/01/2026", "OPC Cement 53 grade", "Foundation", "Cement", "", 50, "bag", 410, 15000, "Sharma Building Material", "UPI", "Material", "", "Delivered at site", "cement", ""]);
  ws.addRow(["06/01/2026", "Excavation by JCB", "Foundation", "Excavation", 18000, "", "", "", 18000, "Ramesh JCB Services", "Cash", "Service / Contract", "8 hours", "", "", ""]);
  ws.columns.forEach((c) => (c.width = 18));
  const notes = wb.addWorksheet("How to fill");
  [
    ["Only Date, Expense, Section and Amount (or Quantity + Price per unit) are required."],
    ["Dates: DD/MM/YYYY. Amounts in rupees, commas allowed (1,25,000)."],
    ["Subsection is optional. New sections, subsections and suppliers are created automatically."],
    ["Payment method: Cash, UPI, Bank transfer, Cheque, Card or Other."],
    ["Cost type: Material, Labour, Service / Contract or Other (optional)."],
    ["Tags: separate with commas."],
    ["Rows that look like duplicates of existing expenses are skipped unless you choose to include them."],
  ].forEach((r) => notes.addRow(r));
  notes.getColumn(1).width = 100;
  return new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
}
