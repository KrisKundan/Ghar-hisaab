"use client";
import * as React from "react";
import Link from "next/link";
import useSWR from "swr";
import { toast } from "sonner";
import {
  CalendarClock, CalendarDays, CircleAlert, FolderTree, HandCoins, IndianRupee, PiggyBank, ReceiptText, Sparkles, Wallet,
} from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress, Skeleton, EmptyState, ErrorState } from "@/components/ui/misc";
import { PageHeader, StatCard, Money, StatusBadge, DateRangeFilter, SectionFilter, useUrlState } from "@/components/common";
import { SectionDonut, MonthlyBars, CumulativeArea, BudgetVsActual, MaterialLabour } from "@/components/charts";
import { useQuickAdd } from "@/components/shell/app-shell";
import { api, refreshAll } from "@/lib/client";
import { formatINR } from "@/lib/money";
import { formatDate } from "@/lib/dates";
import { qsFrom } from "@/lib/utils";
import type { ExpenseRowClient } from "@/lib/types";

type Dash = {
  project: { name: string; budget_paise: number | null };
  totals: {
    spent: number; paid: number; pending: number; count: number; budget: number | null; remainingBudget: number | null; allTimeSpent: number; unadjustedAdvances: number;
    today: number; week: number; month: number; last30: number; overdueCount: number; overdueAmount: number; estimatedFinal: number | null;
  };
  breakdown: { id: number; name: string; spent: number; budget: number | null; paid: number }[];
  budgetVsActual: { id: number; name: string; budget: number; actual: number; hasBudget: boolean }[];
  monthly: { month: string; spent: number; paid: number; material: number; labour: number }[];
  cumulative: { date: string; total: number }[];
  costTypes: { cost_type: string; spent: number }[];
  recent: ExpenseRowClient[];
  hasCategories: boolean;
};

