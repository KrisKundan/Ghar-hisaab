// In-browser "API". Pages call the same /api/... addresses as the laptop version;
// instead of going to a server, each call runs here against the Store.

import { z } from "zod";
import type { Ctx } from "./core";
import { bad, errorMessage, idParam, makeLogger, notFound, parse, put, zDate, zOptDate, zOptPaise, zOptText } from "./core";
import type { Store } from "./store";
import { newId, nowTs } from "./store";
import type { Id, Project, User } from "./types";
import * as C from "./categories";
import * as E from "./expenses";
import * as P from "./payments";
import * as S from "./suppliers";
import { dashboard } from "./dashboard";
import { buildReport, REPORT_TYPES } from "./reports";
import { listTrash, purgeItem, restoreItem } from "./trash";
import { fillSampleProject } from "./sample";
import { saveAttachment, type IncomingFile } from "./files";
import { importExpenses, templateXLSX } from "./importer";
import { createBackupZip, restoreBackupZip } from "./backup";
import { download, reportToCSV, reportToPDF, reportToXLSX, safeFileName } from "./exporters";
import { COMMON_UNITS, COST_TYPE_VALUES, PAYMENT_METHOD_VALUES, methodLabel, supplierKindLabel } from "@/lib/constants";
import { formatINR } from "@/lib/money";
import { addDays, endOfMonth, formatDate, isISODate, todayISO } from "@/lib/dates";

export type Req = { method: string; path: string; query: URLSearchParams; body?: unknown; files?: IncomingFile[]; fields?: Record<string, string> };
type RCtx = Ctx & { files: IncomingFile[]; fields: Record<string, string>; after: (() => Promise<void>)[] };
type Handler = (ctx: RCtx) => unknown | Promise<unknown>;

const routes: { method: string; re: RegExp; keys: string[]; fn: Handler }[] = [];
function on(method: string, pattern: string, fn: Handler) {
  const keys: string[] = [];
  const re = new RegExp("^" + pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), "([^/]+)")) + "/?$");
  routes.push({ method, re, keys, fn });
}

export async function ensureProject(store: Store, user: User): Promise<Id> {
  if (store.projectId !== null && store.projects.get(store.projectId) && !store.projects.get(store.projectId)!.deleted_at) return store.projectId;
  const live = [...store.projects.values()].filter((p) => !p.deleted_at).sort((a, b) => a.is_sample - b.is_sample || a.id - b.id);
  let id = live[0]?.id;
  if (!id) {
    const ts = nowTs();
    id = newId();
    await store.write([{ coll: "projects", id, data: { id, name: "My House", budget_paise: null, start_date: null, notes: null, is_sample: 0, created_at: ts, updated_at: ts, deleted_at: null } }]);
    makeLogger(store, user, id)("project", id, "create", 'Project "My House" created');
  }
  await store.selectProject(id);
  return id;
}

export async function handle(store: Store, user: User, req: Req): Promise<{ status: number; data: unknown }> {
  const path = req.path.replace(/^.*?\/api\//, "/api/").replace(/\?.*$/, "");
  const method = req.method.toUpperCase();
  for (const r of routes) {
    if (r.method !== method) continue;
    const m = r.re.exec(path);
    if (!m) continue;
    const projectId = await ensureProject(store, user);
    const ctx: RCtx = {
      store, user, projectId, params: Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])), query: req.query, body: req.body,
      ops: [], undo: [], after: [], files: req.files ?? [], fields: req.fields ?? {}, log: makeLogger(store, user, projectId),
    };
    try {
      const data = await r.fn(ctx);
      if (ctx.ops.length) await store.write(ctx.ops);
      for (const a of ctx.after) await a();
      return { status: 200, data: data ?? { ok: true } };
    } catch (e) {
      for (const u of ctx.undo.reverse()) u();
      store.version++;
      const err = errorMessage(e);
      return { status: err.status, data: { error: err.error, data: err.data } };
    }
  }
  return { status: 404, data: { error: `Unknown request ${method} ${path}` } };
}

const num = (sp: URLSearchParams, k: string) => (sp.get(k) ? Number(sp.get(k)) : null);
const recent = <T>(rows: T[], key: (t: T) => string) => rows.sort((a, b) => (key(a) < key(b) ? 1 : -1));

// ---- me / projects ------------------------------------------------------------------
const liveProjects = (s: Store) => [...s.projects.values()].filter((p) => !p.deleted_at).sort((a, b) => a.is_sample - b.is_sample || a.id - b.id);

on("GET", "/api/me", (ctx) => {
  const projects = liveProjects(ctx.store).map(({ id, name, budget_paise, start_date, notes, is_sample }) => ({ id, name, budget_paise, start_date, notes, is_sample }));
  return { user: ctx.user, project: projects.find((p) => p.id === ctx.projectId), projects };
});

