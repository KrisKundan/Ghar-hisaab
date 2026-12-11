"use client";
import * as React from "react";
import Link from "next/link";
import useSWR from "swr";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Package, TrendingDown, TrendingUp } from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Spinner, EmptyState } from "@/components/ui/misc";
import { PageHeader, Money } from "@/components/common";
import { SERIES } from "@/components/charts";
import { formatINR, formatINRShort, formatQuantity } from "@/lib/money";
import { formatDate } from "@/lib/dates";
import { cn } from "@/lib/utils";

type Item = { key: string; title: string; unit: string; purchases: number; qty: number; amount: number; min_rate: number; max_rate: number; last_date: string };
type Hist = { id: number; date: string; title: string; quantity_milli: number; unit: string; unit_price_paise: number; amount_paise: number; supplier_name: string | null };
type BySup = { supplier_name: string; purchases: number; qty: number; amount: number; min_rate: number; max_rate: number; avg_rate: number; last_date: string };

export default function MaterialsPage() {
  const [sel, setSel] = React.useState<string | null>(null);
  const { data } = useSWR<{ items: Item[]; history: Hist[]; bySupplier: BySup[] }>(`/api/materials${sel ? `?item=${encodeURIComponent(sel)}` : ""}`);
  React.useEffect(() => {
    if (!sel && data?.items.length) setSel(data.items[0].key);
  }, [data, sel]);
  const item = data?.items.find((i) => i.key === sel);

  return (
    <>
      <PageHeader title="Material prices" description="Purchase history, price trends and supplier comparison for items bought by quantity and rate." />
      {!data ? (
        <Spinner />
      ) : data.items.length === 0 ? (
        <EmptyState icon={Package} title="No material purchases with quantity and rate yet" description="When you record items like “OPC Cement – 50 bag × ₹410”, their prices are tracked here so you can compare suppliers and spot increases." />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
          <Card className="max-h-[75vh] overflow-y-auto p-2">
            {data.items.map((i) => {
              const change = i.max_rate !== i.min_rate;
              return (
                <button key={i.key} onClick={() => setSel(i.key)} className={cn("block w-full rounded-md px-3 py-2 text-left", sel === i.key ? "bg-primary/10" : "hover:bg-accent")}>
                  <p className={cn("truncate text-sm font-medium", sel === i.key && "text-primary")}>{i.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatQuantity(i.qty)} {i.unit} · {i.purchases} purchase{i.purchases === 1 ? "" : "s"} · <Money paise={i.amount} compact />
                  </p>
                  <p className="text-xs text-muted-foreground">{change ? `${formatINR(i.min_rate, { compact: true })} – ${formatINR(i.max_rate, { compact: true })} per ${i.unit}` : `${formatINR(i.min_rate, { compact: true })} per ${i.unit}`}</p>
                </button>
              );
            })}
          </Card>
          {item && (
            <div className="space-y-4">
              <Card>
                <CardHeader title={`${item.title} – price per ${item.unit}`} description={`Average ${formatINR(Math.round((item.amount * 1000) / item.qty))} per ${item.unit} over ${item.purchases} purchase(s)`} />
                <CardContent>
                  {data.history.length < 2 ? (
                    <p className="py-8 text-center text-sm text-muted-foreground">Need at least two purchases to show a trend.</p>
                  ) : (
                    <div className="h-[240px]">
                      <ResponsiveContainer>
                        <LineChart data={data.history} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                          <CartesianGrid stroke="hsl(var(--border))" vertical={false} />
                          <XAxis dataKey="date" tickFormatter={(d) => formatDate(d).slice(0, 5)} stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} />
                          <YAxis tickFormatter={(v) => formatINRShort(v)} stroke="hsl(var(--muted-foreground))" fontSize={11} tickLine={false} axisLine={false} width={56} domain={["auto", "auto"]} />
                          <Tooltip
                            content={({ active, payload }) => {
                              if (!active || !payload?.[0]) return null;
                              const h = payload[0].payload as Hist;
                              return (
                                <div className="rounded-md border bg-popover px-3 py-2 text-xs shadow-md">
                                  <p className="font-medium">{formatDate(h.date)}</p>
                                  <p>{formatINR(h.unit_price_paise)} per {h.unit}</p>
                                  <p className="text-muted-foreground">{formatQuantity(h.quantity_milli)} {h.unit} · {h.supplier_name ?? "no supplier"}</p>
                                </div>
                              );
                            }}
                          />
                          <Line type="monotone" dataKey="unit_price_paise" stroke={SERIES[0]} strokeWidth={2} dot={{ r: 4, fill: SERIES[0], strokeWidth: 2, stroke: "hsl(var(--card))" }} isAnimationActive={false} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </CardContent>
              </Card>
              <Card>
                <CardHeader title="Supplier comparison" description="Average rate is total spent ÷ total quantity (cheapest first)" />
                <CardContent className="overflow-x-auto">
                  <table className="w-full min-w-[520px] text-sm">
                    <thead className="text-xs text-muted-foreground">
                      <tr className="border-b"><th className="py-2 text-left font-medium">Supplier</th><th className="py-2 text-right font-medium">Bought</th><th className="py-2 text-right font-medium">Avg rate</th><th className="py-2 text-right font-medium">Lowest</th><th className="py-2 text-right font-medium">Highest</th><th className="py-2 text-right font-medium">Last</th></tr>
                    </thead>
                    <tbody>
                      {data.bySupplier.map((s, i) => (
                        <tr key={s.supplier_name} className="border-b last:border-0">
                          <td className="py-2 font-medium">{s.supplier_name} {i === 0 && data.bySupplier.length > 1 && <span className="ml-1 inline-flex items-center gap-0.5 text-xs text-success"><TrendingDown className="h-3 w-3" />cheapest</span>}</td>
                          <td className="py-2 text-right">{formatQuantity(s.qty)} {item.unit}</td>
                          <td className="py-2 text-right font-semibold"><Money paise={s.avg_rate} /></td>
                          <td className="py-2 text-right"><Money paise={s.min_rate} /></td>
                          <td className="py-2 text-right"><Money paise={s.max_rate} /></td>
                          <td className="py-2 text-right text-muted-foreground">{formatDate(s.last_date)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </CardContent>
              </Card>
              <Card>
                <CardHeader title="Purchase history" />
                <CardContent className="px-0 sm:px-0">
                  <ul className="divide-y">
                    {[...data.history].reverse().map((h, i, arr) => {
                      const prev = arr[i + 1];
                      const up = prev && h.unit_price_paise > prev.unit_price_paise;
                      const down = prev && h.unit_price_paise < prev.unit_price_paise;
                      return (
                        <li key={h.id}>
                          <Link href={`/expenses/view?id=${h.id}`} className="flex items-center gap-3 px-4 py-2 hover:bg-accent/40 sm:px-5">
                            <span className="w-24 text-sm tabular">{formatDate(h.date)}</span>
                            <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{formatQuantity(h.quantity_milli)} {h.unit} · {h.supplier_name ?? "—"}</span>
                            <span className="flex items-center gap-1 text-sm font-medium">
                              {up && <TrendingUp className="h-3.5 w-3.5 text-danger" aria-label="Price up" />}
                              {down && <TrendingDown className="h-3.5 w-3.5 text-success" aria-label="Price down" />}
                              {formatINR(h.unit_price_paise)}/{h.unit}
                            </span>
                            <Money paise={h.amount_paise} className="w-28 text-right text-sm" />
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </CardContent>
              </Card>
            </div>
          )}
        </div>
      )}
    </>
  );
}
