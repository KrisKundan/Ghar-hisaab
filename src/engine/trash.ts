import type { Ctx } from "./core";
import { bad, notFound, put } from "./core";
import { CategoryIndex, loadCategories, restoreCategory } from "./categories";
import { restoreExpenses } from "./expenses";
import { restorePayment } from "./payments";
import { nowTs } from "./store";
import type { Id } from "./types";
import { methodLabel } from "@/lib/constants";
import { formatINR } from "@/lib/money";

export type TrashEntity = "expense" | "category" | "supplier" | "payment" | "attachment" | "project";
const byDeleted = <T extends { deleted_at: string | null }>(a: T, b: T) => ((a.deleted_at ?? "") < (b.deleted_at ?? "") ? 1 : -1);

export function listTrash(ctx: Ctx) {
  const s = ctx.store;
  const all = loadCategories(s, true);
  const idx = new CategoryIndex(all);
  const exps = s.col("expenses");
  const sups = s.col("suppliers");
  return {
    expenses: [...exps.values()].filter((e) => e.deleted_at).sort(byDeleted)
      .map((e) => ({ id: e.id, title: e.title, date: e.date, amount_paise: e.amount_paise, deleted_at: e.deleted_at!, category_id: e.category_id, category: idx.path(e.category_id) })),
    categories: all.filter((c) => c.deleted_at && !(c.parent_id && idx.byId.get(c.parent_id)?.deleted_at === c.deleted_at)).sort(byDeleted)
      .map((c) => ({ id: c.id, name: idx.path(c.id), deleted_at: c.deleted_at!, children: idx.subtree(c.id).length - 1 })),
    suppliers: [...sups.values()].filter((x) => x.deleted_at).sort(byDeleted).map((x) => ({ id: x.id, name: x.name, kind: x.kind, deleted_at: x.deleted_at })),
    payments: [...s.col("payments").values()]
      .filter((p) => p.deleted_at && (!p.expense_id || (exps.get(p.expense_id) && !exps.get(p.expense_id)!.deleted_at))).sort(byDeleted)
      .map((p) => {
        const e = p.expense_id ? exps.get(p.expense_id) : undefined;
        return { id: p.id, kind: p.kind, date: p.date, amount_paise: p.amount_paise, method: p.method, method_label: methodLabel(p.method), deleted_at: p.deleted_at, expense_title: e?.title ?? null, supplier_name: (p.supplier_id ? sups.get(p.supplier_id)?.name : null) ?? (e?.supplier_id ? sups.get(e.supplier_id)?.name : null) ?? null };
      }),
    attachments: [...s.col("attachments").values()]
      .filter((a) => a.deleted_at && (!a.expense_id || (exps.get(a.expense_id) && !exps.get(a.expense_id)!.deleted_at))).sort(byDeleted)
      .map((a) => ({ id: a.id, original_name: a.original_name, mime: a.mime, size_bytes: a.size_bytes, deleted_at: a.deleted_at, expense_title: a.expense_id ? exps.get(a.expense_id)?.title ?? null : null, expense_id: a.expense_id })),
    projects: [...s.projects.values()].filter((p) => p.deleted_at).sort(byDeleted).map((p) => ({ id: p.id, name: p.name, deleted_at: p.deleted_at })),
  };
}

export function restoreItem(ctx: Ctx, entity: TrashEntity, id: Id) {
  const s = ctx.store;
  switch (entity) {
    case "expense":
      return restoreExpenses(ctx, [id]);
    case "category":
      restoreCategory(ctx, id);
      return { warnings: [] };
    case "supplier": {
      const x = s.col("suppliers").get(id);
      if (!x) throw notFound("Supplier");
      put(ctx, "suppliers", { ...x, deleted_at: null });
      return { warnings: [] };
    }
    case "payment":
      restorePayment(ctx, id);
      return { warnings: [] };
    case "attachment": {
      const a = s.col("attachments").get(id);
      if (!a) throw notFound("File");
      put(ctx, "attachments", { ...a, deleted_at: null });
      return { warnings: [] };
    }
    case "project": {
      const p = s.projects.get(id);
      if (!p) throw notFound("Project");
      put(ctx, "projects", { ...p, deleted_at: null, updated_at: nowTs() });
      return { warnings: [] };
    }
  }
}

