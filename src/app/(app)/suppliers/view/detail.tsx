"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import useSWR from "swr";
import { toast } from "sonner";
import { ArrowLeftRight, HandCoins, MapPin, MoreHorizontal, Pencil, Phone, Plus, Trash2, Wallet } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown";
import { Spinner, ErrorState, EmptyState } from "@/components/ui/misc";
import { useConfirm } from "@/components/ui/confirm";
import { Money, StatCard, StatusBadge } from "@/components/common";
import { SupplierDialog } from "@/components/supplier-dialog";
import { PaymentDialog, type PaymentTarget } from "@/components/payments";
import { useCrumbs, useQuickAdd } from "@/components/shell/app-shell";
import { api, refreshAll } from "@/lib/client";
import { formatINR } from "@/lib/money";
import { formatDate, todayISO } from "@/lib/dates";
import { methodLabel, supplierKindLabel } from "@/lib/constants";
import { cn } from "@/lib/utils";
import type { ExpenseRowClient, PaymentRow, SupplierSummary } from "@/lib/types";

type Detail = {
  supplier: SupplierSummary & { deleted_at: string | null };
  expenses: ExpenseRowClient[];
  payments: (PaymentRow & { expense_id: number | null; expense_title: string | null })[];
  advances: { id: number; date: string; amount_paise: number; method: string; reference: string | null; remarks: string | null; adjusted: number; available: number }[];
  adjustments: { id: number; date: string; amount_paise: number; advance_id: number; expense_id: number; expense_title: string }[];
  ledger: { date: string; type: string; ref_id: number; description: string; debit: number; credit: number; balance: number }[];
};

