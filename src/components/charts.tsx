"use client";
import * as React from "react";
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { formatINR, formatINRShort } from "@/lib/money";
import { formatDate, formatMonth } from "@/lib/dates";

// Categorical slots in fixed order (validated palette, see globals.css). Never cycled:
// beyond 7 named slices the remainder folds into "Other" (slot 8 reserved for it).
export const SERIES = Array.from({ length: 8 }, (_, i) => `var(--series-${i + 1})`);

const axis = { stroke: "hsl(var(--muted-foreground))", fontSize: 11, tickLine: false, axisLine: false } as const;
const grid = { stroke: "hsl(var(--border))", strokeDasharray: "0", vertical: false } as const;

function TooltipBox({ title, rows }: { title?: React.ReactNode; rows: { label: string; value: string; color?: string }[] }) {
  return (
    <div className="min-w-[160px] rounded-md border bg-popover px-3 py-2 text-xs shadow-md">
      {title && <div className="mb-1 font-medium text-foreground">{title}</div>}
      {rows.map((r) => (
        <div key={r.label} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            {r.color && <span className="h-2 w-2 rounded-sm" style={{ background: r.color }} />}
            {r.label}
          </span>
          <span className="tabular font-medium text-foreground">{r.value}</span>
        </div>
      ))}
    </div>
  );
}

export function NoData({ text = "No expenses in this view yet" }: { text?: string }) {
  return <div className="flex h-full min-h-[180px] items-center justify-center text-sm text-muted-foreground">{text}</div>;
}

