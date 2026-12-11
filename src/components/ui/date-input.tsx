"use client";
import * as React from "react";
import { DayPicker } from "react-day-picker";
import { enGB } from "date-fns/locale";
import { CalendarDays } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";
import { cn } from "@/lib/utils";
import { addDays, formatDate, parseDateInput, todayISO } from "@/lib/dates";

function isoToDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}
function dateToIso(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** DD/MM/YYYY date field with a calendar. `value` and `onChange` use ISO (YYYY-MM-DD) or null. */
export function DateInput({ value, onChange, id, placeholder = "DD/MM/YYYY", className, quick = false, clearable = false, invalid }: {
  value: string | null; onChange: (iso: string | null) => void; id?: string; placeholder?: string; className?: string; quick?: boolean; clearable?: boolean; invalid?: boolean;
}) {
  const [text, setText] = React.useState(value ? formatDate(value) : "");
  const [open, setOpen] = React.useState(false);
  const [bad, setBad] = React.useState(false);
  React.useEffect(() => {
    setText(value ? formatDate(value) : "");
    setBad(false);
  }, [value]);

  const commit = () => {
    if (!text.trim()) {
      setBad(false);
      if (value !== null) onChange(null);
      return;
    }
    const iso = parseDateInput(text);
    if (iso) {
      setBad(false);
      setText(formatDate(iso));
      if (iso !== value) onChange(iso);
    } else setBad(true);
  };

  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="relative flex items-center">
        <input
          id={id}
          value={text}
          placeholder={placeholder}
          inputMode="numeric"
          autoComplete="off"
          onChange={(e) => {
            let v = e.target.value.replace(/[^\d/.-]/g, "");
            // auto-insert slashes while typing digits: 05032026 → 05/03/2026
            if (/^\d{3,8}$/.test(v)) v = v.replace(/^(\d{2})(\d{1,2})?(\d{1,4})?$/, (_, a, b, c) => [a, b, c].filter(Boolean).join("/"));
            setText(v);
          }}
          onBlur={commit}
          onKeyDown={(e) => e.key === "Enter" && commit()}
          className={cn(
            "flex h-9 w-full rounded-md border border-input bg-card px-3 py-1 pr-9 text-base shadow-sm tabular placeholder:text-muted-foreground/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 sm:text-sm",
            (bad || invalid) && "border-danger",
          )}
        />
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button type="button" className="absolute right-1 rounded p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground" aria-label="Open calendar">
              <CalendarDays className="h-4 w-4" />
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-auto p-2">
            <DayPicker
              mode="single"
              locale={enGB}
              weekStartsOn={1}
              captionLayout="dropdown"
              startMonth={new Date(2000, 0)}
              endMonth={new Date(new Date().getFullYear() + 5, 11)}
              selected={value ? isoToDate(value) : undefined}
              defaultMonth={value ? isoToDate(value) : undefined}
              onSelect={(d) => {
                if (d) onChange(dateToIso(d));
                setOpen(false);
              }}
            />
            {clearable && (
              <button type="button" className="mt-1 w-full rounded py-1 text-xs text-muted-foreground hover:bg-accent" onClick={() => (onChange(null), setOpen(false))}>
                Clear date
              </button>
            )}
          </PopoverContent>
        </Popover>
      </div>
      {bad && <p className="text-xs text-danger">Use DD/MM/YYYY, e.g. 05/03/2026</p>}
      {quick && (
        <div className="flex gap-1.5">
          {[
            ["Today", todayISO()],
            ["Yesterday", addDays(todayISO(), -1)],
          ].map(([l, iso]) => (
            <button
              key={l}
              type="button"
              onClick={() => onChange(iso)}
              className={cn("rounded-full border px-2.5 py-0.5 text-xs", value === iso ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground hover:bg-accent")}
            >
              {l}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
