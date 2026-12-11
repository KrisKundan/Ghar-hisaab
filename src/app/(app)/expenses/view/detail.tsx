"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import useSWR from "swr";
import { toast } from "sonner";
import { ArrowLeftRight, Copy, HandCoins, MoreHorizontal, Pencil, RotateCcw, Trash2, Wallet } from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown";
import { Spinner, ErrorState, Progress } from "@/components/ui/misc";
import { useConfirm } from "@/components/ui/confirm";
import { Money, StatusBadge } from "@/components/common";
import { ExpenseForm } from "@/components/expenses/expense-form";
import { PaymentDialog, AdjustAdvanceDialog, type PaymentTarget, type AdvanceOption } from "@/components/payments";
import { AttachmentManager, type Attachment } from "@/components/attachments";
import { useCrumbs } from "@/components/shell/app-shell";
import { api, refreshAll } from "@/lib/client";
import { formatINR, formatQuantity } from "@/lib/money";
import { formatDate, formatDateTime, todayISO } from "@/lib/dates";
import { costTypeLabel, methodLabel } from "@/lib/constants";
import type { ExpenseRowClient, PaymentRow } from "@/lib/types";

type Detail = {
  expense: ExpenseRowClient;
  payments: PaymentRow[];
  adjustments: { id: number; date: string; amount_paise: number; advance_id: number; advance_date: string; advance_method: string; advance_amount: number }[];
  attachments: Attachment[];
  history: { id: number; action: string; summary: string; created_at: string; username: string | null }[];
  availableAdvances: AdvanceOption[];
};