on("GET", "/api/projects", (ctx) => {
  const exps = [...ctx.store.col("expenses").values()].filter((e) => !e.deleted_at);
  return {
    projects: liveProjects(ctx.store).map((p) => ({
      ...p,
      // Only the open project's records are loaded; others show their stored summary.
      expense_count: p.id === ctx.projectId ? exps.length : (p as Project & { expense_count?: number }).expense_count ?? null,
      spent: p.id === ctx.projectId ? exps.reduce((a, e) => a + e.amount_paise, 0) : (p as Project & { spent?: number }).spent ?? null,
    })),
    current: ctx.projectId,
  };
});

const projectInput = z.object({ name: z.string().trim().min(1).max(100), budget_paise: zOptPaise, start_date: zOptDate, notes: zOptText(2000) });

on("POST", "/api/projects", async (ctx) => {
  const input = parse(ctx, projectInput);
  const ts = nowTs();
  const id = newId();
  put(ctx, "projects", { id, name: input.name, budget_paise: input.budget_paise ?? null, start_date: input.start_date ?? null, notes: input.notes ?? null, is_sample: 0, created_at: ts, updated_at: ts, deleted_at: null });
  ctx.after.push(async () => {
    await ctx.store.selectProject(id);
    makeLogger(ctx.store, ctx.user, id)("project", id, "create", `Project "${input.name}" created`);
  });
  return { id };
});

on("PATCH", "/api/projects/:id", (ctx) => {
  const id = idParam(ctx);
  const input = parse(ctx, projectInput.partial());
  const p = ctx.store.projects.get(id);
  if (!p || p.deleted_at) throw notFound("Project");
  const next = { ...p, ...Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)), updated_at: nowTs() } as Project;
  put(ctx, "projects", next);
  const ch: string[] = [];
  if (next.name !== p.name) ch.push(`renamed to "${next.name}"`);
  if (next.budget_paise !== p.budget_paise) ch.push(`overall budget ${formatINR(p.budget_paise)} → ${formatINR(next.budget_paise)}`);
  if (ch.length) ctx.log("project", id, "update", `Project ${ch.join(", ")}`);
  return { ok: true };
});

on("DELETE", "/api/projects/:id", (ctx) => {
  const id = idParam(ctx);
  if (liveProjects(ctx.store).filter((p) => p.id !== id).length === 0) throw bad("You can't delete your only project. Create another project first.");
  const p = ctx.store.projects.get(id);
  if (!p || p.deleted_at) throw notFound("Project");
  put(ctx, "projects", { ...p, deleted_at: nowTs() });
  ctx.log("project", id, "delete", `Project "${p.name}" moved to recycle bin`);
  if (id === ctx.projectId) ctx.after.push(async () => void (await ensureProject(ctx.store, ctx.user)));
  return { ok: true };
});

on("POST", "/api/projects/select", async (ctx) => {
  const { id } = parse(ctx, z.object({ id: z.number() }));
  const p = ctx.store.projects.get(id);
  if (!p || p.deleted_at) throw notFound("Project");
  ctx.after.push(() => ctx.store.selectProject(id));
  return { ok: true };
});

// ---- categories -----------------------------------------------------------------------
on("GET", "/api/categories", (ctx) => {
  const tree = C.categoryTree(ctx.store, { from: ctx.query.get("from"), to: ctx.query.get("to") });
  const flat = C.flattenTree(tree).map(({ children, ...n }) => ({ ...n, has_children: children.length > 0 }));
  return { tree, flat, recent: [] };
});

on("POST", "/api/categories", (ctx) => {
  const input = parse(ctx, z.object({ name: z.string().trim().min(1, "Name is required").max(100), parent_id: z.number().int().positive().nullable().optional(), budget_paise: zOptPaise, cost_type: z.enum(COST_TYPE_VALUES).nullable().optional() }));
  const id = C.createCategory(ctx, input);
  ctx.log("category", id, "create", `Section "${input.name}" created`);
  return { id };
});

on("PATCH", "/api/categories/:id", (ctx) => {
  const id = idParam(ctx);
  const input = parse(ctx, z.object({ name: z.string().trim().min(1).max(100).optional(), parent_id: z.number().int().positive().nullable().optional(), budget_paise: z.number().int().min(0).nullable().optional(), cost_type: z.enum(COST_TYPE_VALUES).nullable().optional(), is_favorite: z.boolean().optional() }));
  const cur = C.assertCategory(ctx.store, id);
  const ch: string[] = [];
  if (input.name !== undefined && input.name !== cur.name) {
    const sib = C.loadCategories(ctx.store).filter((c) => (c.parent_id ?? null) === (cur.parent_id ?? null) && c.id !== id);
    if (sib.some((c) => c.name.toLowerCase() === input.name!.toLowerCase())) throw bad(`"${input.name}" already exists at this level`);
    C.updateCategory(ctx, id, { name: input.name });
    ch.push(`renamed "${cur.name}" → "${input.name}"`);
  }
  if (input.parent_id !== undefined && input.parent_id !== cur.parent_id) {
    C.moveCategory(ctx, id, input.parent_id);
    ch.push(`moved under ${input.parent_id ? `"${new C.CategoryIndex(C.loadCategories(ctx.store)).path(input.parent_id)}"` : "top level"}`);
  }
  if (input.budget_paise !== undefined && input.budget_paise !== cur.budget_paise) {
    C.updateCategory(ctx, id, { budget_paise: input.budget_paise });
    ch.push(`budget ${formatINR(cur.budget_paise)} → ${formatINR(input.budget_paise)}`);
  }
  if (input.cost_type !== undefined && input.cost_type !== cur.cost_type) {
    C.updateCategory(ctx, id, { cost_type: input.cost_type });
    ch.push(`default cost type set to ${input.cost_type ?? "inherit"}`);
  }
  if (input.is_favorite !== undefined) C.updateCategory(ctx, id, { is_favorite: input.is_favorite ? 1 : 0 });
  if (ch.length) ctx.log("category", id, "update", `Section ${input.name ?? cur.name}: ${ch.join("; ")}`);
  return { ok: true };
});

