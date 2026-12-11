"use client";
import * as React from "react";
import Link from "next/link";
import useSWR from "swr";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, HardHat, Lock, Pencil, Plus, ReceiptText, Wallet } from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/label";
import { Combobox } from "@/components/ui/combobox";
import { DateInput } from "@/components/ui/date-input";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Spinner, EmptyState } from "@/components/ui/misc";
import { PageHeader, Money, StatCard } from "@/components/common";
import { SupplierDialog, type SupplierLite } from "@/components/supplier-dialog";
import { PaymentDialog, type PaymentTarget } from "@/components/payments";
import { useRouter } from "next/navigation";
import { useCategories, useCategoryOptions } from "@/lib/hooks";
import { api, refreshAll } from "@/lib/client";
import { formatINR } from "@/lib/money";
import { addDays, formatDate, startOfWeek, todayISO } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { SupplierSummary } from "@/lib/types";

type Att = {
  labourers: { id: number; name: string; service: string | null; daily_wage_paise: number | null; phone: string | null; is_active: number }[];
  entries: { id: number; supplier_id: number; date: string; status: "present" | "half" | "absent"; wage_paise: number; overtime_paise: number; billed: number; expense_id: number | null }[];
  unbilled: { supplier_id: number; days: number; amount: number; first: string; last: string }[];
};
const NEXT: Record<string, "present" | "half" | "absent" | null> = { none: "present", present: "half", half: "absent", absent: null };
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export default function LabourPage() {
  const [week, setWeek] = React.useState(() => startOfWeek(todayISO()));
  const to = addDays(week, 6);
  const { data, mutate } = useSWR<Att>(`/api/labour/attendance?from=${week}&to=${to}`);
  const { data: sums } = useSWR<{ suppliers: SupplierSummary[] }>("/api/suppliers?kind=labour");
  const { data: labourReport } = useSWR<{ report: { grandTotal: { amount: number; paid: number; pending: number } } }>("/api/reports?type=labour");
  const [adding, setAdding] = React.useState<SupplierLite | null | "new">(null);
  const [bill, setBill] = React.useState<{ id: number; name: string; first: string; last: string } | null>(null);
  const [pay, setPay] = React.useState<PaymentTarget | null>(null);
  const [saving, setSaving] = React.useState<string | null>(null);

  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const entry = (sid: number, d: string) => data?.entries.find((e) => e.supplier_id === sid && e.date === d);
  const today = todayISO();

  const cycle = async (sid: number, d: string) => {
    const cur = entry(sid, d);
    if (cur?.billed) return toast.info("This day is already in a wage bill. Delete that bill to change attendance.");
    const next = NEXT[cur?.status ?? "none"];
    const key = `${sid}-${d}`;
    setSaving(key);
    // optimistic update
    mutate(
      (prev) => prev && {
        ...prev,
        entries: next === null ? prev.entries.filter((e) => !(e.supplier_id === sid && e.date === d)) : cur ? prev.entries.map((e) => (e === cur ? { ...e, status: next } : e)) : [...prev.entries, { id: -1, supplier_id: sid, date: d, status: next, wage_paise: 0, overtime_paise: 0, billed: 0, expense_id: null }],
      },
      { revalidate: false },
    );
    try {
      await api("PUT", "/api/labour/attendance", { entries: [{ supplier_id: sid, date: d, status: next }] });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(null);
      refreshAll();
    }
  };
  const markAllPresent = async (d: string) => {
    if (!data) return;
    const entries = data.labourers.filter((l) => l.is_active && !entry(l.id, d)).map((l) => ({ supplier_id: l.id, date: d, status: "present" as const }));
    if (!entries.length) return toast.info("Everyone already has attendance for this day");
    await api("PUT", "/api/labour/attendance", { entries });
    await refreshAll();
    toast.success(`Marked ${entries.length} present on ${formatDate(d)}`);
  };

  const labourers = data?.labourers ?? [];
  const totalUnbilled = (data?.unbilled ?? []).reduce((a, u) => a + u.amount, 0);
  const weekWages = (data?.entries ?? []).reduce((a, e) => a + e.wage_paise + e.overtime_paise, 0);

  return (
    <>
      <PageHeader
        title="Labour"
        description="Daily attendance, wages, labour advances and wage bills."
        actions={
          <>
            <Button variant="outline" onClick={() => setPay({ kind: "advance", supplierKind: "labour" })}><Wallet /> Labour advance</Button>
            <Button onClick={() => setAdding("new")}><Plus /> Add labourer</Button>
          </>
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Total labour cost (bills)" value={<Money paise={labourReport?.report.grandTotal.amount ?? 0} />} sub="All labour-type expenses" />
        <StatCard label="Labour pending payment" value={<Money paise={labourReport?.report.grandTotal.pending ?? 0} />} tone={(labourReport?.report.grandTotal.pending ?? 0) > 0 ? "danger" : undefined} />
        <StatCard label="Wages this week" value={<Money paise={weekWages} />} sub="From attendance" />
        <StatCard label="Unbilled wages" value={<Money paise={totalUnbilled} />} tone={totalUnbilled ? "warning" : undefined} sub="Attendance not yet turned into a wage bill" />
      </div>

      <Tabs defaultValue="attendance">
        <TabsList>
          <TabsTrigger value="attendance">Attendance</TabsTrigger>
          <TabsTrigger value="people">Labourers & balances</TabsTrigger>
        </TabsList>

        <TabsContent value="attendance">
          {!data ? (
            <Spinner />
          ) : labourers.length === 0 ? (
            <EmptyState icon={HardHat} title="No labourers yet" description="Add labourers with their daily wage to track attendance and wages." action={<Button onClick={() => setAdding("new")}><Plus /> Add labourer</Button>} />
          ) : (
            <div className="space-y-4">
              <Card className="overflow-hidden">
                <div className="flex items-center justify-between border-b px-3 py-2">
                  <Button variant="ghost" size="sm" onClick={() => setWeek(addDays(week, -7))}><ChevronLeft /> Prev</Button>
                  <div className="text-center text-sm font-medium">
                    {formatDate(week)} – {formatDate(to)}
                    {week !== startOfWeek(today) && <button className="ml-2 text-xs text-primary hover:underline" onClick={() => setWeek(startOfWeek(today))}>This week</button>}
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => setWeek(addDays(week, 7))}>Next <ChevronRight /></Button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[720px] text-sm">
                    <thead className="bg-muted/40 text-xs text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 text-left font-medium">Labourer</th>
                        {days.map((d, i) => (
                          <th key={d} className={cn("px-1 py-2 text-center font-medium", d === today && "text-primary")}>
                            <div>{DAYS[i]}</div>
                            <button className="text-[11px] font-normal hover:underline" title="Mark everyone present" onClick={() => markAllPresent(d)}>{d.slice(8)}/{d.slice(5, 7)}</button>
                          </th>
                        ))}
                        <th className="px-3 py-2 text-right font-medium">Days</th>
                        <th className="px-3 py-2 text-right font-medium">Wages</th>
                      </tr>
                    </thead>
                    <tbody>
                      {labourers.map((l) => {
                        const es = data.entries.filter((e) => e.supplier_id === l.id);
                        const worked = es.reduce((a, e) => a + (e.status === "present" ? 1 : e.status === "half" ? 0.5 : 0), 0);
                        const wages = es.reduce((a, e) => a + e.wage_paise + e.overtime_paise, 0);
                        return (
                          <tr key={l.id} className={cn("border-t", !l.is_active && "opacity-60")}>
                            <td className="px-3 py-2">
                              <Link href={`/suppliers/view?id=${l.id}`} className="font-medium hover:underline">{l.name}</Link>
                              <p className="text-xs text-muted-foreground">{l.service ?? "Labour"} · {l.daily_wage_paise != null ? `${formatINR(l.daily_wage_paise, { compact: true })}/day` : "no wage set"}</p>
                            </td>
                            {days.map((d) => {
                              const e = entry(l.id, d);
                              const st = e?.status;
                              return (
                                <td key={d} className="px-1 py-1.5 text-center">
                                  <button
                                    onClick={() => cycle(l.id, d)}
                                    disabled={saving === `${l.id}-${d}`}
                                    title={e?.billed ? "Billed — locked" : "Tap: Present → Half → Absent → clear"}
                                    className={cn(
                                      "relative h-9 w-full min-w-[40px] rounded-md border text-xs font-semibold transition-colors",
                                      st === "present" && "border-success/40 bg-success/15 text-success",
                                      st === "half" && "border-warning/40 bg-warning/15 text-warning",
                                      st === "absent" && "border-danger/30 bg-danger/10 text-danger",
                                      !st && "border-dashed text-muted-foreground/50 hover:bg-accent",
                                    )}
                                  >
                                    {st === "present" ? "P" : st === "half" ? "½" : st === "absent" ? "A" : "–"}
                                    {e?.billed ? <Lock className="absolute right-0.5 top-0.5 h-2.5 w-2.5" /> : null}
                                  </button>
                                </td>
                              );
                            })}
                            <td className="px-3 py-2 text-right tabular">{worked}</td>
                            <td className="px-3 py-2 text-right"><Money paise={wages} /></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <p className="border-t px-3 py-2 text-xs text-muted-foreground">Tap a box to cycle Present (P) → Half day (½) → Absent (A) → clear. Tap a date to mark everyone present. 🔒 = already in a wage bill.</p>
              </Card>

              <Card>
                <CardHeader title="Unbilled wages" description="Turn attendance into a labour expense (wage bill), then pay it like any bill." />
                <CardContent>
                  {data.unbilled.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Nothing unbilled — all attendance is already in wage bills.</p>
                  ) : (
                    <ul className="divide-y">
                      {data.unbilled.map((u) => {
                        const l = labourers.find((x) => x.id === u.supplier_id);
                        if (!l) return null;
                        return (
                          <li key={u.supplier_id} className="flex flex-wrap items-center gap-3 py-2.5">
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium">{l.name}</p>
                              <p className="text-xs text-muted-foreground">{u.days} working day{u.days === 1 ? "" : "s"} · {formatDate(u.first)} – {formatDate(u.last)}</p>
                            </div>
                            <Money paise={u.amount} className="font-semibold" />
                            <Button size="sm" onClick={() => setBill({ id: l.id, name: l.name, first: u.first, last: u.last })}><ReceiptText /> Create wage bill</Button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </CardContent>
              </Card>
            </div>
          )}
        </TabsContent>

        <TabsContent value="people">
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-sm">
                <thead className="bg-muted/50 text-xs text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2 text-left font-medium">Name</th>
                    <th className="px-3 py-2 text-right font-medium">Daily wage</th>
                    <th className="px-3 py-2 text-right font-medium">Wages billed</th>
                    <th className="px-3 py-2 text-right font-medium">Paid</th>
                    <th className="px-3 py-2 text-right font-medium">Advance balance</th>
                    <th className="px-3 py-2 text-right font-medium">Net due</th>
                    <th className="w-10" />
                  </tr>
                </thead>
                <tbody>
                  {(sums?.suppliers ?? []).map((s) => (
                    <tr key={s.id} className="border-t">
                      <td className="px-4 py-2"><Link href={`/suppliers/view?id=${s.id}`} className="font-medium hover:underline">{s.name}</Link><p className="text-xs text-muted-foreground">{s.service ?? ""} {s.phone ?? ""}</p></td>
                      <td className="px-3 py-2 text-right">{s.daily_wage_paise != null ? <Money paise={s.daily_wage_paise} compact /> : "—"}</td>
                      <td className="px-3 py-2 text-right"><Money paise={s.billed} /></td>
                      <td className="px-3 py-2 text-right text-success"><Money paise={s.cash_paid} /></td>
                      <td className="px-3 py-2 text-right">{s.advance_unadjusted ? <Money paise={s.advance_unadjusted} className="text-info" /> : "—"}</td>
                      <td className={cn("px-3 py-2 text-right font-semibold", s.net_due > 0 && "text-danger", s.net_due < 0 && "text-info")}><Money paise={Math.abs(s.net_due)} />{s.net_due < 0 && <span className="text-[11px] font-normal"> adv</span>}</td>
                      <td className="px-2"><Button variant="ghost" size="icon-sm" onClick={() => setAdding(s)} aria-label="Edit"><Pencil /></Button></td>
                    </tr>
                  ))}
                  {sums && sums.suppliers.length === 0 && <tr><td colSpan={7} className="px-4 py-8 text-center text-muted-foreground">No labourers yet</td></tr>}
                </tbody>
              </table>
            </div>
          </Card>
        </TabsContent>
      </Tabs>

      <SupplierDialog open={adding !== null} supplier={adding === "new" ? null : adding} defaultKind="labour" onClose={() => setAdding(null)} />
      <WageBillDialog target={bill} onClose={() => setBill(null)} />
      <PaymentDialog target={pay} onClose={() => setPay(null)} />
    </>
  );
}

function WageBillDialog({ target, onClose }: { target: { id: number; name: string; first: string; last: string } | null; onClose: () => void }) {
  const router = useRouter();
  const { data: cats } = useCategories();
  const options = useCategoryOptions();
  const [cat, setCat] = React.useState<string | null>(null);
  const [from, setFrom] = React.useState<string | null>(null);
  const [to, setTo] = React.useState<string | null>(null);
  const [date, setDate] = React.useState<string | null>(todayISO());
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    if (!target) return;
    setFrom(target.first);
    setTo(target.last);
    setDate(todayISO());
    const labourCat = cats?.flat.find((c) => c.cost_type === "labour");
    setCat((c) => c ?? (labourCat ? String(labourCat.id) : null));
  }, [target, cats]);
  if (!target) return null;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Wage bill for ${target.name}`} description="Creates one labour expense from unbilled attendance in this period.">
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <Field label="From"><DateInput value={from} onChange={setFrom} /></Field>
            <Field label="To"><DateInput value={to} onChange={setTo} /></Field>
          </div>
          <Field label="Section" required><Combobox options={options} value={cat} onChange={setCat} placeholder="e.g. Foundation › Labour" /></Field>
          <Field label="Bill date"><DateInput value={date} onChange={setDate} /></Field>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button
            disabled={!cat || !from || !to || !date}
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const r = await api<{ id: number; total: number; days: number }>("POST", "/api/labour/wage-bill", { supplier_id: target.id, from, to, category_id: Number(cat), date });
                await refreshAll();
                toast.success(`Wage bill of ${formatINR(r.total)} created for ${r.days} day(s)`, { action: { label: "Open", onClick: () => router.push(`/expenses/view?id=${r.id}`) } });
                onClose();
              } catch (e) {
                toast.error((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            Create bill
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
