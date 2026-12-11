"use client";
import * as React from "react";
import { CalendarRange, CheckCircle2, CircleAlert, Clock } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatINR, PAYMENT_STATUS_LABEL, type PaymentStatus } from "@/lib/money";
import { addDays, endOfMonth, formatDate, startOfMonth, startOfWeek, todayISO } from "@/lib/dates";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { DateInput } from "@/components/ui/date-input";
import { Combobox } from "@/components/ui/combobox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { useCategoryOptions } from "@/lib/hooks";

export function PageHeader({ title, description, actions, className }: { title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between", className)}>
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight sm:text-[22px]">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="no-print flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Money({ paise, className, compact, muted }: { paise: number | null | undefined; className?: string; compact?: boolean; muted?: boolean }) {
  return <span className={cn("tabular whitespace-nowrap", muted && "text-muted-foreground", className)}>{formatINR(paise, { compact })}</span>;
}

export function StatusBadge({ status }: { status: PaymentStatus }) {
  const v = status === "paid" ? "success" : status === "partial" ? "warning" : "danger";
  const Icon = status === "paid" ? CheckCircle2 : status === "partial" ? Clock : CircleAlert;
  return (
    <Badge variant={v}>
      <Icon className="h-3 w-3" />
      {PAYMENT_STATUS_LABEL[status]}
    </Badge>
  );
}

export function StatCard({ label, value, sub, tone, icon: Icon, className }: {
  label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: "success" | "warning" | "danger" | "info"; icon?: React.ComponentType<{ className?: string }>; className?: string;
}) {
  const toneCls = tone ? { success: "text-success", warning: "text-warning", danger: "text-danger", info: "text-info" }[tone] : "";
  return (
    <Card className={cn("p-4", className)}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        {Icon && <Icon className="h-4 w-4 text-muted-foreground/70" />}
      </div>
      <p className={cn("mt-1.5 text-lg font-semibold tabular tracking-tight sm:text-xl", toneCls)}>{value}</p>
      {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
    </Card>
  );
}

export type Range = { from: string | null; to: string | null };

export function rangePresets() {
  const t = todayISO();
  const lmEnd = addDays(startOfMonth(t), -1);
  const y = t.slice(0, 4);
  return [
    { key: "all", label: "All time", from: null, to: null },
    { key: "today", label: "Today", from: t, to: t },
    { key: "week", label: "This week", from: startOfWeek(t), to: t },
    { key: "month", label: "This month", from: startOfMonth(t), to: endOfMonth(t) },
    { key: "lastmonth", label: "Last month", from: startOfMonth(lmEnd), to: lmEnd },
    { key: "30", label: "Last 30 days", from: addDays(t, -29), to: t },
    { key: "90", label: "Last 90 days", from: addDays(t, -89), to: t },
    { key: "year", label: "This year", from: `${y}-01-01`, to: `${y}-12-31` },
  ] as const;
}

export function DateRangeFilter({ value, onChange, className }: { value: Range; onChange: (r: Range) => void; className?: string }) {
  const [open, setOpen] = React.useState(false);
  const presets = rangePresets();
  const active = presets.find((p) => p.from === value.from && p.to === value.to);
  const label = active ? active.label : `${value.from ? formatDate(value.from) : "…"} – ${value.to ? formatDate(value.to) : "…"}`;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" className={cn("justify-start font-normal", className)}>
          <CalendarRange className="text-muted-foreground" />
          <span className="truncate">{label}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[300px]" align="start">
        <div className="grid grid-cols-2 gap-1.5">
          {presets.map((p) => (
            <button
              key={p.key}
              onClick={() => (onChange({ from: p.from, to: p.to }), setOpen(false))}
              className={cn("rounded-md border px-2 py-1.5 text-left text-xs", active?.key === p.key ? "border-primary bg-primary/10 text-primary" : "hover:bg-accent")}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="mt-3 border-t pt-3">
          <p className="mb-2 text-xs font-medium text-muted-foreground">Custom range</p>
          <div className="grid grid-cols-2 gap-2">
            <DateInput value={value.from} onChange={(v) => onChange({ ...value, from: v })} placeholder="From" clearable />
            <DateInput value={value.to} onChange={(v) => onChange({ ...value, to: v })} placeholder="To" clearable />
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function SectionFilter({ value, onChange, className, placeholder = "All sections" }: { value: string | null; onChange: (v: string | null) => void; className?: string; placeholder?: string }) {
  const options = useCategoryOptions();
  return <Combobox options={options} value={value} onChange={onChange} placeholder={placeholder} searchPlaceholder="Search sections…" clearable className={className} />;
}

/** URL-synced state so filters survive refresh and can be shared/bookmarked. */
export function useUrlState(keys: string[]) {
  const [state, setState] = React.useState<Record<string, string | null>>(() => Object.fromEntries(keys.map((k) => [k, null])));
  const [ready, setReady] = React.useState(false);
  React.useEffect(() => {
    const sp = new URLSearchParams(location.search);
    setState(Object.fromEntries(keys.map((k) => [k, sp.get(k)])));
    setReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const update = React.useCallback((patch: Record<string, string | null>) => {
    setState((s) => {
      const next = { ...s, ...patch };
      const sp = new URLSearchParams(location.search);
      for (const [k, v] of Object.entries(patch)) {
        if (v === null || v === "") sp.delete(k);
        else sp.set(k, v);
      }
      const q = sp.toString();
      history.replaceState(null, "", location.pathname + (q ? `?${q}` : ""));
      return next;
    });
  }, []);
  return [state, update, ready] as const;
}
