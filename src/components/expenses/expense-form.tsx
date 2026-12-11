"use client";
import * as React from "react";
import { toast } from "sonner";
import { Paperclip, ScanLine, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { MoneyInput } from "@/components/ui/money-input";
import { DateInput } from "@/components/ui/date-input";
import { Combobox } from "@/components/ui/combobox";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { useConfirm } from "@/components/ui/confirm";
import { StatusBadge, Money } from "@/components/common";
import { useCategoryOptions, useMeta, useSupplierOptions } from "@/lib/hooks";
import { api, ApiError, refreshAll } from "@/lib/client";
import { formatINR, formatQuantity, lineTotal, paiseToInput, parseINR, parseQuantity, paymentStatus } from "@/lib/money";
import { formatDate, todayISO } from "@/lib/dates";
import { COST_TYPES, PAYMENT_METHODS } from "@/lib/constants";
import { scanReceipt, type OcrResult } from "@/lib/ocr";
import type { ExpenseRowClient } from "@/lib/types";
import { formatBytes } from "@/lib/utils";

export type ExpensePreset = Partial<{ title: string; amount: string; category: string; date: string; description: string; supplier: string }>;

export function ExpenseForm({ initial, preset, onSaved, onCancel }: {
  initial?: ExpenseRowClient | null; preset?: ExpensePreset; onSaved: (id: number, again?: boolean) => void; onCancel?: () => void;
}) {
  const editing = !!initial;
  const confirm = useConfirm();
  const { data: meta } = useMeta();
  const catOptions = useCategoryOptions({ withFavourites: true });
  const supplierOptions = useSupplierOptions();
  const fileRef = React.useRef<HTMLInputElement>(null);
  const scanRef = React.useRef<HTMLInputElement>(null);

  const [f, setF] = React.useState(() => ({
    title: initial?.title ?? preset?.title ?? "",
    category: initial ? String(initial.category_id) : preset?.category ?? null,
    date: initial?.date ?? preset?.date ?? todayISO(),
    quantity: initial?.quantity_milli != null ? formatQuantity(initial.quantity_milli).replace(/,/g, "") : "",
    unit: initial?.unit ?? "",
    rate: initial?.unit_price_paise != null ? paiseToInput(initial.unit_price_paise) : "",
    amount: initial ? paiseToInput(initial.amount_paise) : preset?.amount ?? "",
    paid: "",
    method: "cash",
    reference: "",
    supplier: initial?.supplier_id ? String(initial.supplier_id) : preset?.supplier ?? null,
    cost_type: initial?.cost_type ?? "",
    due_date: initial?.due_date ?? null,
    description: initial?.description ?? preset?.description ?? "",
    remarks: initial?.remarks ?? "",
    tags: initial?.tags ?? ([] as string[]),
  }));
  const [tagText, setTagText] = React.useState("");
  const [files, setFiles] = React.useState<File[]>([]);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);
  const [scan, setScan] = React.useState<{ busy: boolean; progress: number; result?: OcrResult; file?: File }>({ busy: false, progress: 0 });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }));

  const qty = parseQuantity(f.quantity);
  const rate = parseINR(f.rate);
  const computed = qty !== null && !Number.isNaN(qty) && rate !== null && !Number.isNaN(rate) ? lineTotal(qty, rate) : null;
  const amountPaise = computed ?? parseINR(f.amount);
  const paidPaise = editing ? initial!.paid : parseINR(f.paid) ?? 0;
  const validAmount = amountPaise !== null && !Number.isNaN(amountPaise);
  const remaining = validAmount ? amountPaise - (Number.isNaN(paidPaise) ? 0 : paidPaise) : null;
  const status = validAmount && !Number.isNaN(paidPaise) ? paymentStatus(amountPaise, paidPaise) : null;

  React.useEffect(() => {
    if (computed !== null) setF((s) => ({ ...s, amount: formatINR(computed, { symbol: false, compact: true }) }));
  }, [computed]);

  const onTitleBlur = () => {
    const known = meta?.titles.find((x) => x.title.toLowerCase() === f.title.trim().toLowerCase());
    if (!known || editing) return;
    setF((s) => ({
      ...s,
      category: s.category ?? String(known.category_id),
      unit: s.unit || known.unit || "",
      rate: s.rate || (known.unit_price_paise != null ? paiseToInput(known.unit_price_paise) : ""),
      supplier: s.supplier ?? (known.supplier_id ? String(known.supplier_id) : null),
    }));
  };

  const addTag = (t: string) => {
    const v = t.trim().replace(/,$/, "");
    if (v && !f.tags.some((x) => x.toLowerCase() === v.toLowerCase())) set("tags", [...f.tags, v]);
    setTagText("");
  };

  const validate = () => {
    const e: Record<string, string> = {};
    if (!f.title.trim()) e.title = "Expense name is required";
    if (!f.category) e.category = "Choose a section";
    if (!f.date) e.date = "Date is required";
    if (f.quantity && (qty === null || Number.isNaN(qty))) e.quantity = "Invalid quantity";
    if (f.rate && (rate === null || Number.isNaN(rate))) e.rate = "Invalid price";
    if (!validAmount) e.amount = f.amount ? "Invalid amount" : "Enter the total, or quantity and price per unit";
    if (!editing && f.paid) {
      if (Number.isNaN(paidPaise)) e.paid = "Invalid amount";
      else if (validAmount && paidPaise > amountPaise) e.paid = "Paid can’t be more than the total";
    }
    if (editing && validAmount && amountPaise < initial!.paid) e.amount = `Already paid ${formatINR(initial!.paid)} — total can’t be lower`;
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = async (again = false, force = false) => {
    if (!validate()) {
      toast.error("Please fix the highlighted fields");
      return;
    }
    setSaving(true);
    const payload = {
      title: f.title.trim(),
      category_id: Number(f.category),
      date: f.date,
      quantity_milli: f.quantity ? qty : null,
      unit: f.unit.trim() || null,
      unit_price_paise: f.rate ? rate : null,
      amount_paise: amountPaise,
      supplier_id: f.supplier ? Number(f.supplier) : null,
      cost_type: f.cost_type || null,
      due_date: f.due_date,
      description: f.description.trim() || null,
      remarks: f.remarks.trim() || null,
      tags: [...f.tags, ...(tagText.trim() ? [tagText.trim()] : [])],
      force,
    };
    try {
      let id: number;
      if (editing) {
        await api("PATCH", `/api/expenses/${initial!.id}`, payload);
        id = initial!.id;
      } else {
        id = (
          await api<{ id: number }>("POST", "/api/expenses", {
            ...payload,
            initial_payment: paidPaise > 0 ? { amount_paise: paidPaise, method: f.method, reference: f.reference.trim() || null, date: f.date } : null,
          })
        ).id;
      }
      if (files.length) {
        const fd = new FormData();
        fd.set("expense_id", String(id));
        files.forEach((x) => fd.append("files", x));
        try {
          await api("POST", "/api/attachments", fd);
        } catch (e) {
          toast.error(`Saved, but receipts failed to upload: ${(e as Error).message}`);
        }
      }
      await refreshAll();
      toast.success(editing ? "Changes saved" : `Expense saved – ${formatINR(amountPaise)}`);
      onSaved(id, again);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && (e.data as { duplicate?: unknown })?.duplicate) {
        const ok = await confirm({ title: "Possible duplicate", description: `${e.message} Save anyway?`, confirmText: "Save anyway" });
        if (ok) return submit(again, true);
      } else toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const runScan = async (file: File) => {
    setScan({ busy: true, progress: 0, file });
    try {
      const r = await scanReceipt(file, (p) => setScan((s) => ({ ...s, progress: p })));
      setScan({ busy: false, progress: 1, result: r, file });
    } catch (e) {
      setScan({ busy: false, progress: 0 });
      toast.error(`Scan failed: ${(e as Error).message}`);
    }
  };
  const applyScan = (apply: { amount: boolean; date: boolean; supplier: boolean }) => {
    const r = scan.result!;
    if (apply.amount && r.amountPaise) setF((s) => ({ ...s, amount: formatINR(r.amountPaise!, { symbol: false, compact: true }), quantity: "", rate: "" }));
    if (apply.date && r.date) set("date", r.date);
    if (apply.supplier && r.supplier) {
      const match = meta?.suppliers.find((s) => s.name.toLowerCase() === r.supplier!.toLowerCase());
      if (match) set("supplier", String(match.id));
      else
        api<{ id: number }>("POST", "/api/suppliers", { name: r.supplier, kind: "supplier" }).then(async ({ id }) => {
          await refreshAll();
          set("supplier", String(id));
        });
    }
    if (scan.file && !files.includes(scan.file)) setFiles((fs) => [...fs, scan.file!]);
    setScan({ busy: false, progress: 0 });
    toast.success("Scanned details filled in — please check them before saving");
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit(false);
      }}
      className="space-y-4"
    >
      <Card className="p-4 sm:p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-sm font-semibold">Basic details</h2>
          {!editing && (
            <>
              <input ref={scanRef} type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && runScan(e.target.files[0])} />
              <Button type="button" variant="outline" size="sm" onClick={() => scanRef.current?.click()} loading={scan.busy}>
                <ScanLine /> {scan.busy ? `Reading bill… ${Math.round(scan.progress * 100)}%` : "Scan bill (beta)"}
              </Button>
            </>
          )}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Expense name" required htmlFor="ef-title" error={errors.title} className="sm:col-span-2">
            <Input id="ef-title" list="ef-titles" value={f.title} onChange={(e) => set("title", e.target.value)} onBlur={onTitleBlur} placeholder="e.g. OPC Cement 53 grade" autoComplete="off" />
            <datalist id="ef-titles">
              {(meta?.titles ?? []).slice(0, 100).map((t) => (
                <option key={t.title} value={t.title} />
              ))}
            </datalist>
          </Field>
          <Field label="Section / subsection" required error={errors.category}>
            <Combobox options={catOptions} value={f.category} onChange={(v) => set("category", v)} placeholder="Choose section" searchPlaceholder="Search sections…" invalid={!!errors.category} emptyText="No sections — create them on the Sections page" />
          </Field>
          <Field label="Date" required error={errors.date}>
            <DateInput value={f.date} onChange={(v) => set("date", v ?? "")} quick invalid={!!errors.date} />
          </Field>
        </div>
      </Card>

      <Card className="p-4 sm:p-5">
        <h2 className="mb-1 text-sm font-semibold">Amount</h2>
        <p className="mb-4 text-xs text-muted-foreground">Enter quantity × price per unit, or type the total directly.</p>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Field label="Quantity" htmlFor="ef-qty" error={errors.quantity}>
            <Input id="ef-qty" inputMode="decimal" value={f.quantity} onChange={(e) => set("quantity", e.target.value.replace(/[^\d.]/g, ""))} placeholder="e.g. 50" className="text-right tabular" />
          </Field>
          <Field label="Unit" htmlFor="ef-unit">
            <Input id="ef-unit" list="ef-units" value={f.unit} onChange={(e) => set("unit", e.target.value)} placeholder="bag, kg, cft…" />
            <datalist id="ef-units">
              {(meta?.units ?? []).map((u) => (
                <option key={u} value={u} />
              ))}
            </datalist>
          </Field>
          <Field label="Price per unit" htmlFor="ef-rate" error={errors.rate}>
            <MoneyInput id="ef-rate" value={f.rate} onValueChange={(v) => set("rate", v)} placeholder="0" />
          </Field>
          <Field label="Total amount" htmlFor="ef-amount" required error={errors.amount} hint={computed !== null ? "= quantity × price" : undefined}>
            <MoneyInput id="ef-amount" value={f.amount} onValueChange={(v) => set("amount", v)} placeholder="0" disabled={computed !== null} invalid={!!errors.amount} className="[&_input]:font-semibold" />
          </Field>
        </div>

        {!editing ? (
          <div className="mt-4 grid grid-cols-2 gap-4 border-t pt-4 sm:grid-cols-4">
            <Field label="Amount paid now" htmlFor="ef-paid" error={errors.paid}>
              <MoneyInput id="ef-paid" value={f.paid} onValueChange={(v) => set("paid", v)} placeholder="0" invalid={!!errors.paid} />
              {validAmount && amountPaise > 0 && (
                <button type="button" className="text-xs font-medium text-primary hover:underline" onClick={() => set("paid", formatINR(amountPaise, { symbol: false, compact: true }))}>
                  Paid in full
                </button>
              )}
            </Field>
            <Field label="Payment method">
              <NativeSelect value={f.method} onChange={(e) => set("method", e.target.value)}>
                {PAYMENT_METHODS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Transaction ref.">
              <Input value={f.reference} onChange={(e) => set("reference", e.target.value)} placeholder="UPI / cheque no." />
            </Field>
            <div className="space-y-1.5">
              <p className="text-sm font-medium">Remaining</p>
              <div className="flex h-9 items-center justify-between gap-2">
                <Money paise={remaining} className="font-semibold" />
                {status && <StatusBadge status={status} />}
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 border-t pt-4 text-sm">
            <span>
              Paid: <Money paise={initial!.paid} className="font-medium" />
            </span>
            <span>
              Remaining: <Money paise={remaining} className="font-medium" />
            </span>
            {status && <StatusBadge status={status} />}
            <span className="text-xs text-muted-foreground">Record payments from the expense page.</span>
          </div>
        )}
      </Card>

      <Card className="p-4 sm:p-5">
        <h2 className="mb-4 text-sm font-semibold">More details <span className="font-normal text-muted-foreground">(optional)</span></h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Supplier / contractor">
            <Combobox
              options={supplierOptions}
              value={f.supplier}
              onChange={(v) => set("supplier", v)}
              placeholder="Choose or type a new name"
              clearable
              onCreate={async (name) => {
                const { id } = await api<{ id: number }>("POST", "/api/suppliers", { name, kind: "supplier" });
                await refreshAll();
                set("supplier", String(id));
              }}
              createLabel="Add supplier"
            />
          </Field>
          <Field label="Cost type" hint="Used for material vs labour comparison">
            <NativeSelect value={f.cost_type} onChange={(e) => set("cost_type", e.target.value)}>
              <option value="">Automatic (from section)</option>
              {COST_TYPES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Payment due date">
            <DateInput value={f.due_date} onChange={(v) => set("due_date", v)} clearable />
          </Field>
          <Field label="Tags" hint="Press Enter or comma to add">
            <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-md border border-input bg-card px-2 py-1 shadow-sm focus-within:ring-2 focus-within:ring-ring/40">
              {f.tags.map((t) => (
                <span key={t} className="flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-xs">
                  {t}
                  <button type="button" onClick={() => set("tags", f.tags.filter((x) => x !== t))} aria-label={`Remove ${t}`}>
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
              <input
                list="ef-tags"
                value={tagText}
                onChange={(e) => (e.target.value.endsWith(",") ? addTag(e.target.value) : setTagText(e.target.value))}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && tagText.trim()) {
                    e.preventDefault();
                    addTag(tagText);
                  } else if (e.key === "Backspace" && !tagText && f.tags.length) set("tags", f.tags.slice(0, -1));
                }}
                onBlur={() => tagText.trim() && addTag(tagText)}
                className="min-w-[80px] flex-1 bg-transparent py-1 text-base outline-none sm:text-sm"
                placeholder={f.tags.length ? "" : "e.g. ground-floor, urgent"}
              />
              <datalist id="ef-tags">
                {(meta?.tags ?? []).map((t) => (
                  <option key={t.name} value={t.name} />
                ))}
              </datalist>
            </div>
          </Field>
          <Field label="Description" className="sm:col-span-2">
            <Textarea value={f.description} onChange={(e) => set("description", e.target.value)} rows={2} placeholder="What was bought or done" />
          </Field>
          <Field label="Remarks" className="sm:col-span-2">
            <Textarea value={f.remarks} onChange={(e) => set("remarks", e.target.value)} rows={2} placeholder="Any other notes" />
          </Field>
          {!editing && (
            <div className="space-y-2 sm:col-span-2">
              <p className="text-sm font-medium">Bills / receipts</p>
              <input ref={fileRef} type="file" accept="image/*,application/pdf" multiple className="hidden" onChange={(e) => setFiles((fs) => [...fs, ...Array.from(e.target.files ?? [])])} />
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
                  <Paperclip /> Attach photos or PDFs
                </Button>
                {files.map((x, i) => (
                  <span key={i} className="flex items-center gap-1 rounded-md border bg-muted/50 px-2 py-1 text-xs">
                    {x.name} <span className="text-muted-foreground">({formatBytes(x.size)})</span>
                    <button type="button" onClick={() => setFiles(files.filter((_, j) => j !== i))} aria-label="Remove file">
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </Card>

      <div className="sticky bottom-0 z-10 -mx-3 flex flex-col-reverse gap-2 border-t bg-background/95 px-3 py-3 backdrop-blur sm:static sm:mx-0 sm:flex-row sm:justify-end sm:border-0 sm:bg-transparent sm:p-0">
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
        {!editing && (
          <Button type="button" variant="outline" onClick={() => submit(true)} disabled={saving}>
            Save & add another
          </Button>
        )}
        <Button type="submit" loading={saving} className="sm:min-w-32">
          {editing ? "Save changes" : "Save expense"}
        </Button>
      </div>

      <ScanConfirm result={scan.result} onClose={() => setScan({ busy: false, progress: 0 })} onApply={applyScan} />
    </form>
  );
}

function ScanConfirm({ result, onClose, onApply }: { result?: OcrResult; onClose: () => void; onApply: (a: { amount: boolean; date: boolean; supplier: boolean }) => void }) {
  const [use, setUse] = React.useState({ amount: true, date: true, supplier: true });
  React.useEffect(() => setUse({ amount: !!result?.amountPaise, date: !!result?.date, supplier: !!result?.supplier }), [result]);
  if (!result) return null;
  const rows = [
    { k: "amount" as const, label: "Amount", value: result.amountPaise ? formatINR(result.amountPaise) : null },
    { k: "date" as const, label: "Date", value: result.date ? formatDate(result.date) : null },
    { k: "supplier" as const, label: "Supplier", value: result.supplier },
  ];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Check the scanned details" description="OCR can misread bills. Tick only what is correct — nothing is saved until you press Save.">
        <div className="space-y-2">
          {rows.map((r) => (
            <label key={r.k} className="flex items-center gap-3 rounded-md border p-3">
              <input type="checkbox" disabled={!r.value} checked={use[r.k] && !!r.value} onChange={(e) => setUse({ ...use, [r.k]: e.target.checked })} className="h-4 w-4" />
              <span className="w-20 text-sm text-muted-foreground">{r.label}</span>
              <span className="text-sm font-medium">{r.value ?? <span className="text-muted-foreground">Not found</span>}</span>
            </label>
          ))}
          <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer">Text read from the bill ({Math.round(result.confidence)}% confidence)</summary>
            <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap rounded bg-muted p-2">{result.text}</pre>
          </details>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Discard
          </Button>
          <Button onClick={() => onApply(use)}>Use selected values</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
