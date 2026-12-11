import type { Ctx } from "./core";
import { AppError, bad, notFound, put, paidOf } from "./core";
import { newId, nowTs } from "./store";
import type { Store } from "./store";
import type { Category, Id } from "./types";
import { SUGGESTED_CATEGORIES, type CostType } from "@/lib/constants";

export type CategoryNode = Category & {
  depth: number; path: string; children: CategoryNode[]; own_spent: number; spent: number; paid: number; pending: number; count: number; child_budget_total: number;
};

export function loadCategories(store: Store, includeDeleted = false): Category[] {
  return [...store.col("categories").values()]
    .filter((c) => includeDeleted || !c.deleted_at)
    .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
}

export class CategoryIndex {
  byId = new Map<Id, Category>();
  children = new Map<Id | null, Category[]>();
  constructor(rows: Category[]) {
    for (const r of rows) this.byId.set(r.id, r);
    for (const r of rows) {
      const p = r.parent_id !== null && this.byId.has(r.parent_id) ? r.parent_id : null;
      if (!this.children.has(p)) this.children.set(p, []);
      this.children.get(p)!.push(r);
    }
  }
  path(id: Id | null | undefined, sep = " › "): string {
    if (!id) return "";
    const names: string[] = [];
    let cur = this.byId.get(id);
    let guard = 0;
    while (cur && guard++ < 50) {
      names.unshift(cur.name);
      cur = cur.parent_id ? this.byId.get(cur.parent_id) : undefined;
    }
    return names.join(sep);
  }
  subtree(id: Id): Id[] {
    const out: Id[] = [];
    const walk = (cid: Id) => {
      out.push(cid);
      for (const c of this.children.get(cid) ?? []) walk(c.id);
    };
    if (this.byId.has(id)) walk(id);
    return out;
  }
  ancestors(id: Id): Id[] {
    const out: Id[] = [];
    let cur = this.byId.get(id);
    let guard = 0;
    while (cur?.parent_id && guard++ < 50) {
      out.push(cur.parent_id);
      cur = this.byId.get(cur.parent_id);
    }
    return out;
  }
  topLevelOf(id: Id): Id {
    const anc = this.ancestors(id);
    return anc.length ? anc[anc.length - 1] : id;
  }
  costType(id: Id): CostType | null {
    let cur = this.byId.get(id);
    let guard = 0;
    while (cur && guard++ < 50) {
      if (cur.cost_type) return cur.cost_type;
      cur = cur.parent_id ? this.byId.get(cur.parent_id) : undefined;
    }
    return null;
  }
}

export function categoryTree(store: Store, opts: { from?: string | null; to?: string | null } = {}): CategoryNode[] {
  const rows = loadCategories(store);
  const sums = new Map<Id, { spent: number; paid: number; count: number }>();
  for (const e of store.col("expenses").values()) {
    if (e.deleted_at) continue;
    if (opts.from && e.date < opts.from) continue;
    if (opts.to && e.date > opts.to) continue;
    const s = sums.get(e.category_id) ?? { spent: 0, paid: 0, count: 0 };
    s.spent += e.amount_paise;
    s.paid += Math.min(e.amount_paise, paidOf(store, e.id));
    s.count++;
    sums.set(e.category_id, s);
  }
  const idx = new CategoryIndex(rows);
  const build = (parent: Id | null, depth: number): CategoryNode[] =>
    (idx.children.get(parent) ?? []).map((r) => {
      const children = build(r.id, depth + 1);
      const own = sums.get(r.id);
      const spent = (own?.spent ?? 0) + children.reduce((a, c) => a + c.spent, 0);
      const paid = (own?.paid ?? 0) + children.reduce((a, c) => a + c.paid, 0);
      const count = (own?.count ?? 0) + children.reduce((a, c) => a + c.count, 0);
      return {
        ...r, depth, path: idx.path(r.id), children, own_spent: own?.spent ?? 0, spent, paid, pending: spent - paid, count,
        child_budget_total: children.reduce((a, c) => a + (c.budget_paise ?? 0), 0),
      };
    });
  return build(null, 0);
}

export function flattenTree(nodes: CategoryNode[]): CategoryNode[] {
  const out: CategoryNode[] = [];
  const walk = (ns: CategoryNode[]) => ns.forEach((n) => (out.push(n), walk(n.children)));
  walk(nodes);
  return out;
}

export function assertCategory(store: Store, id: Id, allowDeleted = false) {
  const c = store.col("categories").get(id);
  if (!c || (!allowDeleted && c.deleted_at)) throw notFound("Section");
  return c;
}

function siblings(store: Store, parent: Id | null) {
  return loadCategories(store).filter((c) => (c.parent_id ?? null) === parent);
}