on("DELETE", "/api/categories/:id", (ctx) => {
  const id = idParam(ctx);
  const cur = C.assertCategory(ctx.store, id);
  const r = C.deleteCategory(ctx, id, num(ctx.query, "moveTo"));
  ctx.log("category", id, "delete", `Section "${cur.name}" moved to recycle bin${r.moved ? ` (${r.moved} expenses moved first)` : ""}`);
  return r;
});

on("POST", "/api/categories/reorder", (ctx) => {
  const { parent_id, ids } = parse(ctx, z.object({ parent_id: z.number().int().nullable(), ids: z.array(z.number().int()).min(1) }));
  C.reorder(ctx, parent_id, ids);
  return { ok: true };
});

on("POST", "/api/categories/template", (ctx) => {
  C.loadTemplate(ctx);
  ctx.log("category", null, "create", "Suggested sections added");
  return { ok: true };
});

// ---- expenses -----------------------------------------------------------------------
on("GET", "/api/expenses", (ctx) => {
  const sp = ctx.query;
  const pageSize = Math.min(Number(sp.get("pageSize") || 100) || 100, 5000);
  const page = Math.max(1, Number(sp.get("page") || 1) || 1);
  const all = sp.get("all") === "1";
  const r = E.listExpenses(ctx.store, E.filtersFromSearch(sp), { sort: sp.get("sort"), dir: sp.get("dir"), limit: all ? null : pageSize, offset: all ? 0 : (page - 1) * pageSize });
  return { ...r, page, pageSize };
});

on("POST", "/api/expenses", (ctx) => {
  const id = E.createExpense(ctx, ctx.body as E.ExpenseInputRaw);
  const e = ctx.store.col("expenses").get(id)!;
  ctx.log("expense", id, "create", `Added "${e.title}" – ${formatINR(e.amount_paise)} on ${formatDate(e.date)}`);
  return { id };
});

on("GET", "/api/expenses/:id", (ctx) => E.getExpense(ctx, idParam(ctx)));

const LABELS: Record<string, string> = { title: "name", category_id: "section", date: "date", amount_paise: "amount", quantity_milli: "quantity", unit: "unit", unit_price_paise: "price per unit", supplier_id: "supplier", cost_type: "cost type", description: "description", remarks: "remarks", due_date: "due date" };

on("PATCH", "/api/expenses/:id", (ctx) => {
  const id = idParam(ctx);
  const input = parse(ctx, E.expenseUpdate);
  const { before, after } = E.updateExpense(ctx, id, input);
  const idx = new C.CategoryIndex(C.loadCategories(ctx.store, true));
  const show = (k: string, v: unknown) => {
    if (v === null || v === undefined || v === "") return "—";
    if (k.endsWith("_paise")) return formatINR(v as number);
    if (k === "date" || k === "due_date") return formatDate(String(v));
    if (k === "category_id") return idx.path(v as Id);
    if (k === "supplier_id") return ctx.store.col("suppliers").get(v as Id)?.name ?? "—";
    if (k === "quantity_milli") return String((v as number) / 1000);
    return String(v);
  };
  const b = before as unknown as Record<string, unknown>;
  const a = after as unknown as Record<string, unknown>;
  const ch = Object.keys(LABELS).filter((k) => b[k] !== a[k]).map((k) => `${LABELS[k]}: ${show(k, b[k])} → ${show(k, a[k])}`);
  if (input.tags) ch.push("tags updated");
  if (ch.length) ctx.log("expense", id, "update", `Edited "${after.title}": ${ch.join("; ")}`);
  return { ok: true };
});

on("DELETE", "/api/expenses/:id", (ctx) => {
  const id = idParam(ctx);
  const e = ctx.store.col("expenses").get(id);
  const r = E.softDeleteExpenses(ctx, [id]);
  if (e && r.count) ctx.log("expense", id, "delete", `Moved "${e.title}" (${formatINR(e.amount_paise)}) to recycle bin`);
  return r;
});