export default function ExpenseDetailPage() {
  const id = useSearchParams().get("id") ?? "";
  const router = useRouter();
  const confirm = useConfirm();
  const { data, error, mutate } = useSWR<Detail>(`/api/expenses/${id}`);
  const [editing, setEditing] = React.useState(false);
  const [pay, setPay] = React.useState<PaymentTarget | null>(null);
  const [adjusting, setAdjusting] = React.useState(false);
  useCrumbs(data ? [{ label: data.expense.title }] : null);

  if (error) return <ErrorState error={error} onRetry={() => mutate()} />;
  if (!data) return <Spinner />;
  const e = data.expense;
  const deleted = !!e.deleted_at;

  const del = async () => {
    if (!(await confirm({ title: "Delete this expense?", description: "It moves to the recycle bin with its payments and receipts. You can restore it.", confirmText: "Delete", destructive: true }))) return;
    await api("DELETE", `/api/expenses/${e.id}`);
    await refreshAll();
    toast("Expense moved to recycle bin", {
      action: { label: "Undo", onClick: async () => (await api("POST", "/api/trash", { action: "restore", entity: "expense", id: e.id }), await refreshAll(), router.push(`/expenses/view?id=${e.id}`)) },
    });
    router.push("/expenses");
  };
  const duplicate = async () => {
    const r = await api<{ id: number }>("POST", `/api/expenses/${e.id}/duplicate`, { date: todayISO() });
    await refreshAll();
    toast.success("Duplicated with today’s date — edit as needed");
    router.push(`/expenses/view?id=${r.id}`);
  };
  const restore = async () => {
    const r = await api<{ warnings: string[] }>("POST", "/api/trash", { action: "restore", entity: "expense", id: e.id });
    await refreshAll();
    toast.success("Expense restored");
    r.warnings?.forEach((w) => toast.warning(w));
  };
  const delPayment = async (p: PaymentRow) => {
    if (!(await confirm({ title: "Delete this payment?", description: `${formatINR(p.amount_paise)} on ${formatDate(p.date)}. The amount becomes pending again.`, confirmText: "Delete", destructive: true }))) return;
    try {
      await api("DELETE", `/api/payments/${p.id}`);
      await refreshAll();
      toast("Payment deleted", { action: { label: "Undo", onClick: async () => (await api("POST", "/api/trash", { action: "restore", entity: "payment", id: p.id }), refreshAll()) } });
    } catch (err) {
      toast.error((err as Error).message);
    }
  };
  const delAdj = async (a: Detail["adjustments"][number]) => {
    if (!(await confirm({ title: "Remove this adjustment?", description: `${formatINR(a.amount_paise)} goes back to the unadjusted advance.`, confirmText: "Remove", destructive: true }))) return;
    await api("DELETE", `/api/adjustments/${a.id}`);
    await refreshAll();
    toast.success("Adjustment removed");
  };
  const paidPct = e.amount_paise ? (e.paid / e.amount_paise) * 100 : 100;

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      {deleted && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          <span>This expense is in the recycle bin and isn’t counted in totals.</span>
          <Button size="sm" onClick={restore}>
            <RotateCcw /> Restore
          </Button>
        </div>
      )}
      <Card>
        <CardContent className="p-4 sm:p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-semibold tracking-tight">{e.title}</h1>
                <StatusBadge status={e.status} />
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                {formatDate(e.date)} ·{" "}
                <Link className="hover:text-foreground hover:underline" href={`/expenses?category=${e.category_id}`}>
                  {e.category_path}
                </Link>
                {e.supplier_name && (
                  <>
                    {" · "}
                    <Link className="hover:text-foreground hover:underline" href={`/suppliers/view?id=${e.supplier_id}`}>
                      {e.supplier_name}
                    </Link>
                  </>
                )}
              </p>
              {e.tags.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {e.tags.map((t) => (
                    <Link key={t} href={`/expenses?tag=${encodeURIComponent(t)}`}>
                      <Badge variant="secondary">#{t}</Badge>
                    </Link>
                  ))}
                </div>
              )}
            </div>
            {!deleted && (
              <div className="flex shrink-0 gap-2">
                {e.remaining > 0 && (
                  <Button onClick={() => setPay({ kind: "payment", expense: { id: e.id, title: e.title, remaining: e.remaining } })}>
                    <HandCoins /> Record payment
                  </Button>
                )}
                <Button variant="outline" onClick={() => setEditing(true)}>
                  <Pencil /> Edit
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="icon" aria-label="More actions">
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent>
                    <DropdownMenuItem onSelect={duplicate}>
                      <Copy /> Duplicate
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem destructive onSelect={del}>
                      <Trash2 /> Delete
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            )}
          </div>

          <div className="mt-5 grid grid-cols-3 gap-3 rounded-lg bg-muted/50 p-3 sm:p-4">
            <div>
              <p className="text-xs text-muted-foreground">Total</p>
              <Money paise={e.amount_paise} className="text-base font-semibold sm:text-lg" />
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Paid</p>
              <Money paise={e.paid} className="text-base font-semibold text-success sm:text-lg" />
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Remaining</p>
              <Money paise={e.remaining} className={`text-base font-semibold sm:text-lg ${e.remaining > 0 ? "text-danger" : ""}`} />
            </div>
            <Progress value={paidPct} tone={e.status === "paid" ? "success" : e.status === "partial" ? "warning" : "danger"} className="col-span-3" />
          </div>

          <dl className="mt-5 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
            {[
              ["Quantity", e.quantity_milli !== null ? `${formatQuantity(e.quantity_milli)} ${e.unit ?? ""}` : null],
              ["Price per unit", e.unit_price_paise !== null ? `${formatINR(e.unit_price_paise)}${e.unit ? " / " + e.unit : ""}` : null],
              ["Cost type", costTypeLabel(e.cost_type)],
              ["Due date", e.due_date ? formatDate(e.due_date) : null],
              ["Description", e.description],
              ["Remarks", e.remarks],
              ["Added", formatDateTime(e.created_at)],
              ["Last modified", formatDateTime(e.updated_at)],
            ]
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <div key={k as string}>
                  <dt className="text-xs text-muted-foreground">{k}</dt>
                  <dd className="mt-0.5 whitespace-pre-wrap">{v}</dd>
                </div>
              ))}
          </dl>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Payment history"
            description={`${data.payments.length + data.adjustments.length} entr${data.payments.length + data.adjustments.length === 1 ? "y" : "ies"}`}
            action={
              !deleted && data.availableAdvances.length > 0 && e.remaining > 0 ? (
                <Button size="sm" variant="outline" onClick={() => setAdjusting(true)}>
                  <ArrowLeftRight /> Adjust advance
                </Button>
              ) : null
            }
          />
          <CardContent>
            {!deleted && data.availableAdvances.length > 0 && e.remaining > 0 && (
              <p className="mb-3 rounded-md bg-info/10 px-3 py-2 text-xs text-info">
                {e.supplier_name} has {formatINR(data.availableAdvances.reduce((a, x) => a + x.available, 0))} of advances not yet adjusted.
              </p>
            )}
            {data.payments.length + data.adjustments.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">No payments yet.</p>
            ) : (
              <ul className="divide-y">
                {data.payments.map((p) => (
                  <li key={`p${p.id}`} className="flex items-center gap-3 py-2.5">
                    <Wallet className="h-4 w-4 shrink-0 text-success" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">
                        <Money paise={p.amount_paise} /> <span className="font-normal text-muted-foreground">· {methodLabel(p.method)}</span>
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {formatDate(p.date)}
                        {p.reference ? ` · Ref ${p.reference}` : ""}
                        {p.remarks ? ` · ${p.remarks}` : ""}
                      </p>
                    </div>
                    {!deleted && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon-sm" aria-label="Payment actions">
                            <MoreHorizontal />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent>
                          <DropdownMenuItem onSelect={() => setPay({ kind: "edit", payment: p })}>
                            <Pencil /> Edit
                          </DropdownMenuItem>
                          <DropdownMenuItem destructive onSelect={() => delPayment(p)}>
                            <Trash2 /> Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </li>
                ))}
                {data.adjustments.map((a) => (
                  <li key={`a${a.id}`} className="flex items-center gap-3 py-2.5">
                    <ArrowLeftRight className="h-4 w-4 shrink-0 text-info" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">
                        <Money paise={a.amount_paise} /> <span className="font-normal text-muted-foreground">· from advance</span>
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        Adjusted {formatDate(a.date)} · advance of {formatINR(a.advance_amount)} paid {formatDate(a.advance_date)} ({methodLabel(a.advance_method)})
                      </p>
                    </div>
                    {!deleted && (
                      <Button variant="ghost" size="icon-sm" onClick={() => delAdj(a)} aria-label="Remove adjustment">
                        <Trash2 />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader title="Bills & receipts" description={`${data.attachments.length} file${data.attachments.length === 1 ? "" : "s"}`} />
          <CardContent>{deleted ? <p className="text-sm text-muted-foreground">Restore the expense to manage files.</p> : <AttachmentManager expenseId={e.id} attachments={data.attachments} />}</CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader title="Modification history" description="Every change to this expense" />
        <CardContent>
          {data.history.length === 0 ? (
            <p className="text-sm text-muted-foreground">No history recorded.</p>
          ) : (
            <ol className="relative space-y-3 border-l pl-4">
              {data.history.map((h) => (
                <li key={h.id} className="relative text-sm">
                  <span className="absolute -left-[21.5px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-card bg-muted-foreground/40" />
                  <p>{h.summary}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatDateTime(h.created_at)}
                    {h.username ? ` · ${h.username}` : ""}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </CardContent>
      </Card>

      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent title="Edit expense" wide>
          {editing && <ExpenseForm initial={e} onSaved={() => setEditing(false)} onCancel={() => setEditing(false)} />}
        </DialogContent>
      </Dialog>
      <PaymentDialog target={pay} onClose={() => setPay(null)} />
      <AdjustAdvanceDialog open={adjusting} onClose={() => setAdjusting(false)} expense={{ id: e.id, title: e.title, remaining: e.remaining }} advances={data.availableAdvances} />
    </div>
  );
}
