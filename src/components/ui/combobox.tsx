"use client";
import * as React from "react";
import { Command } from "cmdk";
import { Check, ChevronsUpDown, Plus, Search, X } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";
import { cn } from "@/lib/utils";

export type ComboOption = { value: string; label: string; hint?: string; keywords?: string[]; group?: string; indent?: number };

/** Searchable dropdown. Optionally lets the user create a new option from what they typed. */
export function Combobox({
  options, value, onChange, placeholder = "Select…", searchPlaceholder = "Search…", emptyText = "Nothing found", className, onCreate, createLabel = "Add", clearable, id, invalid, triggerClassName, disabled,
}: {
  options: ComboOption[]; value: string | null; onChange: (v: string | null) => void; placeholder?: string; searchPlaceholder?: string; emptyText?: string; className?: string;
  onCreate?: (text: string) => void | Promise<void>; createLabel?: string; clearable?: boolean; id?: string; invalid?: boolean; triggerClassName?: string; disabled?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const [q, setQ] = React.useState("");
  const selected = options.find((o) => o.value === value);
  const groups = React.useMemo(() => {
    const m = new Map<string, ComboOption[]>();
    for (const o of options) {
      const g = o.group ?? "";
      if (!m.has(g)) m.set(g, []);
      m.get(g)!.push(o);
    }
    return [...m.entries()];
  }, [options]);
  const exact = options.some((o) => o.label.toLowerCase() === q.trim().toLowerCase());

  return (
    <Popover open={open} onOpenChange={(o) => (setOpen(o), !o && setQ(""))}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          className={cn(
            "flex h-9 w-full items-center justify-between gap-2 rounded-md border border-input bg-card px-3 text-left text-base shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50 sm:text-sm",
            invalid && "border-danger",
            triggerClassName,
            className,
          )}
        >
          <span className={cn("truncate", !selected && "text-muted-foreground/70")}>{selected ? selected.label : placeholder}</span>
          <span className="flex shrink-0 items-center gap-1">
            {clearable && selected && (
              <span
                role="button"
                aria-label="Clear"
                className="rounded p-0.5 text-muted-foreground hover:bg-accent"
                onPointerDown={(e) => (e.preventDefault(), e.stopPropagation(), onChange(null))}
              >
                <X className="h-3.5 w-3.5" />
              </span>
            )}
            <ChevronsUpDown className="h-3.5 w-3.5 text-muted-foreground" />
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] min-w-[260px] p-0" align="start">
        <Command
          filter={(val, search, keywords) => {
            const hay = (val + " " + (keywords ?? []).join(" ")).toLowerCase();
            return search
              .toLowerCase()
              .split(/\s+/)
              .filter(Boolean)
              .every((w) => hay.includes(w))
              ? 1
              : 0;
          }}
        >
          <div className="flex items-center gap-2 border-b px-3">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
            <Command.Input value={q} onValueChange={setQ} placeholder={searchPlaceholder} className="h-10 w-full bg-transparent text-base outline-none placeholder:text-muted-foreground sm:text-sm" />
          </div>
          <Command.List className="max-h-72 overflow-y-auto p-1 scrollbar-thin">
            <Command.Empty className="px-3 py-4 text-center text-sm text-muted-foreground">{onCreate && q.trim() ? "" : emptyText}</Command.Empty>
            {groups.map(([g, opts]) => (
              <Command.Group key={g} heading={g || undefined} className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wide [&_[cmdk-group-heading]]:text-muted-foreground">
                {opts.map((o) => (
                  <Command.Item
                    key={g + o.value}
                    value={`${o.label} ${o.value}`}
                    keywords={o.keywords}
                    onSelect={() => {
                      onChange(o.value);
                      setOpen(false);
                      setQ("");
                    }}
                    className="flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm aria-selected:bg-accent"
                    style={o.indent ? { paddingLeft: 8 + o.indent * 14 } : undefined}
                  >
                    <Check className={cn("h-3.5 w-3.5 shrink-0", o.value === value ? "opacity-100 text-primary" : "opacity-0")} />
                    <span className="min-w-0 flex-1 truncate">{o.label}</span>
                    {o.hint && <span className="shrink-0 text-xs text-muted-foreground">{o.hint}</span>}
                  </Command.Item>
                ))}
              </Command.Group>
            ))}
            {onCreate && q.trim() && !exact && (
              <Command.Item
                value={`__create__ ${q}`}
                onSelect={async () => {
                  await onCreate(q.trim());
                  setOpen(false);
                  setQ("");
                }}
                className="flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm text-primary aria-selected:bg-accent"
              >
                <Plus className="h-3.5 w-3.5" /> {createLabel} “{q.trim()}”
              </Command.Item>
            )}
          </Command.List>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