on("POST", "/api/expenses/:id/duplicate", (ctx) => {
  const id = idParam(ctx);
  const date = z.object({ date: zDate.optional() }).safeParse(ctx.body ?? {});
  const nid = E.duplicateExpense(ctx, id, date.success ? date.data.date : undefined);
  ctx.log("expense", nid, "create", `Duplicated "${ctx.store.col("expenses").get(nid)!.title}"`);
  return { id: nid };
});

on("POST", "/api/expenses/:id/adjust-advances", (ctx) => {
  const id = idParam(ctx);
  const { date } = parse(ctx, z.object({ date: zDate }));
  const applied = P.autoAdjust(ctx, id, date);
  if (applied) ctx.log("expense", id, "payment", `Adjusted ${formatINR(applied)} of advances against this bill`);
  return { applied };
});

on("POST", "/api/expenses/bulk", (ctx) => {
  const input = parse(ctx, z.object({
    action: z.enum(["delete", "restore", "move", "markPaid", "setCostType"]), ids: z.array(z.number().int().positive()).min(1).max(5000),
    category_id: z.number().int().positive().optional(), method: z.enum(PAYMENT_METHOD_VALUES).optional(), date: zDate.optional(), cost_type: z.enum(COST_TYPE_VALUES).optional(),
  }));
  switch (input.action) {
    case "delete": {
      const r = E.softDeleteExpenses(ctx, input.ids);
      ctx.log("expense", null, "delete", `Moved ${r.count} expenses to recycle bin`);
      return r;
    }
    case "restore": {
      const r = E.restoreExpenses(ctx, input.ids);
      ctx.log("expense", null, "restore", `Restored ${r.restored} expenses`);
      return r;
    }
    case "move": {
      if (!input.category_id) throw bad("Choose a section");
      C.assertCategory(ctx.store, input.category_id);
      const path = new C.CategoryIndex(C.loadCategories(ctx.store)).path(input.category_id);
      let count = 0;
      for (const id of input.ids) {
        const e = ctx.store.col("expenses").get(id);
        if (!e || e.deleted_at) continue;
        put(ctx, "expenses", { ...e, category_id: input.category_id, updated_at: nowTs() });
        ctx.log("expense", id, "update", `Moved to "${path}"`);
        count++;
      }
      return { count };
    }
    case "setCostType": {
      if (!input.cost_type) throw bad("Choose a cost type");
      for (const id of input.ids) {
        const e = ctx.store.col("expenses").get(id);
        if (e && !e.deleted_at) put(ctx, "expenses", { ...e, cost_type: input.cost_type, updated_at: nowTs() });
      }
      return { count: input.ids.length };
    }
    case "markPaid": {
      if (!input.date) throw bad("Payment date is required");
      const { rows } = E.listExpenses(ctx.store, { ids: input.ids, status: "pending" });
      let total = 0;
      for (const e of rows) {
        P.createPayment(ctx, { kind: "payment", expense_id: e.id, date: input.date, amount_paise: e.remaining, method: input.method ?? "cash", remarks: "Marked as fully paid" });
        ctx.log("expense", e.id, "payment", `Paid balance ${formatINR(e.remaining)}`);
        total += e.remaining;
      }
      return { count: rows.length, total };
    }
  }
});

// ---- payments & adjustments ----------------------------------------------------------
on("POST", "/api/payments", (ctx) => {
  const input = parse(ctx, P.paymentInput);
  const id = P.createPayment(ctx, input);
  if (input.kind === "advance") ctx.log("supplier", input.supplier_id ?? null, "payment", `Advance of ${formatINR(input.amount_paise)} paid to ${ctx.store.col("suppliers").get(input.supplier_id!)?.name} (${methodLabel(input.method)})`);
  else ctx.log("expense", input.expense_id ?? null, "payment", `Payment of ${formatINR(input.amount_paise)} recorded (${methodLabel(input.method)}${input.reference ? ", ref " + input.reference : ""})`);
  return { id };
});
on("PATCH", "/api/payments/:id", (ctx) => {
  const id = idParam(ctx);
  const input = parse(ctx, P.paymentUpdate);
  const before = P.updatePayment(ctx, id, input);
  ctx.log(before.kind === "advance" ? "supplier" : "expense", before.kind === "advance" ? before.supplier_id : before.expense_id, "update", `${before.kind === "advance" ? "Advance" : "Payment"} edited: ${formatINR(before.amount_paise)} → ${formatINR(input.amount_paise ?? before.amount_paise)}`);
  return { ok: true };
});
on("DELETE", "/api/payments/:id", (ctx) => {
  const p = P.deletePayment(ctx, idParam(ctx));
  ctx.log(p.kind === "advance" ? "supplier" : "expense", p.kind === "advance" ? p.supplier_id : p.expense_id, "delete", `${p.kind === "advance" ? "Advance" : "Payment"} of ${formatINR(p.amount_paise)} moved to recycle bin`);
  return { ok: true, id: p.id };
});
on("POST", "/api/adjustments", (ctx) => {
  const input = parse(ctx, P.adjustmentInput);
  const id = P.createAdjustment(ctx, input);
  ctx.log("expense", input.expense_id, "payment", `Adjusted ${formatINR(input.amount_paise)} from an advance against this bill`);
  return { id };
});
on("DELETE", "/api/adjustments/:id", (ctx) => {
  const a = P.deleteAdjustment(ctx, idParam(ctx));
  ctx.log("expense", a.expense_id, "update", `Removed advance adjustment of ${formatINR(a.amount_paise)}`);
  return { ok: true };
});