export function createCategory(ctx: Ctx, input: { name: string; parent_id?: Id | null; budget_paise?: number | null; cost_type?: CostType | null }) {
  const name = input.name.trim();
  if (!name) throw bad("Name is required");
  const parent = input.parent_id ?? null;
  if (parent) assertCategory(ctx.store, parent);
  const sib = siblings(ctx.store, parent);
  if (sib.some((c) => c.name.toLowerCase() === name.toLowerCase())) throw bad(`"${name}" already exists at this level`);
  const ts = nowTs();
  const row: Category = {
    id: newId(), project_id: ctx.projectId, parent_id: parent, name, sort_order: sib.reduce((m, c) => Math.max(m, c.sort_order), -1) + 1,
    budget_paise: input.budget_paise ?? null, cost_type: input.cost_type ?? null, is_favorite: 0, created_at: ts, updated_at: ts, deleted_at: null,
  };
  put(ctx, "categories", row);
  return row.id;
}

export function ensureCategoryPath(ctx: Ctx, path: string[]): Id {
  let parent: Id | null = null;
  for (const raw of path) {
    const name = raw.trim();
    if (!name) continue;
    const found: Category | undefined = siblings(ctx.store, parent).find((c) => c.name.toLowerCase() === name.toLowerCase());
    parent = found ? found.id : createCategory(ctx, { name, parent_id: parent });
  }
  if (!parent) throw bad("Section is required");
  return parent;
}

export function updateCategory(ctx: Ctx, id: Id, patch: Partial<Category>) {
  const cur = assertCategory(ctx.store, id);
  put(ctx, "categories", { ...cur, ...patch, updated_at: nowTs() });
}

export function moveCategory(ctx: Ctx, id: Id, newParent: Id | null) {
  const idx = new CategoryIndex(loadCategories(ctx.store));
  if (newParent !== null) {
    if (!idx.byId.has(newParent)) throw notFound("Target section");
    if (idx.subtree(id).includes(newParent)) throw bad("A section can't be moved inside itself");
  }
  const order = siblings(ctx.store, newParent).reduce((m, c) => Math.max(m, c.sort_order), -1) + 1;
  updateCategory(ctx, id, { parent_id: newParent, sort_order: order });
}

export function reorder(ctx: Ctx, parent: Id | null, ids: Id[]) {
  ids.forEach((id, i) => {
    const c = ctx.store.col("categories").get(id);
    if (!c || c.deleted_at || (c.parent_id ?? null) !== parent) throw bad("Sections must share the same parent to be reordered");
    if (c.sort_order !== i) put(ctx, "categories", { ...c, sort_order: i });
  });
}

/** Soft-delete a section and its subtree; active expenses must be moved first. */
export function deleteCategory(ctx: Ctx, id: Id, moveTo: Id | null) {
  const idx = new CategoryIndex(loadCategories(ctx.store));
  if (!idx.byId.has(id)) throw notFound("Section");
  const ids = new Set(idx.subtree(id));
  const inside = [...ctx.store.col("expenses").values()].filter((e) => !e.deleted_at && ids.has(e.category_id));
  let moved = 0;
  if (inside.length) {
    if (!moveTo) {
      throw new AppError(409, `This section has ${inside.length} expense${inside.length > 1 ? "s" : ""}. Choose where to move them before deleting.`, { needsMove: true, count: inside.length });
    }
    if (ids.has(moveTo)) throw bad("Choose a section outside the one being deleted");
    assertCategory(ctx.store, moveTo);
    const ts = nowTs();
    for (const e of inside) put(ctx, "expenses", { ...e, category_id: moveTo, updated_at: ts });
    moved = inside.length;
  }
  const ts = nowTs();
  for (const cid of ids) {
    const c = ctx.store.col("categories").get(cid)!;
    if (!c.deleted_at) put(ctx, "categories", { ...c, deleted_at: ts });
  }
  return { deletedIds: [...ids], moved, ts };
}

export function restoreCategory(ctx: Ctx, id: Id) {
  const idx = new CategoryIndex(loadCategories(ctx.store, true));
  const row = idx.byId.get(id);
  if (!row) throw notFound("Section");
  const ts = row.deleted_at;
  const toRestore = new Set<Id>([id]);
  if (ts) for (const cid of idx.subtree(id)) if (idx.byId.get(cid)!.deleted_at === ts) toRestore.add(cid);
  for (const a of idx.ancestors(id)) if (idx.byId.get(a)!.deleted_at) toRestore.add(a);
  const now = nowTs();
  for (const cid of toRestore) {
    const c = ctx.store.col("categories").get(cid)!;
    put(ctx, "categories", { ...c, deleted_at: null, updated_at: now });
  }
  return [...toRestore];
}

export function loadTemplate(ctx: Ctx) {
  for (const top of SUGGESTED_CATEGORIES) {
    const existing = siblings(ctx.store, null).find((c) => c.name.toLowerCase() === top.name.toLowerCase());
    const pid = existing?.id ?? createCategory(ctx, { name: top.name, cost_type: top.cost_type ?? null });
    for (const ch of top.children ?? []) {
      if (!siblings(ctx.store, pid).some((c) => c.name.toLowerCase() === ch.name.toLowerCase())) {
        createCategory(ctx, { name: ch.name, parent_id: pid, cost_type: ch.cost_type ?? null });
      }
    }
  }
}