export default function SupplierDetailPage() {
  const id = useSearchParams().get("id") ?? "";
  const router = useRouter();
  const confirm = useConfirm();
  const quickAdd = useQuickAdd();
  const { data, error, mutate } = useSWR<Detail>(`/api/suppliers/${id}`);
  const [editing, setEditing] = React.useState(false);
  const [pay, setPay] = React.useState<PaymentTarget | null>(null);
  useCrumbs(data ? [{ label: data.supplier.name }] : null);
  if (error) return <ErrorState error={error} onRetry={() => mutate()} />;
  if (!data) return <Spinner />;
  const s = data.supplier;

  const del = async () => {
    if (!(await confirm({ title: `Delete ${s.name}?`, description: "Their expenses and payments stay in your records. You can restore them from the recycle bin.", confirmText: "Delete", destructive: true }))) return;
    await api("DELETE", `/api/suppliers/${s.id}`);
    await refreshAll();
    toast("Moved to recycle bin", { action: { label: "Undo", onClick: async () => (await api("POST", "/api/trash", { action: "restore", entity: "supplier", id: s.id }), refreshAll()) } });
    router.push(s.kind === "labour" ? "/labour" : "/suppliers");
  };
  const delPayment = async (p: PaymentRow) => {
    if (!(await confirm({ title: `Delete this ${p.kind}?`, description: `${formatINR(p.amount_paise)} on ${formatDate(p.date)}`, confirmText: "Delete", destructive: true }))) return;
    try {
      await api("DELETE", `/api/payments/${p.id}`);
      await refreshAll();
      toast("Deleted", { action: { label: "Undo", onClick: async () => (await api("POST", "/api/trash", { action: "restore", entity: "payment", id: p.id }), refreshAll()) } });
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const autoAdjust = async (e: ExpenseRowClient) => {
    try {
      const r = await api<{ applied: number }>("POST", `/api/expenses/${e.id}/adjust-advances`, { date: e.date > todayISO() ? e.date : todayISO() });
      await refreshAll();
      toast.success(r.applied ? `${formatINR(r.applied)} of advance adjusted against “${e.title}”` : "No unadjusted advance available");
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-start sm:justify-between sm:p-5">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-semibold">{s.name}</h1>
              <Badge variant={s.kind === "contractor" ? "info" : "secondary"}>{supplierKindLabel(s.kind)}</Badge>
              {s.deleted_at && <Badge variant="danger">In recycle bin</Badge>}
            </div>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
              {s.service && <span>{s.service}</span>}
              {s.phone && <a href={`tel:${s.phone.replace(/\s/g, "")}`} className="flex items-center gap-1 hover:text-foreground"><Phone className="h-3.5 w-3.5" />{s.phone}</a>}
              {s.address && <span className="flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{s.address}</span>}
              {s.daily_wage_paise != null && <span>Daily wage {formatINR(s.daily_wage_paise, { compact: true })}</span>}
            </div>
            {s.notes && <p className="mt-2 whitespace-pre-wrap text-sm">{s.notes}</p>}
          </div>
          {!s.deleted_at && (
            <div className="flex shrink-0 flex-wrap gap-2">
              <Button variant="outline" onClick={() => quickAdd()}>
                <Plus /> Add bill
              </Button>
              <Button onClick={() => setPay({ kind: "advance", supplierId: s.id })}>
                <Wallet /> Record advance
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon" aria-label="More"><MoreHorizontal /></Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuItem onSelect={() => setEditing(true)}><Pencil /> Edit details</DropdownMenuItem>
                  <DropdownMenuItem destructive onSelect={del}><Trash2 /> Delete</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label="Total billed" value={<Money paise={s.billed} />} sub={`${s.bill_count} bill${s.bill_count === 1 ? "" : "s"}`} />
        <StatCard label="Cash paid" value={<Money paise={s.cash_paid} />} tone="success" sub="Payments + advances" />
        <StatCard label="Outstanding on bills" value={<Money paise={s.outstanding} />} tone={s.outstanding ? "danger" : undefined} />
        <StatCard label="Advance balance" value={<Money paise={s.advance_unadjusted} />} tone={s.advance_unadjusted ? "info" : undefined} sub={`${formatINR(s.advances, { compact: true })} given in total`} />
        <StatCard label={s.net_due >= 0 ? "Net amount due" : "Advance in hand"} value={<Money paise={Math.abs(s.net_due)} />} tone={s.net_due > 0 ? "danger" : s.net_due < 0 ? "info" : "success"} className="col-span-2 lg:col-span-1" />
      </div>

      <Tabs defaultValue="bills">
        <TabsList>
          <TabsTrigger value="bills">Bills ({data.expenses.length})</TabsTrigger>
          <TabsTrigger value="payments">Payments ({data.payments.length})</TabsTrigger>
          <TabsTrigger value="advances">Advances ({data.advances.length})</TabsTrigger>
          <TabsTrigger value="ledger">Ledger</TabsTrigger>
        </TabsList>

        <TabsContent value="bills">
          <Card className="overflow-hidden">
            {data.expenses.length === 0 ? (
              <EmptyState className="m-4" title="No bills yet" />
            ) : (
              <ul className="divide-y">
                {data.expenses.map((e) => (
                  <li key={e.id} className="flex items-center gap-3 px-4 py-2.5">
                    <Link href={`/expenses/view?id=${e.id}`} className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium hover:text-primary">{e.title}</p>
                      <p className="truncate text-xs text-muted-foreground">{formatDate(e.date)} · {e.category_path}</p>
                    </Link>
                    <div className="text-right">
                      <Money paise={e.amount_paise} className="text-sm font-semibold" />
                      {e.remaining > 0 && <p className="text-xs text-danger">{formatINR(e.remaining)} pending</p>}
                    </div>
                    <StatusBadge status={e.status} />
                    {e.remaining > 0 && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button size="icon-sm" variant="ghost" aria-label="Pay"><MoreHorizontal /></Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent>
                          <DropdownMenuItem onSelect={() => setPay({ kind: "payment", expense: e })}><HandCoins /> Record payment</DropdownMenuItem>
                          {s.advance_unadjusted > 0 && <DropdownMenuItem onSelect={() => autoAdjust(e)}><ArrowLeftRight /> Adjust from advance</DropdownMenuItem>}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </TabsContent>

        <TabsContent value="payments">
          <Card className="overflow-hidden">
            {data.payments.length === 0 ? (
              <EmptyState className="m-4" title="No payments yet" />
            ) : (
              <ul className="divide-y">
                {data.payments.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 px-4 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">
                        <Money paise={p.amount_paise} /> <span className="font-normal text-muted-foreground">· {methodLabel(p.method)}</span>
                        {p.kind === "advance" && <Badge variant="info" className="ml-2">Advance</Badge>}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {formatDate(p.date)}
                        {p.expense_title ? <> · for <Link className="hover:underline" href={`/expenses/view?id=${p.expense_id}`}>{p.expense_title}</Link></> : ""}
                        {p.reference ? ` · Ref ${p.reference}` : ""}
                        {p.remarks ? ` · ${p.remarks}` : ""}
                      </p>
                    </div>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button size="icon-sm" variant="ghost" aria-label="Payment actions"><MoreHorizontal /></Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent>
                        <DropdownMenuItem onSelect={() => setPay({ kind: "edit", payment: p })}><Pencil /> Edit</DropdownMenuItem>
                        <DropdownMenuItem destructive onSelect={() => delPayment(p)}><Trash2 /> Delete</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </TabsContent>

        <TabsContent value="advances">
          <Card className="overflow-hidden p-4">
            <p className="mb-3 text-sm text-muted-foreground">Advances are money given before a bill. Adjust them against bills from a bill’s page or the Bills tab — the money is counted once, when it was paid.</p>
            {data.advances.length === 0 ? (
              <EmptyState title="No advances" action={!s.deleted_at && <Button onClick={() => setPay({ kind: "advance", supplierId: s.id })}><Wallet /> Record advance</Button>} />
            ) : (
              <div className="space-y-3">
                {data.advances.map((a) => (
                  <div key={a.id} className="rounded-md border p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-medium"><Money paise={a.amount_paise} /> · {formatDate(a.date)} · {methodLabel(a.method)}</p>
                        {a.remarks && <p className="text-xs text-muted-foreground">{a.remarks}</p>}
                      </div>
                      <Badge variant={a.available ? "info" : "success"}>{a.available ? `${formatINR(a.available)} unadjusted` : "Fully adjusted"}</Badge>
                    </div>
                    {data.adjustments.filter((x) => x.advance_id === a.id).map((x) => (
                      <p key={x.id} className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                        <ArrowLeftRight className="h-3 w-3" /> {formatINR(x.amount_paise)} adjusted on {formatDate(x.date)} against{" "}
                        <Link href={`/expenses/view?id=${x.expense_id}`} className="hover:underline">{x.expense_title}</Link>
                      </p>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </TabsContent>

        <TabsContent value="ledger">
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead className="bg-muted/50 text-xs text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2 text-left font-medium">Date</th>
                    <th className="px-3 py-2 text-left font-medium">Entry</th>
                    <th className="px-3 py-2 text-right font-medium">Bill (owed)</th>
                    <th className="px-3 py-2 text-right font-medium">Paid</th>
                    <th className="px-4 py-2 text-right font-medium">Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {data.ledger.map((l, i) => (
                    <tr key={i} className="border-t">
                      <td className="whitespace-nowrap px-4 py-2 tabular">{formatDate(l.date)}</td>
                      <td className="px-3 py-2">{l.type === "bill" ? <Link className="hover:underline" href={`/expenses/view?id=${l.ref_id}`}>{l.description}</Link> : l.description}</td>
                      <td className="px-3 py-2 text-right">{l.debit ? <Money paise={l.debit} /> : ""}</td>
                      <td className="px-3 py-2 text-right text-success">{l.credit ? <Money paise={l.credit} /> : ""}</td>
                      <td className={cn("px-4 py-2 text-right font-medium", l.balance > 0 ? "text-danger" : l.balance < 0 ? "text-info" : "")}>
                        <Money paise={Math.abs(l.balance)} /> {l.balance < 0 ? "adv" : l.balance > 0 ? "due" : ""}
                      </td>
                    </tr>
                  ))}
                  {data.ledger.length === 0 && <tr><td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">No transactions yet</td></tr>}
                </tbody>
              </table>
            </div>
          </Card>
        </TabsContent>
      </Tabs>

      <SupplierDialog open={editing} supplier={s} onClose={() => setEditing(false)} />
      <PaymentDialog target={pay} onClose={() => setPay(null)} />
    </div>
  );
}