/** Permanently delete. Returns ids of stored files to remove afterwards. */
export function purgeItem(ctx: Ctx, entity: TrashEntity, id: Id): { summary: string; files: Id[]; purgeProject?: Id } {
  const s = ctx.store;
  switch (entity) {
    case "expense": {
      const e = s.col("expenses").get(id);
      if (!e || !e.deleted_at) throw notFound("Expense in recycle bin");
      const files: Id[] = [];
      for (const a of [...s.col("adjustments").values()]) if (a.expense_id === id) put(ctx, "adjustments", null, a.id);
      for (const p of [...s.col("payments").values()]) if (p.expense_id === id) put(ctx, "payments", null, p.id);
      for (const a of [...s.col("attachments").values()]) if (a.expense_id === id) (put(ctx, "attachments", null, a.id), files.push(a.id));
      for (const a of [...s.col("attendance").values()]) if (a.expense_id === id) put(ctx, "attendance", { ...a, expense_id: null });
      put(ctx, "expenses", null, id);
      return { summary: `Permanently deleted expense "${e.title}" (${formatINR(e.amount_paise)})`, files };
    }
    case "category": {
      const idx = new CategoryIndex(loadCategories(s, true));
      const c = idx.byId.get(id);
      if (!c?.deleted_at) throw notFound("Section in recycle bin");
      const ids = new Set(idx.subtree(id));
      const n = [...s.col("expenses").values()].filter((e) => ids.has(e.category_id)).length;
      if (n) throw bad(`${n} expense(s) — some may be in the recycle bin — still belong to this section. Delete or move them first.`);
      for (const cid of ids) put(ctx, "categories", null, cid);
      return { summary: `Permanently deleted section "${c.name}"`, files: [] };
    }
    case "supplier": {
      const x = s.col("suppliers").get(id);
      if (!x || !x.deleted_at) throw notFound("Supplier in recycle bin");
      const used = [...s.col("expenses").values()].filter((e) => e.supplier_id === id).length + [...s.col("payments").values()].filter((p) => p.supplier_id === id && p.kind === "advance").length;
      if (used) throw bad(`"${x.name}" is linked to ${used} expense(s) or advance(s), so it is kept for your records. You can leave it in the recycle bin.`);
      for (const a of [...s.col("attendance").values()]) if (a.supplier_id === id) put(ctx, "attendance", null, a.id);
      for (const p of [...s.col("payments").values()]) if (p.supplier_id === id) put(ctx, "payments", { ...p, supplier_id: null });
      put(ctx, "suppliers", null, id);
      return { summary: `Permanently deleted "${x.name}"`, files: [] };
    }
    case "payment": {
      const p = s.col("payments").get(id);
      if (!p || !p.deleted_at) throw notFound("Payment in recycle bin");
      for (const a of [...s.col("adjustments").values()]) if (a.advance_id === id) put(ctx, "adjustments", null, a.id);
      put(ctx, "payments", null, id);
      return { summary: `Permanently deleted ${p.kind} of ${formatINR(p.amount_paise)}`, files: [] };
    }
    case "attachment": {
      const a = s.col("attachments").get(id);
      if (!a || !a.deleted_at) throw notFound("File in recycle bin");
      put(ctx, "attachments", null, id);
      return { summary: `Permanently deleted file "${a.original_name}"`, files: [id] };
    }
    case "project": {
      const p = s.projects.get(id);
      if (!p || !p.deleted_at) throw notFound("Project in recycle bin");
      if (id === ctx.projectId) throw bad("Open another project before permanently deleting this one.");
      return { summary: `Permanently deleted project "${p.name}"`, files: [], purgeProject: id };
    }
  }
}