// ---- suppliers & labour ----------------------------------------------------------------
on("GET", "/api/suppliers", (ctx) => ({ suppliers: S.supplierSummaries(ctx.store, { kind: ctx.query.get("kind") }) }));
on("POST", "/api/suppliers", (ctx) => {
  const id = S.createSupplier(ctx, ctx.body as never);
  const s = ctx.store.col("suppliers").get(id)!;
  ctx.log("supplier", id, "create", `${supplierKindLabel(s.kind)} "${s.name}" added`);
  return { id };
});
on("GET", "/api/suppliers/:id", (ctx) => S.supplierDetail(ctx.store, idParam(ctx)));
on("PATCH", "/api/suppliers/:id", (ctx) => {
  const id = idParam(ctx);
  const input = parse(ctx, S.supplierInput.partial());
  const cur = ctx.store.col("suppliers").get(id);
  if (!cur || cur.deleted_at) throw notFound("Supplier");
  const def = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined));
  put(ctx, "suppliers", { ...cur, ...def, is_active: input.is_active === false ? 0 : input.is_active === true ? 1 : cur.is_active, updated_at: nowTs() } as never);
  ctx.log("supplier", id, "update", `Details of "${input.name ?? cur.name}" updated`);
  return { ok: true };
});
on("DELETE", "/api/suppliers/:id", (ctx) => {
  const id = idParam(ctx);
  const s = ctx.store.col("suppliers").get(id);
  if (!s || s.deleted_at) throw notFound("Supplier");
  put(ctx, "suppliers", { ...s, deleted_at: nowTs() });
  ctx.log("supplier", id, "delete", `"${s.name}" moved to recycle bin (their expenses are kept)`);
  return { ok: true };
});
on("GET", "/api/labour/attendance", (ctx) => {
  const to = ctx.query.get("to") || todayISO();
  const from = ctx.query.get("from") || addDays(to, -6);
  if (!isISODate(from) || !isISODate(to)) throw bad("Invalid date range");
  return S.getAttendance(ctx.store, from, to);
});
on("PUT", "/api/labour/attendance", (ctx) => {
  const n = S.upsertAttendance(ctx, ctx.body as never);
  if (n) ctx.log("attendance", null, "update", `Attendance updated (${n} entr${n === 1 ? "y" : "ies"})`);
  return { changed: n };
});
on("POST", "/api/labour/wage-bill", (ctx) => {
  const r = S.createWageBill(ctx, ctx.body as never);
  ctx.log("expense", r.id, "create", `Wage bill created from ${r.days} attendance day(s) – ${formatINR(r.total)}`);
  return r;
});

// ---- attachments -------------------------------------------------------------------------
on("GET", "/api/attachments", (ctx) => {
  const q = ctx.query.get("q")?.trim().toLowerCase();
  const idx = new C.CategoryIndex(C.loadCategories(ctx.store, true));
  const exps = ctx.store.col("expenses");
  const rows = [...ctx.store.col("attachments").values()]
    .filter((a) => !a.deleted_at && a.expense_id && exps.get(a.expense_id) && !exps.get(a.expense_id)!.deleted_at)
    .map((a) => {
      const e = exps.get(a.expense_id!)!;
      const sup = e.supplier_id ? ctx.store.col("suppliers").get(e.supplier_id)?.name ?? null : null;
      return { id: a.id, original_name: a.original_name, mime: a.mime, size_bytes: a.size_bytes, created_at: a.created_at, expense_id: e.id, title: e.title, date: e.date, amount_paise: e.amount_paise, category_id: e.category_id, category: idx.path(e.category_id), supplier_name: sup };
    })
    .filter((r) => !q || `${r.original_name} ${r.title} ${r.supplier_name ?? ""}`.toLowerCase().includes(q))
    .sort((a, b) => (a.date === b.date ? b.id - a.id : a.date < b.date ? 1 : -1));
  const withFiles = new Set(rows.map((r) => r.expense_id));
  const withoutReceipt = [...exps.values()].filter((e) => !e.deleted_at && !withFiles.has(e.id)).length;
  return { attachments: rows, withoutReceipt };
});
on("POST", "/api/attachments", async (ctx) => {
  const expenseId = Number(ctx.fields.expense_id);
  if (!Number.isFinite(expenseId)) throw bad("expense_id is required");
  if (!ctx.files.length) throw bad("Choose at least one file");
  const saved: { id: Id; name: string; duplicate: boolean }[] = [];
  for (const f of ctx.files) {
    const r = await saveAttachment(ctx, expenseId, f);
    saved.push({ id: r.id, name: f.name, duplicate: r.duplicate });
  }
  const fresh = saved.filter((s) => !s.duplicate);
  if (fresh.length) ctx.log("expense", expenseId, "attach", `Attached ${fresh.map((s) => `"${s.name}"`).join(", ")}`);
  return { saved };
});
on("GET", "/api/attachments/:id", async (ctx) => {
  const id = idParam(ctx);
  const a = ctx.store.col("attachments").get(id);
  if (!a) throw notFound("File");
  const f = await ctx.store.getFile(id);
  if (!f) throw notFound("File contents");
  return download(a.original_name, a.mime, f.data);
});
on("DELETE", "/api/attachments/:id", (ctx) => {
  const id = idParam(ctx);
  const a = ctx.store.col("attachments").get(id);
  if (!a || a.deleted_at) throw notFound("File");
  put(ctx, "attachments", { ...a, deleted_at: nowTs() });
  ctx.log("expense", a.expense_id, "attach", `Removed file "${a.original_name}" (in recycle bin)`);
  return { ok: true };
});