/** Section-wise share: donut + a legend table with amounts (identity never by colour alone). */
export function SectionDonut({ data, onSelect }: { data: { id: number; name: string; spent: number }[]; onSelect?: (id: number) => void }) {
  const total = data.reduce((a, d) => a + d.spent, 0);
  const slices = React.useMemo(() => {
    if (data.length <= 8) return data.map((d, i) => ({ ...d, color: SERIES[i] }));
    const top = data.slice(0, 7).map((d, i) => ({ ...d, color: SERIES[i] }));
    const rest = data.slice(7).reduce((a, d) => a + d.spent, 0);
    return [...top, { id: -1, name: `Other (${data.length - 7})`, spent: rest, color: SERIES[7] }];
  }, [data]);
  if (!total) return <NoData />;
  return (
    <div className="grid items-center gap-4 sm:grid-cols-[200px_1fr]">
      <div className="relative mx-auto h-[200px] w-[200px]">
        <ResponsiveContainer>
          <PieChart>
            <Pie data={slices} dataKey="spent" nameKey="name" innerRadius={62} outerRadius={92} paddingAngle={1} stroke="hsl(var(--card))" strokeWidth={2} isAnimationActive={false}
              onClick={(d: { payload?: { id: number } }) => d?.payload && d.payload.id > 0 && onSelect?.(d.payload.id)}>
              {slices.map((s) => (
                <Cell key={s.id} fill={s.color} className={onSelect && s.id > 0 ? "cursor-pointer outline-none" : "outline-none"} />
              ))}
            </Pie>
            <Tooltip
              content={({ active, payload }) =>
                active && payload?.[0] ? (
                  <TooltipBox
                    title={String(payload[0].name)}
                    rows={[
                      { label: "Spent", value: formatINR(payload[0].value as number) },
                      { label: "Share", value: `${(((payload[0].value as number) / total) * 100).toFixed(1)}%` },
                    ]}
                  />
                ) : null
              }
            />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-[11px] text-muted-foreground">Total</span>
          <span className="text-sm font-semibold tabular">{formatINRShort(total)}</span>
        </div>
      </div>
      <ul className="space-y-1.5 text-sm">
        {slices.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              disabled={!onSelect || s.id < 0}
              onClick={() => onSelect?.(s.id)}
              className="flex w-full items-center gap-2 rounded px-1 py-0.5 text-left enabled:hover:bg-accent"
            >
              <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: s.color }} />
              <span className="min-w-0 flex-1 truncate">{s.name}</span>
              <span className="tabular text-muted-foreground">{((s.spent / total) * 100).toFixed(0)}%</span>
              <span className="w-28 text-right tabular font-medium">{formatINR(s.spent, { compact: true })}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function MonthlyBars({ data }: { data: { month: string; spent: number }[] }) {
  if (!data.some((d) => d.spent)) return <NoData />;
  return (
    <div className="h-[240px]">
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
          <CartesianGrid {...grid} />
          <XAxis dataKey="month" tickFormatter={(m) => formatMonth(m).replace(" 20", " '")} {...axis} minTickGap={8} />
          <YAxis tickFormatter={(v) => formatINRShort(v)} {...axis} width={58} />
          <Tooltip
            cursor={{ fill: "hsl(var(--muted))" }}
            content={({ active, payload, label }) =>
              active && payload?.[0] ? <TooltipBox title={formatMonth(String(label), true)} rows={[{ label: "Spent", value: formatINR(payload[0].value as number) }]} /> : null
            }
          />
          <Bar dataKey="spent" fill={SERIES[0]} radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function CumulativeArea({ data, budget }: { data: { date: string; total: number }[]; budget?: number | null }) {
  if (!data.length) return <NoData />;
  const max = Math.max(data[data.length - 1].total, budget ?? 0);
  return (
    <div className="h-[240px]">
      <ResponsiveContainer>
        <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="cumFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={SERIES[0]} stopOpacity={0.22} />
              <stop offset="100%" stopColor={SERIES[0]} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid {...grid} />
          <XAxis dataKey="date" tickFormatter={(d) => formatDate(d).slice(0, 5)} {...axis} minTickGap={24} />
          <YAxis tickFormatter={(v) => formatINRShort(v)} {...axis} width={58} domain={[0, Math.ceil(max * 1.05)]} />
          <Tooltip
            cursor={{ stroke: "hsl(var(--muted-foreground))", strokeDasharray: "3 3" }}
            content={({ active, payload, label }) =>
              active && payload?.[0] ? <TooltipBox title={formatDate(String(label))} rows={[{ label: "Spent so far", value: formatINR(payload[0].value as number) }]} /> : null
            }
          />
          {budget ? (
            <ReferenceLine y={budget} stroke="hsl(var(--muted-foreground))" strokeDasharray="4 4" label={{ value: `Budget ${formatINRShort(budget)}`, position: "insideTopRight", fontSize: 11, fill: "hsl(var(--muted-foreground))" }} />
          ) : null}
          <Area type="monotone" dataKey="total" stroke={SERIES[0]} strokeWidth={2} fill="url(#cumFill)" dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "hsl(var(--card))" }} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function BudgetVsActual({ data }: { data: { name: string; budget: number; actual: number; hasBudget: boolean }[] }) {
  const rows = data.filter((d) => d.hasBudget);
  if (!rows.length) return <NoData text="Set section budgets on the Budget page to compare" />;
  return (
    <div style={{ height: Math.max(180, rows.length * 44 + 50) }}>
      <ResponsiveContainer>
        <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 12, left: 0, bottom: 0 }} barGap={2} barCategoryGap="28%">
          <CartesianGrid stroke="hsl(var(--border))" horizontal={false} />
          <XAxis type="number" tickFormatter={(v) => formatINRShort(v)} {...axis} />
          <YAxis type="category" dataKey="name" {...axis} width={110} tick={{ fontSize: 11, fill: "hsl(var(--foreground))" }} />
          <Tooltip
            cursor={{ fill: "hsl(var(--muted))" }}
            content={({ active, payload, label }) => {
              if (!active || !payload?.length) return null;
              const d = payload[0].payload as { budget: number; actual: number };
              const diff = d.budget - d.actual;
              return (
                <TooltipBox
                  title={String(label)}
                  rows={[
                    { label: "Budget", value: formatINR(d.budget), color: SERIES[0] },
                    { label: "Actual", value: formatINR(d.actual), color: SERIES[1] },
                    { label: diff >= 0 ? "Remaining" : "Over budget ⚠", value: formatINR(Math.abs(diff)) },
                  ]}
                />
              );
            }}
          />
          <Legend iconType="square" iconSize={10} wrapperStyle={{ fontSize: 12 }} formatter={(v) => <span className="text-foreground">{v}</span>} />
          <Bar dataKey="budget" name="Budget" fill={SERIES[0]} radius={[0, 4, 4, 0]} maxBarSize={14} isAnimationActive={false} />
          <Bar dataKey="actual" name="Actual" fill={SERIES[1]} radius={[0, 4, 4, 0]} maxBarSize={14} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

const COST_LABELS: Record<string, string> = { material: "Material", labour: "Labour", service: "Service", other: "Other" };

export function MaterialLabour({ totals, monthly }: { totals: { cost_type: string; spent: number }[]; monthly: { month: string; material: number; labour: number; spent: number }[] }) {
  const sum = totals.reduce((a, t) => a + t.spent, 0);
  if (!sum) return <NoData />;
  const order = ["material", "labour", "service", "other"];
  const sorted = order.map((k) => ({ key: k, spent: totals.find((t) => t.cost_type === k)?.spent ?? 0 })).filter((t) => t.spent > 0);
  const data = monthly.map((m) => ({ month: m.month, material: m.material, labour: m.labour, other: m.spent - m.material - m.labour }));
  return (
    <div className="space-y-4">
      <div>
        <div className="flex h-3 w-full gap-[2px] overflow-hidden rounded-full">
          {sorted.map((t) => (
            <div key={t.key} style={{ width: `${(t.spent / sum) * 100}%`, background: SERIES[order.indexOf(t.key)] }} title={COST_LABELS[t.key]} />
          ))}
        </div>
        <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
          {sorted.map((t) => (
            <div key={t.key} className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: SERIES[order.indexOf(t.key)] }} />
              <span className="text-muted-foreground">{COST_LABELS[t.key]}</span>
              <span className="ml-auto font-medium tabular sm:ml-1">{Math.round((t.spent / sum) * 100)}%</span>
            </div>
          ))}
        </div>
      </div>
      {data.length > 1 && (
        <div className="h-[180px]">
          <ResponsiveContainer>
            <BarChart data={data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
              <CartesianGrid {...grid} />
              <XAxis dataKey="month" tickFormatter={(m) => formatMonth(m).replace(" 20", " '")} {...axis} minTickGap={8} />
              <YAxis tickFormatter={(v) => formatINRShort(v)} {...axis} width={58} />
              <Tooltip
                cursor={{ fill: "hsl(var(--muted))" }}
                content={({ active, payload, label }) =>
                  active && payload?.length ? (
                    <TooltipBox
                      title={formatMonth(String(label), true)}
                      rows={payload.map((p) => ({ label: String(p.name), value: formatINR(p.value as number), color: p.color as string }))}
                    />
                  ) : null
                }
              />
              <Bar dataKey="material" name="Material" stackId="a" fill={SERIES[0]} isAnimationActive={false} maxBarSize={36} />
              <Bar dataKey="labour" name="Labour" stackId="a" fill={SERIES[1]} isAnimationActive={false} maxBarSize={36} />
              <Bar dataKey="other" name="Service & other" stackId="a" fill={SERIES[2]} radius={[4, 4, 0, 0]} isAnimationActive={false} maxBarSize={36} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
