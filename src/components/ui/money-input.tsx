"use client";
import * as React from "react";
import { cn } from "@/lib/utils";
import { formatINR, parseINR } from "@/lib/money";

/** Rupee amount field. Value is the raw text; parse with parseINR(). Formats with Indian grouping on blur. */
export const MoneyInput = React.forwardRef<HTMLInputElement, Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange" | "value"> & { value: string; onValueChange: (v: string) => void; invalid?: boolean }>(
  ({ className, value, onValueChange, invalid, onBlur, ...props }, ref) => (
    <div className={cn("relative flex items-center", className)}>
      <span className="pointer-events-none absolute left-3 text-sm text-muted-foreground">₹</span>
      <input
        ref={ref}
        inputMode="decimal"
        autoComplete="off"
        value={value}
        onChange={(e) => onValueChange(e.target.value.replace(/[^\d.,]/g, ""))}
        onBlur={(e) => {
          const p = parseINR(value);
          if (p !== null && !Number.isNaN(p)) onValueChange(formatINR(p, { symbol: false, compact: true }));
          onBlur?.(e);
        }}
        className={cn(
          "flex h-9 w-full rounded-md border border-input bg-card py-1 pl-7 pr-3 text-right text-base shadow-sm tabular placeholder:text-muted-foreground/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:border-ring disabled:opacity-50 sm:text-sm",
          invalid && "border-danger focus-visible:ring-danger/30",
        )}
        {...props}
      />
    </div>
  ),
);
MoneyInput.displayName = "MoneyInput";