// ---- dashboard, pending, reports, misc -------------------------------------------------------
on("GET", "/api/dashboard", (ctx) => dashboard(ctx.store, { categoryId: num(ctx.query, "category"), from: ctx.query.get("from"), to: ctx.query.get("to") }));

on("GET", "/api/pending", (ctx) => {
  const sp = ctx.query;
  const { rows, totals } = E.listExpenses(ctx.store, { status: "pending", categoryId: num(sp, "category"), supplierId: num(sp, "supplier"), q: sp.get("q") }, { sort: "date", dir: "asc" });
  const today = todayISO();
  const soon = addDays(today, 7);
  const overdue = rows.filter((r) => r.due_date && r.due_date < today);
  const dueSoon = rows.filter((r) => r.due_date && r.due_date >= today && r.due_date <= soon);
  const suppliers = S.supplierSummaries(ctx.store).filter((s) => s.outstanding > 0 || s.advance_unadjusted > 0);
  return { rows, totals, overdue: { count: overdue.length, amount: overdue.reduce((a, r) => a + r.remaining, 0) }, dueSoon: { count: dueSoon.length, amount: dueSoon.reduce((a, r) => a + r.remaining, 0) }, suppliers, today };
});

on("GET", "/api/reports", async (ctx) => {
  const sp = ctx.query;
  const type = sp.get("type") || "complete";
  if (!REPORT_TYPES.some((t) => t.value === type)) throw bad("Unknown report type");
  const from = sp.get("from");
  const to = sp.get("to");
  if ((from && !isISODate(from)) || (to && !isISODate(to))) throw bad("Invalid date range");
  const report = buildReport(ctx.store, { type, from, to, categoryId: num(sp, "category"), supplierId: num(sp, "supplier"), status: sp.get("status") });
  const format = sp.get("format") || "json";
  if (format === "csv") return download(safeFileName(report, "csv"), "text/csv", reportToCSV(report));
  if (format === "xlsx") return download(safeFileName(report, "xlsx"), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", await reportToXLSX(report));
  if (format === "pdf") return download(safeFileName(report, "pdf"), "application/pdf", await reportToPDF(report));
  return { report, types: REPORT_TYPES };
});

on("GET", "/api/meta", (ctx) => {
  const exps = [...ctx.store.col("expenses").values()].filter((e) => !e.deleted_at);
  const cats = ctx.store.col("categories");
  const liveCat = (id: Id) => cats.get(id) && !cats.get(id)!.deleted_at;
  const lastByCat = new Map<Id, string>();
  const countByCat = new Map<Id, number>();
  for (const e of exps) {
    if (!liveCat(e.category_id)) continue;
    if ((lastByCat.get(e.category_id) ?? "") < e.created_at) lastByCat.set(e.category_id, e.created_at);
    countByCat.set(e.category_id, (countByCat.get(e.category_id) ?? 0) + 1);
  }
  const sups = [...ctx.store.col("suppliers").values()].filter((s) => !s.deleted_at);
  const lastBySup = new Map<Id, string>();
  for (const e of exps) if (e.supplier_id && (lastBySup.get(e.supplier_id) ?? "") < e.created_at) lastBySup.set(e.supplier_id, e.created_at);
  const unitCount = new Map<string, number>();
  for (const e of exps) if (e.unit) unitCount.set(e.unit, (unitCount.get(e.unit) ?? 0) + 1);
  const tagCount = new Map<string, number>();
  for (const e of exps) for (const t of e.tags ?? []) tagCount.set(t, (tagCount.get(t) ?? 0) + 1);
  const latestTitle = new Map<string, (typeof exps)[number]>();
  for (const e of [...exps].sort((a, b) => a.id - b.id)) latestTitle.set(e.title.toLowerCase(), e);
  return {
    recentCategories: recent([...lastByCat.entries()], ([, t]) => t).slice(0, 8).map(([id]) => id),
    frequentCategories: [...countByCat.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([id]) => id),
    recentSuppliers: recent(sups.filter((s) => lastBySup.has(s.id)), (s) => lastBySup.get(s.id)!).slice(0, 8).map((s) => ({ id: s.id, name: s.name, kind: s.kind })),
    suppliers: [...sups].sort((a, b) => b.is_active - a.is_active || a.name.localeCompare(b.name)).map((s) => ({ id: s.id, name: s.name, kind: s.kind, service: s.service, phone: s.phone })),
    units: [...new Set([...[...unitCount.entries()].sort((a, b) => b[1] - a[1]).map(([u]) => u), ...COMMON_UNITS])],
    tags: [...tagCount.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name, n]) => ({ name, n })),
    titles: [...latestTitle.values()].sort((a, b) => b.id - a.id).slice(0, 200).map((e) => ({ title: e.title, category_id: e.category_id, unit: e.unit, unit_price_paise: e.unit_price_paise, supplier_id: e.supplier_id })),
  };
});

