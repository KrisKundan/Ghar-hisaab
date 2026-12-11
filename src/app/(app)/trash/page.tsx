"use client";
import * as React from "react";
import Link from "next/link";
import useSWR from "swr";
import { toast } from "sonner";
import { RotateCcw, Trash2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Spinner, EmptyState } from "@/components/ui/misc";
import { useConfirm } from "@/components/ui/confirm";
import { PageHeader, Money } from "@/components/common";
import { api, refreshAll } from "@/lib/client";
import { formatDate, formatDateTime } from "@/lib/dates";
import { formatBytes } from "@/lib/utils";
import { supplierKindLabel } from "@/lib/constants";

type Trash = {
  expenses: { id: number; title: string; date: string; amount_paise: number; deleted_at: string; category: string }[];
  categories: { id: number; name: string; deleted_at: string; children: number }[];
  suppliers: { id: number; name: string; kind: string; deleted_at: string }[];
  payments: { id: number; kind: string; date: string; amount_paise: number; method_label: string; deleted_at: string; expense_title: string | null; supplier_name: string | null }[];
  attachments: { id: number; original_name: string; size_bytes: number; deleted_at: string; expense_title: string | null }[];
  projects: { id: number; name: string; deleted_at: string }[];
};
type Entity = "expense" | "category" | "supplier" | "payment" | "attachment" | "project";

export default function TrashPage() {
  const { data } = useSWR<Trash>("/api/trash");
  const confirm = useConfirm();
  const restore = async (entity: Entity, id: number) => {
    try {
      const r = await api<{ warnings?: string[] }>("POST", "/api/trash", { action: "restore", entity, id });
      await refreshAll();
      toast.success("Restored");
      r.warnings?.forEach((w) => toast.warning(w));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const purge = async (entity: Entity, id: number, label: string) => {
    if (!(await confirm({ title: "Delete permanently?", description: `“${label}” will be erased for good. This can’t be undone.`, confirmText: "Delete forever", destructive: true }))) return;
    try {
      await api("POST", "/api/trash", { action: "purge", entity, id });
      await refreshAll();
      toast.success("Permanently deleted");
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const empty = async () => {
    if (!(await confirm({ title: "Empty the recycle bin?", description: "Everything here will be permanently erased (projects are kept). This can’t be undone.", confirmText: "Empty recycle bin", destructive: true }))) return;
    const r = await api<{ done: number; skipped: string[] }>("DELETE", "/api/trash");
    await refreshAll();
    toast.success(`${r.done} item(s) permanently deleted`);
    r.skipped.slice(0, 3).forEach((s) => toast.warning(s));
  };
  if (!data) return <Spinner />;
  const total = data.expenses.length + data.categories.length + data.suppliers.length + data.payments.length + data.attachments.length + data.projects.length;

  const Section = ({ title, children, count }: { title: string; children: React.ReactNode; count: number }) =>
    count ? (
      <Card className="overflow-hidden">
        <div className="border-b bg-muted/40 px-4 py-2 text-sm font-semibold">{title} <span className="font-normal text-muted-foreground">({count})</span></div>
        <ul className="divide-y">{children}</ul>
      </Card>
    ) : null;
  const Item = ({ entity, id, label, sub, right }: { entity: Entity; id: number; label: React.ReactNode; sub: React.ReactNode; right?: React.ReactNode }) => (
    <li className="flex flex-wrap items-center gap-3 px-4 py-2.5 sm:flex-nowrap">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{label}</p>
        <p className="truncate text-xs text-muted-foreground">{sub}</p>
      </div>
      {right}
      <div className="flex gap-1.5">
        <Button size="sm" variant="outline" onClick={() => restore(entity, id)}><RotateCcw /> Restore</Button>
        <Button size="sm" variant="ghost" className="text-danger" onClick={() => purge(entity, id, typeof label === "string" ? label : "this item")} aria-label="Delete permanently"><Trash2 /></Button>
      </div>
    </li>
  );

  return (
    <>
      <PageHeader
        title="Recycle bin"
        description="Deleted items stay here until you restore or permanently delete them. Nothing in the bin counts in totals."
        actions={total > 0 && <Button variant="outline" className="text-danger" onClick={empty}><Trash2 /> Empty recycle bin</Button>}
      />
      {total === 0 ? (
        <EmptyState icon={Trash2} title="The recycle bin is empty" description="When you delete expenses, sections, payments, suppliers or receipts, they come here first." />
      ) : (
        <div className="space-y-4">
          <Section title="Expenses" count={data.expenses.length}>
            {data.expenses.map((e) => (
              <Item key={e.id} entity="expense" id={e.id} label={e.title} sub={<>{formatDate(e.date)} · {e.category} · deleted {formatDateTime(e.deleted_at)} · <Link className="hover:underline" href={`/expenses/view?id=${e.id}`}>view</Link></>} right={<Money paise={e.amount_paise} className="text-sm font-semibold" />} />
            ))}
          </Section>
          <Section title="Sections" count={data.categories.length}>
            {data.categories.map((c) => (
              <Item key={c.id} entity="category" id={c.id} label={c.name} sub={`${c.children ? `with ${c.children} subsection(s) · ` : ""}deleted ${formatDateTime(c.deleted_at)}`} />
            ))}
          </Section>
          <Section title="Payments & advances" count={data.payments.length}>
            {data.payments.map((p) => (
              <Item key={p.id} entity="payment" id={p.id} label={`${p.kind === "advance" ? "Advance" : "Payment"} · ${p.method_label}`} sub={`${formatDate(p.date)} · ${p.expense_title ?? p.supplier_name ?? ""} · deleted ${formatDateTime(p.deleted_at)}`} right={<Money paise={p.amount_paise} className="text-sm font-semibold" />} />
            ))}
          </Section>
          <Section title="Suppliers, contractors & labourers" count={data.suppliers.length}>
            {data.suppliers.map((s) => (
              <Item key={s.id} entity="supplier" id={s.id} label={s.name} sub={<><Badge variant="secondary">{supplierKindLabel(s.kind)}</Badge> deleted {formatDateTime(s.deleted_at)}</>} />
            ))}
          </Section>
          <Section title="Receipts & files" count={data.attachments.length}>
            {data.attachments.map((a) => (
              <Item key={a.id} entity="attachment" id={a.id} label={a.original_name} sub={`${a.expense_title ?? ""} · ${formatBytes(a.size_bytes)} · deleted ${formatDateTime(a.deleted_at)}`} />
            ))}
          </Section>
          <Section title="Projects" count={data.projects.length}>
            {data.projects.map((p) => (
              <Item key={p.id} entity="project" id={p.id} label={p.name} sub={`deleted ${formatDateTime(p.deleted_at)} · permanent delete erases all its records and files`} />
            ))}
          </Section>
        </div>
      )}
    </>
  );
}
