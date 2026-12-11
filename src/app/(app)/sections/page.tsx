"use client";
import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  ArrowDown, ArrowUp, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, FolderInput, FolderPlus, FolderTree, MoreHorizontal, Pencil, Plus, Sparkles, Star, Trash2,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { Combobox } from "@/components/ui/combobox";
import { MoneyInput } from "@/components/ui/money-input";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown";
import { Spinner, EmptyState, ErrorState } from "@/components/ui/misc";
import { useConfirm } from "@/components/ui/confirm";
import { PageHeader, Money } from "@/components/common";
import { useQuickAdd } from "@/components/shell/app-shell";
import { useCategories, type CatNode } from "@/lib/hooks";
import { api, ApiError, refreshAll } from "@/lib/client";
import { formatINR, parseINR, paiseToInput } from "@/lib/money";
import { COST_TYPES, costTypeLabel } from "@/lib/constants";
import { cn } from "@/lib/utils";

type EditState = { mode: "create"; parent: CatNode | null } | { mode: "edit"; node: CatNode } | null;

export default function SectionsPage() {
  const { data, error, mutate } = useCategories();
  const [open, setOpen] = React.useState<Set<number>>(new Set());
  const [edit, setEdit] = React.useState<EditState>(null);
  const [moving, setMoving] = React.useState<CatNode | null>(null);
  const [deleting, setDeleting] = React.useState<{ node: CatNode; count: number } | null>(null);
  const confirm = useConfirm();
  const quickAdd = useQuickAdd();
  const initialised = React.useRef(false);

  React.useEffect(() => {
    if (data && !initialised.current) {
      initialised.current = true;
      setOpen(new Set(data.tree.map((n) => n.id)));
    }
  }, [data]);

  if (error) return <ErrorState error={error} onRetry={() => mutate()} />;
  if (!data) return <Spinner />;

  const allIds = data.flat.filter((n) => n.has_children).map((n) => n.id);
  const toggle = (id: number) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const grand = data.tree.reduce((a, n) => a + n.spent, 0);

  const move = async (siblings: CatNode[], idx: number, dir: -1 | 1) => {
    const j = idx + dir;
    if (j < 0 || j >= siblings.length) return;
    const ids = siblings.map((s) => s.id);
    [ids[idx], ids[j]] = [ids[j], ids[idx]];
    await api("POST", "/api/categories/reorder", { parent_id: siblings[idx].parent_id, ids });
    await refreshAll();
  };
  const fav = async (n: CatNode) => {
    await api("PATCH", `/api/categories/${n.id}`, { is_favorite: !n.is_favorite });
    await refreshAll();
    toast.success(n.is_favorite ? "Removed from favourites" : "Added to favourites — shown first in quick add");
  };
  const del = async (n: CatNode) => {
    if (n.count > 0) return setDeleting({ node: n, count: n.count });
    const kids = n.children.length;
    if (!(await confirm({ title: `Delete “${n.name}”?`, description: kids ? `Its ${kids} subsection(s) will be removed too. You can restore them from the recycle bin.` : "You can restore it from the recycle bin.", confirmText: "Delete", destructive: true }))) return;
    try {
      await api("DELETE", `/api/categories/${n.id}`);
      await refreshAll();
      toast("Section moved to recycle bin", { action: { label: "Undo", onClick: async () => (await api("POST", "/api/trash", { action: "restore", entity: "category", id: n.id }), refreshAll()) } });
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setDeleting({ node: n, count: (e.data as { count: number }).count });
      else toast.error((e as Error).message);
    }
  };

  const renderNodes = (nodes: CatNode[]): React.ReactNode =>
    nodes.map((n, i) => {
      const isOpen = open.has(n.id);
      const over = n.budget_paise !== null && n.spent > n.budget_paise;
      return (
        <React.Fragment key={n.id}>
          <div className={cn("group flex items-center gap-2 border-b px-2 py-2 last:border-0 hover:bg-accent/40 sm:px-3", n.depth === 0 && "bg-muted/20")}>
            <div style={{ width: n.depth * 20 }} className="shrink-0" />
            <button onClick={() => n.children.length && toggle(n.id)} className={cn("rounded p-0.5 text-muted-foreground", n.children.length ? "hover:bg-accent" : "invisible")} aria-label={isOpen ? "Collapse" : "Expand"}>
              {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </button>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <Link href={`/expenses?category=${n.id}`} className={cn("truncate hover:text-primary hover:underline", n.depth === 0 ? "font-semibold" : "font-medium")}>
                  {n.name}
                </Link>
                {!!n.is_favorite && <Star className="h-3.5 w-3.5 shrink-0 fill-warning text-warning" />}
                {n.cost_type && <span className="hidden rounded bg-muted px-1.5 text-[10px] text-muted-foreground sm:inline">{costTypeLabel(n.cost_type)}</span>}
              </div>
              <p className="text-xs text-muted-foreground">
                {n.count} expense{n.count === 1 ? "" : "s"}
                {n.children.length ? ` · ${n.children.length} subsection${n.children.length === 1 ? "" : "s"}` : ""}
                {n.budget_paise !== null && (
                  <span className={over ? "text-danger" : ""}>
                    {" "}· budget {formatINR(n.budget_paise, { compact: true })}
                    {over ? " ⚠ over" : ""}
                  </span>
                )}
              </p>
            </div>
            <div className="text-right">
              <Money paise={n.spent} className="text-sm font-semibold" />
              {n.children.length > 0 && n.own_spent > 0 && <p className="text-[11px] text-muted-foreground">{formatINR(n.own_spent, { compact: true })} direct</p>}
              {n.pending > 0 && <p className="text-[11px] text-danger">{formatINR(n.pending, { compact: true })} pending</p>}
            </div>
            <div className="flex shrink-0 items-center">
              <div className="hidden flex-col sm:flex">
                <button disabled={i === 0} onClick={() => move(nodes, i, -1)} className="rounded p-0.5 text-muted-foreground hover:bg-accent disabled:opacity-25" aria-label="Move up">
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button disabled={i === nodes.length - 1} onClick={() => move(nodes, i, 1)} className="rounded p-0.5 text-muted-foreground hover:bg-accent disabled:opacity-25" aria-label="Move down">
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${n.name}`}>
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuItem onSelect={() => quickAdd({ categoryId: n.id })}>
                    <Plus /> Add expense here
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setEdit({ mode: "create", parent: n })}>
                    <FolderPlus /> Add subsection
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setEdit({ mode: "edit", node: n })}>
                    <Pencil /> Rename / edit
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setMoving(n)}>
                    <FolderInput /> Move to…
                  </DropdownMenuItem>
                  <DropdownMenuItem className="sm:hidden" disabled={i === 0} onSelect={() => move(nodes, i, -1)}>
                    <ArrowUp /> Move up
                  </DropdownMenuItem>
                  <DropdownMenuItem className="sm:hidden" disabled={i === nodes.length - 1} onSelect={() => move(nodes, i, 1)}>
                    <ArrowDown /> Move down
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => fav(n)}>
                    <Star /> {n.is_favorite ? "Remove favourite" : "Mark favourite"}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem destructive onSelect={() => del(n)}>
                    <Trash2 /> Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
          {isOpen && n.children.length > 0 && renderNodes(n.children)}
        </React.Fragment>
      );
    });

  return (
    <>
      <PageHeader
        title="Sections and subsections"
        description="Organise expenses your way. Totals include every nested subsection — each expense is counted once."
        actions={
          <>
            {data.tree.length > 0 && (
              <Button variant="outline" onClick={() => setOpen(open.size >= allIds.length ? new Set() : new Set(allIds))}>
                {open.size >= allIds.length ? <ChevronsDownUp /> : <ChevronsUpDown />}
                {open.size >= allIds.length ? "Collapse all" : "Expand all"}
              </Button>
            )}
            <Button onClick={() => setEdit({ mode: "create", parent: null })}>
              <Plus /> New section
            </Button>
          </>
        }
      />
      {data.tree.length === 0 ? (
        <EmptyState
          icon={FolderTree}
          title="No sections yet"
          description="Create sections like Foundation, Ground Floor, Electrical — and nest subsections like Cement or Steel inside them."
          action={
            <>
              <Button onClick={() => setEdit({ mode: "create", parent: null })}>
                <Plus /> Create a section
              </Button>
              <Button variant="outline" onClick={async () => (await api("POST", "/api/categories/template"), await refreshAll(), toast.success("Suggested sections added"))}>
                <Sparkles /> Use suggested sections
              </Button>
            </>
          }
        />
      ) : (
        <Card className="overflow-hidden">
          {renderNodes(data.tree)}
          <div className="flex items-center justify-between border-t-2 bg-muted/50 px-3 py-3 text-sm font-semibold sm:px-4">
            <span>Grand total</span>
            <Money paise={grand} />
          </div>
        </Card>
      )}

      <EditDialog state={edit} onClose={() => setEdit(null)} onCreated={(pid) => pid && setOpen((s) => new Set(s).add(pid))} />
      <MoveDialog node={moving} onClose={() => setMoving(null)} />
      <DeleteDialog state={deleting} onClose={() => setDeleting(null)} />
    </>
  );
}

function EditDialog({ state, onClose, onCreated }: { state: EditState; onClose: () => void; onCreated: (parentId: number | null) => void }) {
  const [name, setName] = React.useState("");
  const [budget, setBudget] = React.useState("");
  const [costType, setCostType] = React.useState("");
  const [err, setErr] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    if (!state) return;
    setErr(null);
    if (state.mode === "edit") {
      setName(state.node.name);
      setBudget(state.node.budget_paise !== null ? paiseToInput(state.node.budget_paise) : "");
      setCostType(state.node.cost_type ?? "");
    } else {
      setName("");
      setBudget("");
      setCostType("");
    }
  }, [state]);
  if (!state) return null;
  const save = async (another = false) => {
    if (!name.trim()) return setErr("Name is required");
    const b = budget.trim() ? parseINR(budget) : null;
    if (b !== null && Number.isNaN(b)) return setErr("Invalid budget");
    setBusy(true);
    setErr(null);
    try {
      if (state.mode === "edit") {
        await api("PATCH", `/api/categories/${state.node.id}`, { name: name.trim(), budget_paise: b, cost_type: costType || null });
        toast.success("Section updated");
      } else {
        await api("POST", "/api/categories", { name: name.trim(), parent_id: state.parent?.id ?? null, budget_paise: b, cost_type: costType || null });
        onCreated(state.parent?.id ?? null);
        toast.success(`“${name.trim()}” created`);
      }
      await refreshAll();
      if (another) {
        setName("");
        setBudget("");
      } else onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const title = state.mode === "edit" ? `Edit “${state.node.name}”` : state.parent ? `New subsection in “${state.parent.name}”` : "New section";
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={title}>
        <form className="space-y-4" onSubmit={(e) => (e.preventDefault(), save())}>
          <Field label="Name" required>
            <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder={state.mode === "create" && state.parent ? "e.g. Cement" : "e.g. Foundation"} />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Budget" hint="Optional">
              <MoneyInput value={budget} onValueChange={setBudget} placeholder="No budget" />
            </Field>
            <Field label="Default cost type" hint="Used when adding expenses here">
              <NativeSelect value={costType} onChange={(e) => setCostType(e.target.value)}>
                <option value="">Inherit / automatic</option>
                {COST_TYPES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </NativeSelect>
            </Field>
          </div>
          {err && <p className="rounded-md bg-danger/10 px-3 py-2 text-sm text-danger">{err}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            {state.mode === "create" && <Button type="button" variant="outline" onClick={() => save(true)} disabled={busy}>Save & add another</Button>}
            <Button type="submit" loading={busy}>Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function MoveDialog({ node, onClose }: { node: CatNode | null; onClose: () => void }) {
  const { data } = useCategories();
  const [target, setTarget] = React.useState<string | null>("root");
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => setTarget(node?.parent_id ? String(node.parent_id) : "root"), [node]);
  if (!node || !data) return null;
  // exclude itself and its descendants
  const blocked = new Set<number>();
  const walk = (n: CatNode) => (blocked.add(n.id), n.children.forEach(walk));
  walk(node);
  const options = [{ value: "root", label: "— Top level (no parent) —" }, ...data.flat.filter((c) => !blocked.has(c.id)).map((c) => ({ value: String(c.id), label: c.path }))];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Move “${node.name}”`} description="Its subsections and expenses move with it.">
        <Field label="New parent">
          <Combobox options={options} value={target} onChange={setTarget} />
        </Field>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await api("PATCH", `/api/categories/${node.id}`, { parent_id: target === "root" ? null : Number(target) });
                await refreshAll();
                toast.success("Section moved");
                onClose();
              } catch (e) {
                toast.error((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            Move
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DeleteDialog({ state, onClose }: { state: { node: CatNode; count: number } | null; onClose: () => void }) {
  const { data } = useCategories();
  const [target, setTarget] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => setTarget(null), [state]);
  if (!state || !data) return null;
  const blocked = new Set<number>();
  const walk = (n: CatNode) => (blocked.add(n.id), n.children.forEach(walk));
  walk(state.node);
  const options = data.flat.filter((c) => !blocked.has(c.id)).map((c) => ({ value: String(c.id), label: c.path }));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Delete “${state.node.name}”`} description="Your financial records are never deleted with a section.">
        <p className="mb-3 text-sm">
          This section{state.node.children.length ? " and its subsections" : ""} contain <strong>{state.count} expense{state.count === 1 ? "" : "s"}</strong> ({formatINR(state.node.spent)}). Choose where to move them first:
        </p>
        <Field label="Move expenses to">
          <Combobox options={options} value={target} onChange={setTarget} placeholder="Choose a section" />
        </Field>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button
            variant="destructive"
            disabled={!target}
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const r = await api<{ moved: number }>("DELETE", `/api/categories/${state.node.id}?moveTo=${target}`);
                await refreshAll();
                toast.success(`Moved ${r.moved} expense${r.moved === 1 ? "" : "s"} and deleted the section`);
                onClose();
              } catch (e) {
                toast.error((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            Move expenses & delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