on("GET", "/api/materials", (ctx) => {
  const item = ctx.query.get("item");
  const exps = [...ctx.store.col("expenses").values()].filter((e) => !e.deleted_at && e.unit && e.unit_price_paise !== null && (e.quantity_milli ?? 0) > 0);
  const key = (e: (typeof exps)[number]) => `${e.title.trim().toLowerCase()}|${e.unit!.toLowerCase()}`;
  const groups = new Map<string, typeof exps>();
  for (const e of exps) groups.set(key(e), [...(groups.get(key(e)) ?? []), e]);
  const items = [...groups.entries()]
    .map(([k, es]) => ({ key: k, title: es[es.length - 1].title, unit: es[0].unit!, purchases: es.length, qty: es.reduce((a, e) => a + e.quantity_milli!, 0), amount: es.reduce((a, e) => a + e.amount_paise, 0), min_rate: Math.min(...es.map((e) => e.unit_price_paise!)), max_rate: Math.max(...es.map((e) => e.unit_price_paise!)), last_date: es.map((e) => e.date).sort().at(-1)! }))
    .sort((a, b) => b.amount - a.amount);
  let history: unknown[] = [];
  let bySupplier: unknown[] = [];
  if (item && groups.has(item)) {
    const es = groups.get(item)!.sort((a, b) => (a.date === b.date ? a.id - b.id : a.date < b.date ? -1 : 1));
    const sname = (id: Id | null) => (id ? ctx.store.col("suppliers").get(id)?.name ?? null : null);
    history = es.map((e) => ({ id: e.id, date: e.date, title: e.title, quantity_milli: e.quantity_milli, unit: e.unit, unit_price_paise: e.unit_price_paise, amount_paise: e.amount_paise, supplier_name: sname(e.supplier_id) }));
    const bs = new Map<string, typeof es>();
    for (const e of es) {
      const k = String(e.supplier_id ?? "none");
      bs.set(k, [...(bs.get(k) ?? []), e]);
    }
    bySupplier = [...bs.values()]
      .map((g) => {
        const qty = g.reduce((a, e) => a + e.quantity_milli!, 0);
        const amount = g.reduce((a, e) => a + e.amount_paise, 0);
        return { supplier_name: sname(g[0].supplier_id) ?? "— No supplier —", purchases: g.length, qty, amount, min_rate: Math.min(...g.map((e) => e.unit_price_paise!)), max_rate: Math.max(...g.map((e) => e.unit_price_paise!)), avg_rate: Math.round((amount * 1000) / qty), last_date: g.map((e) => e.date).sort().at(-1)! };
      })
      .sort((a, b) => a.avg_rate - b.avg_rate);
  }
  return { items, history, bySupplier };
});

on("GET", "/api/calendar", (ctx) => {
  const m = ctx.query.get("month") || todayISO().slice(0, 7);
  const from = `${m}-01`;
  const to = endOfMonth(from);
  const days = new Map<string, { date: string; spent: number; count: number }>();
  for (const e of ctx.store.col("expenses").values()) {
    if (e.deleted_at || e.date < from || e.date > to) continue;
    const d = days.get(e.date) ?? { date: e.date, spent: 0, count: 0 };
    d.spent += e.amount_paise;
    d.count++;
    days.set(e.date, d);
  }
  const exps = ctx.store.col("expenses");
  const pay = new Map<string, number>();
  for (const p of ctx.store.col("payments").values()) {
    if (p.deleted_at || p.date < from || p.date > to) continue;
    if (p.expense_id && exps.get(p.expense_id)?.deleted_at) continue;
    pay.set(p.date, (pay.get(p.date) ?? 0) + p.amount_paise);
  }
  return { month: m, from, to, days: [...days.values()], payments: [...pay.entries()].map(([date, paid]) => ({ date, paid })) };
});