export default function DashboardPage() {
  const [f, setF, ready] = useUrlState(["category", "from", "to"]);
  const { data, error, isLoading, mutate } = useSWR<Dash>(ready ? `/api/dashboard${qsFrom(f)}` : null);
  const quickAdd = useQuickAdd();
  const [busy, setBusy] = React.useState(false);

  const filtersActive = !!(f.category || f.from || f.to);

  if (error) return <ErrorState error={error} onRetry={() => mutate()} />;

  if (data && !data.hasCategories) {
    const setup = async (kind: "template" | "sample") => {
      setBusy(true);
      try {
        if (kind === "template") await api("POST", "/api/categories/template");
        else await api("POST", "/api/sample");
        await refreshAll();
        toast.success(kind === "template" ? "Suggested sections added — edit them any time" : "Sample project created. Delete it from Settings whenever you like.");
      } catch (e) {
        toast.error((e as Error).message);
      } finally {
        setBusy(false);
      }
    };
    return (
      <>
        <PageHeader title={`Welcome to ${data.project.name}`} description="Let’s set up how you want to organise your expenses." />
        <EmptyState
          icon={FolderTree}
          title="Create your sections first"
          description="Sections (Foundation, Electrical, Plumbing…) and subsections (Cement, Steel…) organise every rupee. You have full control: add, rename, nest and reorder them."
          action={
            <>
              <Button onClick={() => setup("template")} loading={busy}>
                <Sparkles /> Use suggested sections
              </Button>
              <Button variant="outline" asChild>
                <Link href="/sections">Create my own</Link>
              </Button>
              <Button variant="ghost" onClick={() => setup("sample")} disabled={busy}>
                Explore with sample data
              </Button>
            </>
          }
        />
      </>
    );
  }

  const t = data?.totals;
  const budgetPct = t?.budget ? (t.spent / t.budget) * 100 : null;

  return (
    <>
      <PageHeader
        title="Overview"
        description={data ? `${data.project.name} · ${t!.count} transaction${t!.count === 1 ? "" : "s"}${filtersActive ? " in this view" : ""}` : " "}
        actions={
          <>
            <SectionFilter value={f.category} onChange={(v) => setF({ category: v })} className="w-full sm:w-56" />
            <DateRangeFilter value={{ from: f.from, to: f.to }} onChange={(r) => setF({ from: r.from, to: r.to })} className="w-full sm:w-auto" />
            {filtersActive && (
              <Button variant="ghost" size="sm" onClick={() => setF({ category: null, from: null, to: null })}>
                Clear
              </Button>
            )}
          </>
        }
      />

      {isLoading || !t ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Headline numbers */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Total expenditure" value={<Money paise={t.spent} />} icon={IndianRupee} sub={filtersActive ? `All time: ${formatINR(t.allTimeSpent)}` : t.estimatedFinal ? `Estimated final: ${formatINR(t.estimatedFinal, { compact: true })}` : undefined} />
            <StatCard
              label={f.category ? "Section budget" : "Overall budget"}
              value={t.budget !== null ? <Money paise={t.budget} /> : <span className="text-muted-foreground">Not set</span>}
              icon={PiggyBank}
              sub={
                t.budget !== null ? (
                  <div className="mt-1.5 space-y-1">
                    <Progress value={budgetPct!} />
                    <span>{budgetPct!.toFixed(1)}% used</span>
                  </div>
                ) : (
                  <Link href="/budget" className="text-primary hover:underline">
                    Set a budget
                  </Link>
                )
              }
            />
            <StatCard
              label="Remaining budget"
              value={t.remainingBudget !== null ? <Money paise={t.remainingBudget} /> : "—"}
              tone={t.remainingBudget !== null && t.remainingBudget < 0 ? "danger" : undefined}
              icon={Wallet}
              sub={t.remainingBudget !== null && t.remainingBudget < 0 ? "⚠ Over budget" : undefined}
            />
            <StatCard label="Total paid" value={<Money paise={t.paid} />} tone="success" icon={HandCoins} sub={t.unadjustedAdvances > 0 ? `+ ${formatINR(t.unadjustedAdvances)} advances not yet adjusted` : undefined} />
            <Link href="/pending" className="block">
              <StatCard
                label="Pending payments"
                value={<Money paise={t.pending} />}
                tone={t.pending > 0 ? "danger" : "success"}
                icon={CircleAlert}
                sub={t.overdueCount ? `${t.overdueCount} overdue · ${formatINR(t.overdueAmount)}` : t.pending ? "View pending bills →" : "All settled"}
                className="h-full transition-colors hover:border-primary/40"
              />
            </Link>
            <StatCard label="Today" value={<Money paise={t.today} />} icon={CalendarDays} />
            <StatCard label="This week" value={<Money paise={t.week} />} icon={CalendarClock} sub="Monday to today" />
            <StatCard label="This month" value={<Money paise={t.month} />} icon={CalendarDays} sub={`Last 30 days: ${formatINR(t.last30, { compact: true })}`} />
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card>
              <CardHeader title={f.category ? "Subsection-wise expenses" : "Section-wise expenses"} description="Click a section to drill down" />
              <CardContent>
                <SectionDonut data={data!.breakdown} onSelect={(id) => setF({ category: String(id) })} />
              </CardContent>
            </Card>
            <Card>
              <CardHeader title="Monthly expenditure" description="Bills recorded per month" />
              <CardContent>
                <MonthlyBars data={data!.monthly} />
              </CardContent>
            </Card>
            <Card>
              <CardHeader title="Cumulative expenditure" description={t.budget ? "Running total against your budget" : "Running total over time"} />
              <CardContent>
                <CumulativeArea data={data!.cumulative} budget={t.budget} />
              </CardContent>
            </Card>
            <Card>
              <CardHeader title="Budget vs actual" description="Sections with a budget" action={<Button variant="ghost" size="sm" asChild><Link href="/budget">Manage</Link></Button>} />
              <CardContent>
                <BudgetVsActual data={data!.budgetVsActual} />
              </CardContent>
            </Card>
            <Card>
              <CardHeader title="Material vs labour" description="By cost type, with monthly split" />
              <CardContent>
                <MaterialLabour totals={data!.costTypes} monthly={data!.monthly} />
              </CardContent>
            </Card>
            <Card>
              <CardHeader title="Highest spending" description="Where the money went" />
              <CardContent className="space-y-3">
                {data!.breakdown.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No expenses yet</p>}
                {data!.breakdown.slice(0, 6).map((b) => {
                  const pct = b.budget ? (b.spent / b.budget) * 100 : null;
                  return (
                    <div key={b.id}>
                      <div className="mb-1 flex items-center justify-between gap-2 text-sm">
                        <button className="truncate text-left font-medium hover:text-primary" onClick={() => setF({ category: String(b.id) })}>
                          {b.name}
                        </button>
                        <span className="shrink-0 tabular">
                          <Money paise={b.spent} compact />
                          {b.budget ? <span className="text-xs text-muted-foreground"> / {formatINR(b.budget, { compact: true })}</span> : null}
                        </span>
                      </div>
                      <Progress value={pct ?? (b.spent / data!.breakdown[0].spent) * 100} tone={pct === null ? "info" : undefined} />
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader
              title="Recent expenses"
              action={
                <Button variant="ghost" size="sm" asChild>
                  <Link href={`/expenses${qsFrom(f)}`}>View all</Link>
                </Button>
              }
            />
            <CardContent className="px-0 pb-1 sm:px-0">
              {data!.recent.length === 0 ? (
                <EmptyState
                  className="mx-4 mb-3"
                  icon={ReceiptText}
                  title="No expenses yet"
                  description="Tap “Add expense” to record your first one — it takes a few seconds."
                  action={<Button onClick={() => quickAdd()}>Add expense</Button>}
                />
              ) : (
                <ul className="divide-y">
                  {data!.recent.map((e) => (
                    <li key={e.id}>
                      <Link href={`/expenses/view?id=${e.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-accent/50 sm:px-5">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">{e.title}</p>
                          <p className="truncate text-xs text-muted-foreground">
                            {formatDate(e.date)} · {e.category_path}
                            {e.supplier_name ? ` · ${e.supplier_name}` : ""}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <Money paise={e.amount_paise} className="text-sm font-semibold" />
                          <StatusBadge status={e.status} />
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </>
  );
}
