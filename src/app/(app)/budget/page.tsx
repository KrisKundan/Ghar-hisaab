"use client";
import * as React from "react";
import Link from "next/link";
import useSWR from "swr";
import { toast } from "sonner";
import { CircleAlert, PiggyBank, Pencil, TrendingUp, Wallet } from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { MoneyInput } from "@/components/ui/money-input";
import { Progress, Spinner, EmptyState } from "@/components/ui/misc";
import { PageHeader, Money, StatCard } from "@/components/common";
import { BudgetVsActual } from "@/components/charts";
import { useCategories, useMe, type CatFlat } from "@/lib/hooks";
import { api, refreshAll } from "@/lib/client";
import { formatINR, paiseToInput, parseINR } from "@/lib/money";
import { cn } from "@/lib/utils";

function BudgetCell({ node }: { node: CatFlat }) {
  const [editing, setEditing] = React.useState(false);
  const [v, setV] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const start = () => (setV(node.budget_paise !== null ? formatINR(node.budget_paise, { symbol: false, compact: true }) : ""), setEditing(true));
  const save = async () => {
    const p = v.trim() ? parseINR(v) : null;
    if (p !== null && Number.isNaN(p)) return toast.error("Invalid amount");
    if (p === node.budget_paise) return setEditing(false);
    setBusy(true);
    try {
      await api("PATCH", `/api/categories/${node.id}`, { budget_paise: p });
      await refreshAll();
      toast.success(p === null ? `Budget removed for ${node.name}` : `Budget for ${node.name}: ${formatINR(p)}`);
      setEditing(false);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  if (editing)
    return (
      <form onSubmit={(e) => (e.preventDefault(), save())} className="flex items-center gap-1">
        <MoneyInput value={v} onValueChange={setV} autoFocus disabled={busy} className="w-32 [&_input]:h-8" placeholder="No budget" onKeyDown={(e) => e.key === "Escape" && setEditing(false)} />
        <Button size="sm" type="submit" loading={busy}>Save</Button>
        <Button size="sm" type="button" variant="ghost" onClick={() => setEditing(false)}>×</Button>
      </form>
    );
  return (
    <button onClick={start} className="group inline-flex items-center gap-1.5 rounded px-1 py-0.5 hover:bg-accent">
      {node.budget_paise !== null ? <Money paise={node.budget_paise} /> : <span className="text-xs text-primary">Set budget</span>}
      <Pencil className="h-3 w-3 text-muted-foreground opacity-0 group-hover:opacity-100" />
    </button>
  );
}

export default function BudgetPage() {
  const { data: me } = useMe();
  const { data } = useCategories();
  const { data: dash } = useSWR<{ totals: { spent: number; estimatedFinal: number | null }; budgetVsActual: { name: string; budget: number; actual: number; hasBudget: boolean; id: number }[] }>("/api/dashboard");
  const [overall, setOverall] = React.useState("");
  const [editingOverall, setEditingOverall] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  if (!data || !me || !dash) return <Spinner />;
  const project = me.project;
  const spent = dash.totals.spent;
  const budget = project.budget_paise;
  const sectionBudgets = data.tree.reduce((a, n) => a + (n.budget_paise ?? 0), 0);
  const over = data.flat.filter((n) => n.budget_paise !== null && n.spent > n.budget_paise);

  const saveOverall = async () => {
    const p = overall.trim() ? parseINR(overall) : null;
    if (p !== null && Number.isNaN(p)) return toast.error("Invalid amount");
    setBusy(true);
    try {
      await api("PATCH", `/api/projects/${project.id}`, { budget_paise: p });
      await refreshAll();
      toast.success(p === null ? "Overall budget removed" : `Overall budget set to ${formatINR(p)}`);
      setEditingOverall(false);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader title="Budget" description="Budgets are optional. Set an overall budget and/or budgets for any section or subsection." />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-muted-foreground">Overall budget</p>
            <PiggyBank className="h-4 w-4 text-muted-foreground/70" />
          </div>
          {editingOverall ? (
            <form onSubmit={(e) => (e.preventDefault(), saveOverall())} className="mt-2 space-y-2">
              <MoneyInput value={overall} onValueChange={setOverall} autoFocus placeholder="e.g. 45,00,000" />
              <div className="flex gap-2">
                <Button size="sm" type="submit" loading={busy}>Save</Button>
                <Button size="sm" variant="ghost" type="button" onClick={() => setEditingOverall(false)}>Cancel</Button>
              </div>
            </form>
          ) : (
            <>
              <p className="mt-1.5 text-xl font-semibold tabular">{budget !== null ? formatINR(budget) : <span className="text-muted-foreground">Not set</span>}</p>
              <button className="mt-0.5 text-xs font-medium text-primary hover:underline" onClick={() => (setOverall(budget !== null ? formatINR(budget, { symbol: false, compact: true }) : ""), setEditingOverall(true))}>
                {budget !== null ? "Change" : "Set overall budget"}
              </button>
            </>
          )}
        </Card>
        <StatCard label="Spent so far" value={<Money paise={spent} />} icon={Wallet} sub={budget ? <div className="mt-1.5 space-y-1"><Progress value={(spent / budget) * 100} /><span>{((spent / budget) * 100).toFixed(1)}% of budget used</span></div> : undefined} />
        <StatCard label="Remaining" value={budget !== null ? <Money paise={budget - spent} /> : "—"} tone={budget !== null && budget - spent < 0 ? "danger" : undefined} icon={TrendingUp} sub={budget !== null && sectionBudgets ? `Section budgets total ${formatINR(sectionBudgets, { compact: true })}` : undefined} />
        <StatCard label="Over budget" value={over.length ? `${over.length} section${over.length > 1 ? "s" : ""}` : "None"} tone={over.length ? "danger" : "success"} icon={CircleAlert} sub={over.length ? over.slice(0, 3).map((o) => o.name).join(", ") : "All within budget"} />
      </div>
      {budget !== null && sectionBudgets > budget && (
        <p className="mt-3 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">⚠ Section budgets add up to {formatINR(sectionBudgets)}, which is more than the overall budget of {formatINR(budget)}.</p>
      )}
      {dash.totals.estimatedFinal !== null && (
        <p className="mt-3 text-sm text-muted-foreground">
          Estimated final cost: <strong className="text-foreground">{formatINR(dash.totals.estimatedFinal)}</strong> — for each section, the larger of its budget and what you’ve already spent{budget ? ", and never below the overall budget" : ""}.
        </p>
      )}

      {data.flat.length === 0 ? (
        <EmptyState className="mt-4" title="No sections yet" description="Create sections to allocate budgets to them." action={<Button asChild><Link href="/sections">Go to sections</Link></Button>} />
      ) : (
        <div className="mt-4 grid gap-4 xl:grid-cols-[1fr_420px]">
          <Card className="overflow-hidden">
            <CardHeader title="Section budgets" description="Click an amount to set or change it. Leave blank for no budget." />
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead className="bg-muted/50 text-xs text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2 text-left font-medium">Section</th>
                    <th className="px-3 py-2 text-right font-medium">Budget</th>
                    <th className="px-3 py-2 text-right font-medium">Actual</th>
                    <th className="px-3 py-2 text-right font-medium">Remaining</th>
                    <th className="w-40 px-4 py-2 text-left font-medium">Utilisation</th>
                  </tr>
                </thead>
                <tbody>
                  {data.flat.map((n) => {
                    const pct = n.budget_paise ? (n.spent / n.budget_paise) * 100 : null;
                    const rem = n.budget_paise !== null ? n.budget_paise - n.spent : null;
                    return (
                      <tr key={n.id} className={cn("border-t", n.depth === 0 && "bg-muted/20")}>
                        <td className="px-4 py-2" style={{ paddingLeft: 16 + n.depth * 18 }}>
                          <span className={n.depth === 0 ? "font-semibold" : ""}>{n.name}</span>
                          {n.child_budget_total > 0 && n.budget_paise !== null && n.child_budget_total > n.budget_paise && (
                            <p className="text-[11px] text-warning">Subsection budgets ({formatINR(n.child_budget_total, { compact: true })}) exceed this</p>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right"><BudgetCell node={n} /></td>
                        <td className="px-3 py-2 text-right"><Money paise={n.spent} /></td>
                        <td className={cn("px-3 py-2 text-right", rem !== null && rem < 0 && "font-medium text-danger")}>{rem !== null ? <Money paise={rem} /> : <span className="text-muted-foreground">—</span>}</td>
                        <td className="px-4 py-2">
                          {pct !== null ? (
                            <div className="flex items-center gap-2">
                              <Progress value={pct} className="flex-1" />
                              <span className={cn("w-12 text-right text-xs tabular", pct > 100 && "font-semibold text-danger")}>{pct.toFixed(0)}%</span>
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
          <Card>
            <CardHeader title="Estimated vs actual" description="Top-level sections with a budget" />
            <CardContent>
              <BudgetVsActual data={dash.budgetVsActual} />
            </CardContent>
          </Card>
        </div>
      )}
    </>
  );
}
