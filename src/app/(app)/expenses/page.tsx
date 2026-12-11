"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import { toast } from "sonner";
import {
  ArrowDown, ArrowUp, ArrowUpDown, Check, Copy, Download, Eye, FileSpreadsheet, FileText, FolderInput, HandCoins, LayoutGrid, ListFilter, MoreHorizontal,
  Paperclip, Pencil, Plus, ReceiptText, Rows3, Search, Trash2, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Combobox } from "@/components/ui/combobox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown";
import { DateInput } from "@/components/ui/date-input";
import { Field } from "@/components/ui/label";
import { Spinner, EmptyState, ErrorState } from "@/components/ui/misc";
import { useConfirm } from "@/components/ui/confirm";
import { PageHeader, Money, StatusBadge, DateRangeFilter, SectionFilter, useUrlState } from "@/components/common";
import { PaymentDialog, type PaymentTarget } from "@/components/payments";
import { useQuickAdd } from "@/components/shell/app-shell";
import { useCategoryOptions, useMeta, useSupplierOptions } from "@/lib/hooks";
import { api, downloadFile, refreshAll } from "@/lib/client";
import { formatINR, formatQuantity, paiseToInput, parseINR, PAYMENT_STATUS_LABEL } from "@/lib/money";
import { formatDate, formatMonth, todayISO } from "@/lib/dates";
import { COST_TYPES, PAYMENT_METHODS } from "@/lib/constants";
import { cn, qsFrom } from "@/lib/utils";
import type { ExpenseRowClient, Totals } from "@/lib/types";

const FILTER_KEYS = ["q", "category", "from", "to", "status", "supplier", "costType", "tag", "receipts", "overdue", "sort", "dir", "group", "page"];
type List = { rows: ExpenseRowClient[]; totals: Totals; page: number; pageSize: number };
const PAGE_SIZE = 100;

