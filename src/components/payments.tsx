"use client";
import * as React from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { MoneyInput } from "@/components/ui/money-input";
import { DateInput } from "@/components/ui/date-input";
import { Combobox } from "@/components/ui/combobox";
import { api, refreshAll } from "@/lib/client";
import { formatINR, paiseToInput, parseINR } from "@/lib/money";
import { formatDate, todayISO } from "@/lib/dates";
import { PAYMENT_METHODS } from "@/lib/constants";
import { useSupplierOptions } from "@/lib/hooks";
import type { PaymentRow } from "@/lib/types";

export type PaymentTarget =
  | { kind: "payment"; expense: { id: number; title: string; remaining: number } }
  | { kind: "advance"; supplierId?: number | null; supplierKind?: string }
  | { kind: "edit"; payment: PaymentRow; max?: number };

export function PaymentDialog({ target, onClose }: { target: PaymentTarget | null; onClose: () => void }) {
  const [date, setDate] = React.useState<string | null>(todayISO());
  const [amount, setAmount] = React.useState("");
  const [method, setMethod] = React.useState("cash");
  const [reference, setReference] = React.useState("");
  const [remarks, setRemarks] = React.useState("");
  const [supplier, setSupplier] = React.useState<string | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const supplierOptions = useSupplierOptions(target?.kind === "advance" ? target.supplierKind : undefined);

  React.useEffect(() => {
    if (!target) return;
    setErr(null);
    if (target.kind === "edit") {
      const p = target.payment;
      setDate(p.date);
      setAmount(paiseToInput(p.amount_paise));
      setMethod(p.method);
      setReference(p.reference ?? "");
      setRemarks(p.remarks ?? "");
    } else {
      setDate(todayISO());
      setAmount(target.kind === "payment" ? formatINR(target.expense.remaining, { symbol: false, compact: true }) : "");
      setMethod("cash");
      setReference("");
      setRemarks("");
      setSupplier(target.kind === "advance" && target.supplierId ? String(target.supplierId) : null);
    }
  }, [target]);

  if (!target) return null;
  const title = target.kind === "payment" ? "Record payment" : target.kind === "advance" ? "Record advance" : `Edit ${target.payment.kind}`;
  const description =
    target.kind === "payment"
      ? `${target.expense.title} · ${formatINR(target.expense.remaining)} pending`
      : target.kind === "advance"
        ? "Money paid before a bill. Adjust it against bills later — it is never counted twice."
        : undefined;

  const save = async () => {
    const paise = parseINR(amount);
    if (!date) return setErr("Choose a date");
    if (paise === null || Number.isNaN(paise) || paise <= 0) return setErr("Enter a valid amount");
    if (target.kind === "payment" && paise > target.expense.remaining) return setErr(`Only ${formatINR(target.expense.remaining)} is pending`);
    if (target.kind === "advance" && !supplier) return setErr("Choose who you paid");
    setSaving(true);
    setErr(null);
    try {
      const common = { date, amount_paise: paise, method, reference: reference.trim() || null, remarks: remarks.trim() || null };
      if (target.kind === "edit") await api("PATCH", `/api/payments/${target.payment.id}`, common);
      else if (target.kind === "payment") await api("POST", "/api/payments", { kind: "payment", expense_id: target.expense.id, ...common });
      else await api("POST", "/api/payments", { kind: "advance", supplier_id: Number(supplier), ...common });
      await refreshAll();
      toast.success(target.kind === "edit" ? "Payment updated" : `${target.kind === "advance" ? "Advance" : "Payment"} of ${formatINR(paise)} recorded`);
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={title} description={description}>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          {target.kind === "advance" && (
            <Field label="Paid to" required>
              <Combobox options={supplierOptions} value={supplier} onChange={setSupplier} placeholder="Choose supplier, contractor or labourer" />
            </Field>
          )}
          <div className="grid grid-cols-2 gap-4">
            <Field label="Amount" required>
              <MoneyInput value={amount} onValueChange={setAmount} autoFocus />
            </Field>
            <Field label="Date" required>
              <DateInput value={date} onChange={setDate} />
            </Field>
            <Field label="Method">
              <NativeSelect value={method} onChange={(e) => setMethod(e.target.value)}>
                {PAYMENT_METHODS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Transaction ref.">
              <Input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="UPI ref / cheque no." />
            </Field>
          </div>
          <Field label="Remarks">
            <Input value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Optional" />
          </Field>
          {err && <p className="rounded-md bg-danger/10 px-3 py-2 text-sm text-danger">{err}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export type AdvanceOption = { id: number; date: string; amount_paise: number; available: number; method: string; remarks: string | null };

export function AdjustAdvanceDialog({ open, onClose, expense, advances }: {
  open: boolean; onClose: () => void; expense: { id: number; title: string; remaining: number }; advances: AdvanceOption[];
}) {
  const [adv, setAdv] = React.useState<string | null>(null);
  const [amount, setAmount] = React.useState("");
  const [date, setDate] = React.useState<string | null>(todayISO());
  const [err, setErr] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  React.useEffect(() => {
    if (open && advances[0]) {
      setAdv(String(advances[0].id));
      setAmount(formatINR(Math.min(advances[0].available, expense.remaining), { symbol: false, compact: true }));
      setDate(todayISO());
      setErr(null);
    }
  }, [open, advances, expense.remaining]);
  if (!open) return null;
  const sel = advances.find((a) => String(a.id) === adv);
  const save = async () => {
    const paise = parseINR(amount);
    if (!sel || !date || paise === null || Number.isNaN(paise) || paise <= 0) return setErr("Choose an advance and a valid amount");
    setSaving(true);
    try {
      await api("POST", "/api/adjustments", { advance_id: sel.id, expense_id: expense.id, amount_paise: paise, date });
      await refreshAll();
      toast.success(`${formatINR(paise)} adjusted from advance`);
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Adjust advance against this bill" description={`${expense.title} · ${formatINR(expense.remaining)} pending`}>
        <div className="space-y-4">
          <Field label="Advance">
            <NativeSelect
              value={adv ?? ""}
              onChange={(e) => {
                setAdv(e.target.value);
                const a = advances.find((x) => String(x.id) === e.target.value);
                if (a) setAmount(formatINR(Math.min(a.available, expense.remaining), { symbol: false, compact: true }));
              }}
            >
              {advances.map((a) => (
                <option key={a.id} value={a.id}>
                  {formatDate(a.date)} · {formatINR(a.amount_paise)} ({formatINR(a.available)} unadjusted){a.remarks ? ` · ${a.remarks}` : ""}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Amount to adjust">
              <MoneyInput value={amount} onValueChange={setAmount} />
            </Field>
            <Field label="Date">
              <DateInput value={date} onChange={setDate} />
            </Field>
          </div>
          <p className="text-xs text-muted-foreground">This doesn’t add a new payment — it marks part of money already paid as advance as settling this bill.</p>
          {err && <p className="rounded-md bg-danger/10 px-3 py-2 text-sm text-danger">{err}</p>}
          <DialogFooter>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={save} loading={saving}>
              Adjust
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