on("GET", "/api/activity", async (ctx) => {
  const limit = Math.min(Number(ctx.query.get("limit") || 200) || 200, 2000);
  const entity = ctx.query.get("entity");
  const rows = await ctx.store.listActivity({ limit: entity ? limit * 4 : limit, before: num(ctx.query, "before") });
  return {
    rows: rows.filter((r) => !entity || r.entity === entity).slice(0, limit).map((r) => ({ id: r.id, entity: r.entity, entity_id: r.entity_id, action: r.action, summary: r.summary, created_at: r.created_at, username: r.user })),
  };
});

// ---- trash -----------------------------------------------------------------------------
const trashItem = z.object({ entity: z.enum(["expense", "category", "supplier", "payment", "attachment", "project"]), id: z.number().int().positive() });
on("GET", "/api/trash", (ctx) => listTrash(ctx));
on("POST", "/api/trash", (ctx) => {
  const input = parse(ctx, trashItem.extend({ action: z.enum(["restore", "purge"]) }));
  if (input.action === "restore") {
    const r = restoreItem(ctx, input.entity, input.id);
    ctx.log(input.entity, input.id, "restore", `Restored ${input.entity} from recycle bin`);
    return r;
  }
  const r = purgeItem(ctx, input.entity, input.id);
  ctx.after.push(async () => {
    for (const f of r.files) await ctx.store.deleteFile(f);
    if (r.purgeProject) await ctx.store.purgeProject(r.purgeProject);
  });
  ctx.log(input.entity, input.id, "purge", r.summary);
  return { summary: r.summary };
});
on("DELETE", "/api/trash", (ctx) => {
  const t = listTrash(ctx);
  let done = 0;
  const skipped: string[] = [];
  const files: Id[] = [];
  const attempt = (entity: "expense" | "category" | "supplier" | "payment" | "attachment", id: Id) => {
    const mark = ctx.undo.length;
    try {
      files.push(...purgeItem(ctx, entity, id).files);
      done++;
    } catch (e) {
      ctx.undo.splice(mark).reverse().forEach((u) => u());
      ctx.ops.length = Math.min(ctx.ops.length, mark);
      skipped.push(e instanceof Error ? e.message : String(e));
    }
  };
  t.attachments.forEach((a) => attempt("attachment", a.id));
  t.payments.forEach((p) => attempt("payment", p.id));
  t.expenses.forEach((e) => attempt("expense", e.id));
  t.categories.forEach((c) => attempt("category", c.id));
  t.suppliers.forEach((s) => attempt("supplier", s.id));
  ctx.after.push(async () => {
    for (const f of files) await ctx.store.deleteFile(f);
  });
  ctx.log("trash", null, "purge", `Emptied recycle bin (${done} item${done === 1 ? "" : "s"} permanently deleted)`);
  return { done, skipped };
});

// ---- sample, import, backup ------------------------------------------------------------
on("POST", "/api/sample", async (ctx) => {
  const ts = nowTs();
  const id = newId();
  await ctx.store.write([{ coll: "projects", id, data: { id, name: "Sample House (demo)", budget_paise: 45_00_000_00, start_date: null, notes: "Demo data — safe to delete from Settings.", is_sample: 1, created_at: ts, updated_at: ts, deleted_at: null } }]);
  await ctx.store.selectProject(id);
  const sctx: RCtx = { ...ctx, projectId: id, ops: [], undo: [], log: makeLogger(ctx.store, ctx.user, id) };
  fillSampleProject(sctx);
  await ctx.store.write(sctx.ops);
  sctx.log("project", id, "create", "Sample project created");
  return { id };
});

on("POST", "/api/import", async (ctx) => {
  const f = ctx.files[0];
  if (!f) throw bad("Choose an Excel or CSV file");
  const dryRun = ctx.fields.dryRun !== "0";
  const r = await importExpenses(ctx, f, { dryRun, includeDuplicates: ctx.fields.includeDuplicates === "1" });
  if (dryRun) {
    // Preview only: throw away anything created while checking.
    for (const u of ctx.undo.reverse()) u();
    ctx.ops.length = 0;
  } else ctx.log("import", null, "create", `Imported ${r.created} expenses from "${f.name}"`);
  return r;
});
on("GET", "/api/import/template", async () => download("ghar-hisab-import-template.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", await templateXLSX()));

on("GET", "/api/backup", async (ctx) => {
  const b = await createBackupZip(ctx.store);
  try {
    localStorage.setItem("gh_last_backup", new Date().toISOString());
  } catch {}
  ctx.log("backup", null, "export", `Full backup downloaded (${b.counts.expenses} expenses, ${b.counts.attachments} files)`);
  return download(b.name, "application/zip", b.data);
});
on("POST", "/api/backup/restore", async (ctx) => {
  const f = ctx.files[0];
  if (!f) throw bad("Choose a backup .zip file");
  const r = await restoreBackupZip(ctx.store, f.data);
  makeLogger(ctx.store, ctx.user, ctx.store.projectId)("backup", null, "restore", `Backup restored (${r.counts.expenses} expenses, ${r.files} files)`);
  return r;
});

