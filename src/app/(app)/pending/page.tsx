"use client";
import * as React from "react";
import Link from "next/link";
import useSWR from "swr";
import { toast } from "sonner";
import { CalendarClock, CheckCircle2, CircleAlert, Download, HandCoins, Wallet } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Combobox } from "@/components/ui/combobox";
import { Spinner, EmptyState, ErrorState, Progress } from "@/components/ui/misc";
import { useConfirm } from "@/components/ui/confirm";
import { PageHeader, Money, StatCard, StatusBadge, SectionFilter, useUrlState } from "@/components/common";
import { PaymentDialog, type PaymentTarget } from "@/components/payments";
import { useSupplierOptions } from "@/lib/hooks";
import { api, downloadFile, refreshAll } from "@/lib/client";
import { formatINR } from "@/lib/money";
import { formatDate, todayISO } from "@/lib/dates";
import { cn, qsFrom } from "@/lib/utils";
import type { ExpenseRowClient, SupplierSummary, Totals } from "@/lib/types";

type Pending = { rows: ExpenseRowClient[]; totals: Totals; overdue: { count: number; amount: number }; dueSoon: { count: number; amount: number }; suppliers: SupplierSummary[]; today: string };

export default function PendingPage() {
  const [f, setF, ready] = useUrlState(["category", "supplier"]);
  const { data, error, mutate } = useSWR<Pending>(ready ? `/api/pending${qsFrom(f)}` : null);
  const supplierOptions = useSupplierOptions();
  const [pay, setPay] = React.useState<PaymentTarget | null>(null);
  const confirm = useConfirm();

  if (error) return <ErrorState error={error} onRetry={() => mutate()} />;

  const today = data?.today ?? todayISO();
  const rows = [...(data?.rows ?? [])].sort((a, b) => {
    const ao = a.due_date && a.due_date < today ? 0 : 1;
    const bo = b.due_date && b.due_date < today ? 0 : 1;
    if (ao !== bo) return ao - bo;
    return (a.due_date ?? a.date).localeCompare(b.due_date ?? b.date);
  });
  const bySupplier = new Map<string, ExpenseRowClient[]>();
  for (const r of rows) {
    const k = r.supplier_name ?? "— No supplier —";
    if (!bySupplier.has(k)) bySupplier.set(k, []);
    bySupplier.get(k)!.push(r);
  }
  const advances = (data?.suppliers ?? []).filter((s) => s.advance_unadjusted > 0);

  const payAll = async (list: ExpenseRowClient[], who: string) => {
    const total = list.reduce((a, r) => a + r.remaining, 0);
    if (!(await confirm({ title: `Settle all bills of ${who}?`, description: `Records cash payments of ${formatINR(total)} dated today for ${list.length} bill(s). For other methods, pay bills one by one.`, confirmText: "Record payments" }))) return;
    try {
      await api("POST", "/api/expenses/bulk", { action: "markPaid", ids: list.map((r) => r.id), date: todayISO(), method: "cash" });
      await refreshAll();
      toast.success(`Recorded ${formatINR(total)}`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <>
      <PageHeader
        title="Pending payments"
        description="Bills that are unpaid or partly paid. Overdue bills are listed first."
        actions={
          <>
            <SectionFilter value={f.category} onChange={(v) => setF({ category: v })} className="w-full sm:w-52" />
            <Combobox options={supplierOptions} value={f.supplier} onChange={(v) => setF({ supplier: v })} placeholder="All suppliers" clearable className="w-full sm:w-52" />
            <Button variant="outline" onClick={() => downloadFile(`/api/reports${qsFrom({ type: "pending", format: "pdf", category: f.category, supplier: f.supplier })}`).catch((e) => toast.error(e.message))}>
              <Download /> PDF
            </Button>
          </>
        }
      />
      {!data ? (
        <Spinner />
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Total pending" value={<Money paise={data.totals.remaining} />} tone={data.totals.remaining ? "danger" : "success"} icon={CircleAlert} sub={`${data.totals.count} bill${data.totals.count === 1 ? "" : "s"}`} />
            <StatCard label="Overdue" value={<Money paise={data.overdue.amount} />} tone={data.overdue.count ? "danger" : undefined} icon={CalendarClock} sub={`${data.overdue.count} past due date`} />
            <StatCard label="Due in next 7 days" value={<Money paise={data.dueSoon.amount} />} tone={data.dueSoon.count ? "warning" : undefined} icon={CalendarClock} sub={`${data.dueSoon.count} bill${data.dueSoon.count === 1 ? "" : "s"}`} />
            <StatCard label="Unadjusted advances" value={<Money paise={advances.reduce((a, s) => a + s.advance_unadjusted, 0)} />} icon={Wallet} sub="Can be set against these bills" />
          </div>

          {rows.length === 0 ? (
            <EmptyState icon={CheckCircle2} title="Nothing pending" description="Every bill in this view is fully paid. 🎉" />
          ) : (
            <div className="space-y-4">
              {[...bySupplier.entries()].map(([who, list]) => {
                const sid = list[0].supplier_id;
                const sum = list.reduce((a, r) => a + r.remaining, 0);
                const adv = advances.find((s) => s.id === sid);
                return (
                  <Card key={who} className="overflow-hidden">
                    <div className="flex flex-wrap items-center gap-2 border-b bg-muted/30 px-4 py-2.5">
                      <div className="min-w-0 flex-1">
                        {sid ? <Link href={`/suppliers/view?id=${sid}`} className="font-semibold hover:underline">{who}</Link> : <span className="font-semibold">{who}</span>}
                        {adv && <p className="text-xs text-info">{formatINR(adv.advance_unadjusted)} advance available to adjust</p>}
                      </div>
                      <Money paise={sum} className="font-semibold text-danger" />
                      {list.length > 1 && <Button size="sm" variant="outline" onClick={() => payAll(list, who)}>Settle all</Button>}
                    </div>
                    <ul className="divide-y">
                      {list.map((r) => {
                        const overdue = r.due_date && r.due_date < today;
                        return (
                          <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 sm:flex-nowrap">
                            <Link href={`/expenses/view?id=${r.id}`} className="min-w-0 flex-1">
                              <p className="truncate text-sm font-medium hover:text-primary">{r.title}</p>
                              <p className="truncate text-xs text-muted-foreground">
                                {formatDate(r.date)} · {r.category_path}
                                {r.due_date && <span className={cn(overdue ? "font-medium text-danger" : "")}> · due {formatDate(r.due_date)}</span>}
                              </p>
                            </Link>
                            <div className="w-36">
                              <Progress value={(r.paid / r.amount_paise) * 100} tone={r.paid ? "warning" : "danger"} />
                              <p className="mt-1 text-[11px] text-muted-foreground">{formatINR(r.paid, { compact: true })} of {formatINR(r.amount_paise, { compact: true })} paid</p>
                            </div>
                            <div className="w-28 text-right">
                              <Money paise={r.remaining} className="font-semibold text-danger" />
                              <div className="mt-0.5 flex justify-end gap-1">{overdue ? <Badge variant="danger">Overdue</Badge> : <StatusBadge status={r.status} />}</div>
                            </div>
                            <Button size="sm" onClick={() => setPay({ kind: "payment", expense: r })}><HandCoins /> Pay</Button>
                          </li>
                        );
                      })}
                    </ul>
                  </Card>
                );
              })}
            </div>
          )}
        </>
      )}
      <PaymentDialog target={pay} onClose={() => setPay(null)} />
    </>
  );
}