function useDebounced<T>(v: T, ms = 300) {
  const [d, setD] = React.useState(v);
  React.useEffect(() => {
    const t = setTimeout(() => setD(v), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return d;
}

export default function ExpensesPage() {
  const router = useRouter();
  const confirm = useConfirm();
  const quickAdd = useQuickAdd();
  const [f, setF, ready] = useUrlState(FILTER_KEYS);
  const [search, setSearch] = React.useState("");
  React.useEffect(() => {
    if (ready) setSearch(f.q ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);
  const dq = useDebounced(search);
  React.useEffect(() => {
    if (ready && (dq || null) !== f.q) setF({ q: dq || null, page: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dq]);

  const [view, setView] = React.useState<"table" | "cards">("table");
  React.useEffect(() => {
    try {
      const saved = localStorage.getItem("gh_view") as "table" | "cards" | null;
      setView(saved ?? (window.innerWidth < 768 ? "cards" : "table"));
    } catch {}
  }, []);
  const changeView = (v: "table" | "cards") => {
    setView(v);
    try {
      localStorage.setItem("gh_view", v);
    } catch {}
  };

  const group = f.group ?? "none";
  const page = Math.max(1, parseInt(f.page ?? "1", 10) || 1);
  const query = { ...f, group: null, page: group === "none" ? page : null, pageSize: PAGE_SIZE, all: group !== "none" ? 1 : null, sort: f.sort ?? "date", dir: f.dir ?? "desc" };
  const key = ready ? `/api/expenses${qsFrom(query)}` : null;
  const { data, error, isLoading, mutate } = useSWR<List>(key);
  const [selected, setSelected] = React.useState<Set<number>>(new Set());
  React.useEffect(() => setSelected(new Set()), [key]);
  const [pay, setPay] = React.useState<PaymentTarget | null>(null);
  const [bulkMove, setBulkMove] = React.useState(false);
  const [bulkPaid, setBulkPaid] = React.useState(false);

  const rows = data?.rows ?? [];
  const filterCount = ["category", "from", "status", "supplier", "costType", "tag", "receipts", "overdue"].filter((k) => f[k]).length;

  const sortBy = (col: string) => {
    if ((f.sort ?? "date") === col) setF({ dir: (f.dir ?? "desc") === "desc" ? "asc" : "desc" });
    else setF({ sort: col, dir: col === "title" || col === "category" || col === "supplier" ? "asc" : "desc" });
  };

  const groups = React.useMemo(() => {
    if (group === "none") return [{ key: "all", label: "", rows }];
    const keyOf = (e: ExpenseRowClient) =>
      group === "section" ? e.section_name : group === "subsection" ? e.category_path : group === "month" ? e.date.slice(0, 7) : group === "supplier" ? e.supplier_name ?? "— No supplier —" : e.status;
    const m = new Map<string, ExpenseRowClient[]>();
    for (const r of rows) {
      const k = keyOf(r);
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(r);
    }
    return [...m.entries()].map(([k, rs]) => ({ key: k, label: group === "month" ? formatMonth(k, true) : group === "status" ? PAYMENT_STATUS_LABEL[k as "paid"] : k, rows: rs }));
  }, [rows, group]);

  const deleteRows = async (ids: number[]) => {
    if (!(await confirm({ title: `Delete ${ids.length} expense${ids.length > 1 ? "s" : ""}?`, description: "They move to the recycle bin with their payments and receipts. You can undo.", confirmText: "Delete", destructive: true }))) return;
    await api("POST", "/api/expenses/bulk", { action: "delete", ids });
    await refreshAll();
    setSelected(new Set());
    toast(`${ids.length} expense${ids.length > 1 ? "s" : ""} moved to recycle bin`, {
      action: { label: "Undo", onClick: async () => (await api("POST", "/api/expenses/bulk", { action: "restore", ids }), await refreshAll(), toast.success("Restored")) },
    });
  };
  const duplicate = async (e: ExpenseRowClient) => {
    const r = await api<{ id: number }>("POST", `/api/expenses/${e.id}/duplicate`, { date: todayISO() });
    await refreshAll();
    toast.success("Duplicated with today’s date", { action: { label: "Open", onClick: () => router.push(`/expenses/view?id=${r.id}`) } });
  };

  const exportAs = async (format: "csv" | "xlsx" | "pdf") => {
    try {
      await downloadFile(`/api/reports${qsFrom({ type: "complete", format, from: f.from, to: f.to, category: f.category, supplier: f.supplier, status: f.status })}`);
      if (f.q || f.costType || f.tag || f.receipts) toast.info("Exports include section, date, supplier and status filters. Search text and other filters aren’t applied to exports.");
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const allIds = rows.map((r) => r.id);
  const allChecked = allIds.length > 0 && allIds.every((id) => selected.has(id));
  const someChecked = allIds.some((id) => selected.has(id));
  const toggle = (id: number) => setSelected((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });

  return (
    <>
      <PageHeader
        title="All expenses"
        description={data ? `${data.totals.count} expense${data.totals.count === 1 ? "" : "s"} · ${formatINR(data.totals.amount)} total` : " "}
        actions={
          <>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline">
                  <Download /> Export
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuLabel>Current filters</DropdownMenuLabel>
                <DropdownMenuItem onSelect={() => exportAs("xlsx")}>
                  <FileSpreadsheet /> Excel (.xlsx)
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => exportAs("csv")}>
                  <FileText /> CSV
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => exportAs("pdf")}>
                  <FileText /> PDF
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button asChild>
              <Link href="/expenses/new">
                <Plus /> Add expense
              </Link>
            </Button>
          </>
        }
      />

      {/* Filters */}
      <div className="no-print mb-3 flex flex-col gap-2 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, supplier, section, amount, notes, tags, cheque no…" className="pl-9" />
          {search && (
            <button className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-accent" onClick={() => setSearch("")} aria-label="Clear search">
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <SectionFilter value={f.category} onChange={(v) => setF({ category: v, page: null })} className="sm:w-52" />
          <DateRangeFilter value={{ from: f.from, to: f.to }} onChange={(r) => setF({ from: r.from, to: r.to, page: null })} />
          <NativeSelect value={f.status ?? ""} onChange={(e) => setF({ status: e.target.value || null, page: null })} className="sm:w-40" aria-label="Payment status">
            <option value="">Any status</option>
            <option value="pending">Pending (unpaid + partial)</option>
            <option value="paid">Paid</option>
            <option value="partial">Partially paid</option>
            <option value="unpaid">Unpaid</option>
          </NativeSelect>
          <MoreFilters f={f} setF={setF} />
        </div>
      </div>

      <div className="no-print mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <NativeSelect value={group} onChange={(e) => setF({ group: e.target.value === "none" ? null : e.target.value, page: null })} className="h-8 w-auto text-xs" aria-label="Group by">
            <option value="none">No grouping</option>
            <option value="section">Group by section</option>
            <option value="subsection">Group by subsection</option>
            <option value="month">Group by month</option>
            <option value="supplier">Group by supplier</option>
            <option value="status">Group by status</option>
          </NativeSelect>
          {view === "cards" && (
            <NativeSelect value={`${f.sort ?? "date"}:${f.dir ?? "desc"}`} onChange={(e) => { const [s, d] = e.target.value.split(":"); setF({ sort: s, dir: d }); }} className="h-8 w-auto text-xs" aria-label="Sort">
              <option value="date:desc">Newest first</option>
              <option value="date:asc">Oldest first</option>
              <option value="amount:desc">Highest amount</option>
              <option value="amount:asc">Lowest amount</option>
              <option value="remaining:desc">Most pending</option>
              <option value="category:asc">By section</option>
              <option value="title:asc">By name</option>
            </NativeSelect>
          )}
          {(filterCount > 0 || f.q) && (
            <Button variant="ghost" size="sm" onClick={() => (setSearch(""), setF(Object.fromEntries(FILTER_KEYS.filter((k) => !["sort", "dir", "group"].includes(k)).map((k) => [k, null]))))}>
              <X /> Clear filters
            </Button>
          )}
        </div>
        <div className="flex rounded-md border bg-card p-0.5">
          <button onClick={() => changeView("table")} className={cn("flex items-center gap-1.5 rounded px-2.5 py-1 text-xs", view === "table" ? "bg-accent font-medium" : "text-muted-foreground")}>
            <Rows3 className="h-3.5 w-3.5" /> Table
          </button>
          <button onClick={() => changeView("cards")} className={cn("flex items-center gap-1.5 rounded px-2.5 py-1 text-xs", view === "cards" ? "bg-accent font-medium" : "text-muted-foreground")}>
            <LayoutGrid className="h-3.5 w-3.5" /> Cards
          </button>
        </div>
      </div>

      {/* Bulk bar */}
      {selected.size > 0 && (
        <div className="no-print sticky top-16 z-20 mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm backdrop-blur">
          <span className="font-medium">{selected.size} selected</span>
          <span className="text-muted-foreground">· {formatINR(rows.filter((r) => selected.has(r.id)).reduce((a, r) => a + r.amount_paise, 0))}</span>
          <div className="ml-auto flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => setBulkMove(true)}>
              <FolderInput /> Move to section
            </Button>
            <Button size="sm" variant="outline" onClick={() => setBulkPaid(true)}>
              <HandCoins /> Mark as paid
            </Button>
            <Button size="sm" variant="outline" className="text-danger" onClick={() => deleteRows([...selected])}>
              <Trash2 /> Delete
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
              Clear
            </Button>
          </div>
        </div>
      )}

      {error ? (
        <ErrorState error={error} onRetry={() => mutate()} />
      ) : isLoading && !data ? (
        <Spinner />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={ReceiptText}
          title={filterCount || f.q ? "No expenses match these filters" : "No expenses yet"}
          description={filterCount || f.q ? "Try clearing a filter or searching for something else." : "Record your first expense — it takes about 10 seconds."}
          action={<Button onClick={() => quickAdd()}>Add expense</Button>}
        />
      ) : view === "table" ? (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto scrollbar-thin">
            <table className="w-full min-w-[900px] text-sm">
              <thead className="sticky top-0 z-10 bg-muted/60 text-xs text-muted-foreground backdrop-blur">
                <tr className="border-b">
                  <th className="w-10 px-3 py-2.5">
                    <Checkbox checked={allChecked ? true : someChecked ? "indeterminate" : false} onCheckedChange={(v) => setSelected(v ? new Set(allIds) : new Set())} aria-label="Select all" />
                  </th>
                  <Th col="date" label="Date" f={f} onSort={sortBy} className="w-[100px]" />
                  <Th col="title" label="Expense" f={f} onSort={sortBy} className="min-w-[240px]" />
                  <Th col="category" label="Section" f={f} onSort={sortBy} />
                  <Th col="supplier" label="Supplier" f={f} onSort={sortBy} />
                  <Th col="amount" label="Amount" f={f} onSort={sortBy} right />
                  <th className="px-3 py-2.5 text-right font-medium">Paid</th>
                  <Th col="remaining" label="Pending" f={f} onSort={sortBy} right />
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody>
                {groups.map((g) => (
                  <React.Fragment key={g.key}>
                    {group !== "none" && (
                      <tr className="border-b bg-muted/40">
                        <td className="px-3 py-2">
                          <Checkbox
                            checked={g.rows.every((r) => selected.has(r.id))}
                            onCheckedChange={(v) => setSelected((s) => { const n = new Set(s); g.rows.forEach((r) => (v ? n.add(r.id) : n.delete(r.id))); return n; })}
                            aria-label={`Select group ${g.label}`}
                          />
                        </td>
                        <td colSpan={9} className="px-3 py-2 text-xs font-semibold">
                          {g.label} <span className="font-normal text-muted-foreground">· {g.rows.length}</span>
                        </td>
                      </tr>
                    )}
                    {g.rows.map((e) => (
                      <ExpenseTableRow key={e.id} e={e} selected={selected.has(e.id)} onToggle={() => toggle(e.id)} onPay={() => setPay({ kind: "payment", expense: e })} onDuplicate={() => duplicate(e)} onDelete={() => deleteRows([e.id])} />
                    ))}
                    {group !== "none" && (
                      <tr className="border-b bg-muted/20 text-xs font-semibold">
                        <td />
                        <td colSpan={4} className="px-3 py-2 text-muted-foreground">
                          Subtotal – {g.label}
                        </td>
                        <td className="px-3 py-2 text-right"><Money paise={g.rows.reduce((a, r) => a + r.amount_paise, 0)} /></td>
                        <td className="px-3 py-2 text-right"><Money paise={g.rows.reduce((a, r) => a + r.paid, 0)} /></td>
                        <td className="px-3 py-2 text-right"><Money paise={g.rows.reduce((a, r) => a + r.remaining, 0)} /></td>
                        <td colSpan={2} />
                      </tr>
                    )}
                  </React.Fragment>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 bg-muted/50 font-semibold">
                  <td />
                  <td colSpan={4} className="px-3 py-3">
                    Grand total <span className="font-normal text-muted-foreground">({data!.totals.count} expenses{group === "none" && data!.totals.count > rows.length ? `, all pages` : ""})</span>
                  </td>
                  <td className="px-3 py-3 text-right"><Money paise={data!.totals.amount} /></td>
                  <td className="px-3 py-3 text-right text-success"><Money paise={data!.totals.paid} /></td>
                  <td className="px-3 py-3 text-right text-danger"><Money paise={data!.totals.remaining} /></td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            </table>
          </div>
        </Card>
      ) : (
        <div className="space-y-4">
          {groups.map((g) => (
            <div key={g.key}>
              {group !== "none" && (
                <div className="mb-2 flex items-center justify-between px-1 text-sm">
                  <span className="font-semibold">{g.label}</span>
                  <Money paise={g.rows.reduce((a, r) => a + r.amount_paise, 0)} className="font-semibold" />
                </div>
              )}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {g.rows.map((e) => (
                  <ExpenseCard key={e.id} e={e} selected={selected.has(e.id)} onToggle={() => toggle(e.id)} onPay={() => setPay({ kind: "payment", expense: e })} onDuplicate={() => duplicate(e)} onDelete={() => deleteRows([e.id])} />
                ))}
              </div>
            </div>
          ))}
          <Card className="grid grid-cols-3 gap-2 p-3 text-sm">
            <div><p className="text-xs text-muted-foreground">Total ({data!.totals.count})</p><Money paise={data!.totals.amount} className="font-semibold" /></div>
            <div><p className="text-xs text-muted-foreground">Paid</p><Money paise={data!.totals.paid} className="font-semibold text-success" /></div>
            <div><p className="text-xs text-muted-foreground">Pending</p><Money paise={data!.totals.remaining} className="font-semibold text-danger" /></div>
          </Card>
        </div>
      )}

      {data && group === "none" && data.totals.count > PAGE_SIZE && (
        <div className="no-print mt-4 flex items-center justify-center gap-2 text-sm">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setF({ page: String(page - 1) })}>Previous</Button>
          <span className="text-muted-foreground">Page {page} of {Math.ceil(data.totals.count / PAGE_SIZE)}</span>
          <Button variant="outline" size="sm" disabled={page * PAGE_SIZE >= data.totals.count} onClick={() => setF({ page: String(page + 1) })}>Next</Button>
        </div>
      )}

      <PaymentDialog target={pay} onClose={() => setPay(null)} />
      <BulkMoveDialog open={bulkMove} ids={[...selected]} onClose={() => setBulkMove(false)} onDone={() => setSelected(new Set())} />
      <BulkPaidDialog open={bulkPaid} rows={rows.filter((r) => selected.has(r.id))} onClose={() => setBulkPaid(false)} onDone={() => setSelected(new Set())} />
    </>
  );
}

function Th({ col, label, f, onSort, right, className }: { col: string; label: string; f: Record<string, string | null>; onSort: (c: string) => void; right?: boolean; className?: string }) {
  const active = (f.sort ?? "date") === col;
  const Icon = !active ? ArrowUpDown : (f.dir ?? "desc") === "desc" ? ArrowDown : ArrowUp;
  return (
    <th className={cn("px-3 py-2.5 font-medium", right && "text-right", className)}>
      <button onClick={() => onSort(col)} className={cn("inline-flex items-center gap-1 hover:text-foreground", active && "text-foreground", right && "flex-row-reverse")}>
        {label}
        <Icon className={cn("h-3 w-3", !active && "opacity-40")} />
      </button>
    </th>
  );
}

/** Double-click to edit a single field in place. */
function InlineCell({ value, display, kind, onSave, className, disabled }: {
  value: string; display: React.ReactNode; kind: "text" | "money" | "date"; onSave: (v: string) => Promise<void>; className?: string; disabled?: string;
}) {
  const [editing, setEditing] = React.useState(false);
  const [v, setV] = React.useState(value);
  const [saving, setSaving] = React.useState(false);
  React.useEffect(() => setV(value), [value]);
  const commit = async (nv = v) => {
    if (nv === value) return setEditing(false);
    setSaving(true);
    try {
      await onSave(nv);
      setEditing(false);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  if (!editing)
    return (
      <div
        className={cn("-mx-1 cursor-text rounded px-1 py-0.5 hover:bg-accent/70", className)}
        onDoubleClick={() => (disabled ? toast.info(disabled) : setEditing(true))}
        title={disabled ?? "Double-click to edit"}
      >
        {display}
      </div>
    );
  if (kind === "date")
    return (
      <div className="w-[130px]" onKeyDown={(e) => e.key === "Escape" && setEditing(false)}>
        <DateInput value={v} onChange={(nv) => nv && commit(nv)} />
      </div>
    );
  return (
    <input
      autoFocus
      value={v}
      disabled={saving}
      inputMode={kind === "money" ? "decimal" : undefined}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => commit()}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
        if (e.key === "Escape") (setV(value), setEditing(false));
      }}
      className={cn("h-7 w-full rounded border border-ring bg-card px-1.5 text-sm outline-none ring-2 ring-ring/30", kind === "money" && "text-right tabular")}
    />
  );
}

function RowMenu({ e, onPay, onDuplicate, onDelete }: { e: ExpenseRowClient; onPay: () => void; onDuplicate: () => void; onDelete: () => void }) {
  const router = useRouter();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="Actions">
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem onSelect={() => router.push(`/expenses/view?id=${e.id}`)}>
          <Eye /> View details
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => router.push(`/expenses/view?id=${e.id}`)}>
          <Pencil /> Edit
        </DropdownMenuItem>
        {e.remaining > 0 && (
          <DropdownMenuItem onSelect={onPay}>
            <HandCoins /> Record payment
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={onDuplicate}>
          <Copy /> Duplicate
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem destructive onSelect={onDelete}>
          <Trash2 /> Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const patch = async (id: number, body: Record<string, unknown>) => {
  await api("PATCH", `/api/expenses/${id}`, body);
  await refreshAll();
};

function ExpenseTableRow({ e, selected, onToggle, onPay, onDuplicate, onDelete }: { e: ExpenseRowClient; selected: boolean; onToggle: () => void; onPay: () => void; onDuplicate: () => void; onDelete: () => void }) {
  const overdue = e.due_date && e.remaining > 0 && e.due_date < todayISO();
  return (
    <tr className={cn("group border-b last:border-0 hover:bg-accent/30", selected && "bg-primary/5")}>
      <td className="px-3 py-2">
        <Checkbox checked={selected} onCheckedChange={onToggle} aria-label={`Select ${e.title}`} />
      </td>
      <td className="whitespace-nowrap px-3 py-2 tabular">
        <InlineCell kind="date" value={e.date} display={formatDate(e.date)} onSave={(v) => patch(e.id, { date: v })} />
      </td>
      <td className="max-w-[320px] px-3 py-2">
        <InlineCell kind="text" value={e.title} display={<span className="font-medium">{e.title}</span>} onSave={(v) => patch(e.id, { title: v })} />
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Link href={`/expenses/view?id=${e.id}`} className="hover:text-primary hover:underline">Open</Link>
          {e.quantity_milli !== null && (
            <span className="tabular">
              {formatQuantity(e.quantity_milli)} {e.unit ?? ""}
              {e.unit_price_paise !== null ? ` × ${formatINR(e.unit_price_paise, { compact: true })}` : ""}
            </span>
          )}
          {e.attachment_count > 0 && (
            <span className="flex items-center gap-0.5" title={`${e.attachment_count} receipt(s)`}>
              <Paperclip className="h-3 w-3" />
              {e.attachment_count}
            </span>
          )}
          {e.tags.slice(0, 2).map((t) => (
            <span key={t}>#{t}</span>
          ))}
          {overdue && <Badge variant="danger">Overdue</Badge>}
        </div>
      </td>
      <td className="max-w-[220px] truncate px-3 py-2 text-muted-foreground" title={e.category_path}>
        {e.category_path}
      </td>
      <td className="max-w-[160px] truncate px-3 py-2 text-muted-foreground">{e.supplier_name ?? "—"}</td>
      <td className="px-3 py-2 text-right font-medium">
        <InlineCell
          kind="money"
          className="text-right"
          value={paiseToInput(e.amount_paise)}
          display={<Money paise={e.amount_paise} />}
          disabled={e.quantity_milli !== null && e.unit_price_paise !== null ? "Amount comes from quantity × rate — open the expense to edit" : undefined}
          onSave={async (v) => {
            const p = parseINR(v);
            if (p === null || Number.isNaN(p)) throw new Error("Invalid amount");
            await patch(e.id, { amount_paise: p });
          }}
        />
      </td>
      <td className="px-3 py-2 text-right text-success"><Money paise={e.paid} /></td>
      <td className="px-3 py-2 text-right">{e.remaining > 0 ? <Money paise={e.remaining} className="text-danger" /> : <span className="text-muted-foreground">—</span>}</td>
      <td className="px-3 py-2"><StatusBadge status={e.status} /></td>
      <td className="px-2 py-2"><RowMenu e={e} onPay={onPay} onDuplicate={onDuplicate} onDelete={onDelete} /></td>
    </tr>
  );
}

function ExpenseCard({ e, selected, onToggle, onPay, onDuplicate, onDelete }: { e: ExpenseRowClient; selected: boolean; onToggle: () => void; onPay: () => void; onDuplicate: () => void; onDelete: () => void }) {
  return (
    <Card className={cn("flex min-w-0 gap-3 p-3", selected && "border-primary/50 bg-primary/5")}>
      <Checkbox checked={selected} onCheckedChange={onToggle} className="mt-1" aria-label={`Select ${e.title}`} />
      <Link href={`/expenses/view?id=${e.id}`} className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <p className="truncate font-medium">{e.title}</p>
          <Money paise={e.amount_paise} className="shrink-0 font-semibold" />
        </div>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">{e.category_path}</p>
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <span>{formatDate(e.date)}</span>
          {e.supplier_name && <span>· {e.supplier_name}</span>}
          {e.attachment_count > 0 && <Paperclip className="h-3 w-3" />}
          <span className="ml-auto"><StatusBadge status={e.status} /></span>
        </div>
        {e.remaining > 0 && e.paid > 0 && <p className="mt-1 text-xs text-danger">{formatINR(e.remaining)} pending</p>}
      </Link>
      <RowMenu e={e} onPay={onPay} onDuplicate={onDuplicate} onDelete={onDelete} />
    </Card>
  );
}

function MoreFilters({ f, setF }: { f: Record<string, string | null>; setF: (p: Record<string, string | null>) => void }) {
  const supplierOptions = useSupplierOptions();
  const { data: meta } = useMeta();
  const n = ["supplier", "costType", "tag", "receipts", "overdue"].filter((k) => f[k]).length;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline">
          <ListFilter /> More{n ? <Badge className="ml-0.5">{n}</Badge> : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72 space-y-3" align="end">
        <Field label="Supplier / contractor">
          <Combobox options={supplierOptions} value={f.supplier} onChange={(v) => setF({ supplier: v, page: null })} placeholder="Any" clearable />
        </Field>
        <Field label="Cost type">
          <NativeSelect value={f.costType ?? ""} onChange={(e) => setF({ costType: e.target.value || null, page: null })}>
            <option value="">Any</option>
            {COST_TYPES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </NativeSelect>
        </Field>
        <Field label="Tag">
          <NativeSelect value={f.tag ?? ""} onChange={(e) => setF({ tag: e.target.value || null, page: null })}>
            <option value="">Any</option>
            {(meta?.tags ?? []).map((t) => <option key={t.name} value={t.name}>{t.name} ({t.n})</option>)}
          </NativeSelect>
        </Field>
        <Field label="Receipts">
          <NativeSelect value={f.receipts ?? ""} onChange={(e) => setF({ receipts: e.target.value || null, page: null })}>
            <option value="">Any</option>
            <option value="with">With receipt</option>
            <option value="without">Without receipt</option>
          </NativeSelect>
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={f.overdue === "1"} onCheckedChange={(v) => setF({ overdue: v ? "1" : null, page: null })} /> Only overdue payments
        </label>
      </PopoverContent>
    </Popover>
  );
}

function BulkMoveDialog({ open, ids, onClose, onDone }: { open: boolean; ids: number[]; onClose: () => void; onDone: () => void }) {
  const options = useCategoryOptions();
  const [cat, setCat] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  if (!open) return null;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Move ${ids.length} expense${ids.length > 1 ? "s" : ""}`} description="Totals of both sections update automatically.">
        <Field label="Move to">
          <Combobox options={options} value={cat} onChange={setCat} placeholder="Choose section" />
        </Field>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button
            disabled={!cat}
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await api("POST", "/api/expenses/bulk", { action: "move", ids, category_id: Number(cat) });
                await refreshAll();
                toast.success(`Moved ${ids.length} expense${ids.length > 1 ? "s" : ""}`);
                onDone();
                onClose();
              } catch (e) {
                toast.error((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <Check /> Move
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function BulkPaidDialog({ open, rows, onClose, onDone }: { open: boolean; rows: ExpenseRowClient[]; onClose: () => void; onDone: () => void }) {
  const [date, setDate] = React.useState<string | null>(todayISO());
  const [method, setMethod] = React.useState("cash");
  const [busy, setBusy] = React.useState(false);
  if (!open) return null;
  const pending = rows.filter((r) => r.remaining > 0);
  const total = pending.reduce((a, r) => a + r.remaining, 0);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Mark as fully paid" description={`Records a payment for the pending balance of ${pending.length} expense${pending.length === 1 ? "" : "s"}: ${formatINR(total)}`}>
        {pending.length === 0 ? (
          <p className="text-sm text-muted-foreground">All selected expenses are already paid.</p>
        ) : (
          <div className="grid grid-cols-2 gap-4">
            <Field label="Payment date"><DateInput value={date} onChange={setDate} /></Field>
            <Field label="Method">
              <NativeSelect value={method} onChange={(e) => setMethod(e.target.value)}>
                {PAYMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </NativeSelect>
            </Field>
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button
            disabled={!pending.length || !date}
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const r = await api<{ count: number; total: number }>("POST", "/api/expenses/bulk", { action: "markPaid", ids: pending.map((p) => p.id), date, method });
                await refreshAll();
                toast.success(`Recorded ${formatINR(r.total)} across ${r.count} expense${r.count === 1 ? "" : "s"}`);
                onDone();
                onClose();
              } catch (e) {
                toast.error((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            Record payments
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

