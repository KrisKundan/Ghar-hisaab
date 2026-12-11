"use client";
import * as React from "react";
import Link from "next/link";
import useSWR from "swr";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/misc";
import { PageHeader, Money, StatusBadge } from "@/components/common";
import { formatINR, formatINRShort } from "@/lib/money";
import { addDays, dayOfWeek, formatDate, formatMonth, todayISO } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { ExpenseRowClient } from "@/lib/types";

type Cal = { month: string; from: string; to: string; days: { date: string; spent: number; count: number }[]; payments: { date: string; paid: number }[] };

function shiftMonth(ym: string, n: number) {
  let [y, m] = ym.split("-").map(Number);
  m += n;
  while (m > 12) (m -= 12, y++);
  while (m < 1) (m += 12, y--);
  return `${y}-${String(m).padStart(2, "0")}`;
}

export default function CalendarPage() {
  const today = todayISO();
  const [month, setMonth] = React.useState(today.slice(0, 7));
  const [day, setDay] = React.useState<string | null>(today);
  const { data } = useSWR<Cal>(`/api/calendar?month=${month}`);
  const { data: dayList } = useSWR<{ rows: ExpenseRowClient[] }>(day ? `/api/expenses?from=${day}&to=${day}&all=1` : null);
  const byDate = new Map((data?.days ?? []).map((d) => [d.date, d]));
  const paidBy = new Map((data?.payments ?? []).map((d) => [d.date, d.paid]));
  const max = Math.max(1, ...(data?.days ?? []).map((d) => d.spent));
  const monthTotal = (data?.days ?? []).reduce((a, d) => a + d.spent, 0);
  const first = `${month}-01`;
  const lead = dayOfWeek(first);
  const cells: (string | null)[] = [...Array(lead).fill(null)];
  if (data) for (let d = first; d <= data.to; d = addDays(d, 1)) cells.push(d);

  return (
    <>
      <PageHeader title="Expense calendar" description="Daily construction spending. Darker days cost more. Tap a day for its expenses." />
      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <Card className="p-3 sm:p-4">
          <div className="mb-3 flex items-center justify-between">
            <Button variant="ghost" size="sm" onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft /> </Button>
            <div className="text-center">
              <p className="font-semibold">{formatMonth(month, true)}</p>
              <p className="text-xs text-muted-foreground">{formatINR(monthTotal)} spent</p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setMonth(shiftMonth(month, 1))}> <ChevronRight /></Button>
          </div>
          {!data ? (
            <Spinner />
          ) : (
            <div className="grid grid-cols-7 gap-1 text-center">
              {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="py-1 text-[11px] font-medium text-muted-foreground">{d}</div>)}
              {cells.map((d, i) => {
                if (!d) return <div key={i} />;
                const v = byDate.get(d);
                const intensity = v ? 0.12 + 0.6 * (v.spent / max) : 0;
                return (
                  <button
                    key={d}
                    onClick={() => setDay(d)}
                    className={cn("flex aspect-square flex-col items-center justify-start rounded-md border p-1 text-left transition-colors sm:aspect-[4/3]", day === d && "ring-2 ring-primary", d === today && "border-primary")}
                    style={v ? { background: `color-mix(in srgb, var(--series-1) ${Math.round(intensity * 100)}%, transparent)` } : undefined}
                  >
                    <span className="self-start text-[11px] font-medium">{Number(d.slice(8))}</span>
                    {v && <span className="mt-auto w-full truncate text-center text-[10px] font-semibold tabular sm:text-[11px]">{formatINRShort(v.spent)}</span>}
                    {!v && paidBy.get(d) ? <span className="mt-auto text-[9px] text-success">paid</span> : null}
                  </button>
                );
              })}
            </div>
          )}
        </Card>
        <Card className="p-4">
          <p className="font-semibold">{day ? formatDate(day) : "Pick a day"}</p>
          {day && (
            <p className="mb-3 text-xs text-muted-foreground">
              {formatINR(byDate.get(day)?.spent ?? 0)} in bills · {formatINR(paidBy.get(day) ?? 0)} paid out
            </p>
          )}
          {!dayList ? (
            day && <Spinner />
          ) : dayList.rows.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No expenses on this day.</p>
          ) : (
            <ul className="divide-y">
              {dayList.rows.map((e) => (
                <li key={e.id}>
                  <Link href={`/expenses/view?id=${e.id}`} className="flex items-center gap-2 py-2 hover:text-primary">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{e.title}</p>
                      <p className="truncate text-xs text-muted-foreground">{e.category_path}</p>
                    </div>
                    <div className="text-right">
                      <Money paise={e.amount_paise} className="text-sm font-semibold" />
                      <div><StatusBadge status={e.status} /></div>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
