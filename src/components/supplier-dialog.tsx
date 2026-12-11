"use client";
import * as React from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { MoneyInput } from "@/components/ui/money-input";
import { api, refreshAll } from "@/lib/client";
import { formatINR, parseINR } from "@/lib/money";
import { SUPPLIER_KINDS } from "@/lib/constants";

export type SupplierLite = { id: number; name: string; kind: string; phone: string | null; service: string | null; address: string | null; notes: string | null; daily_wage_paise: number | null };

export function SupplierDialog({ open, supplier, defaultKind = "supplier", onClose, onSaved }: {
  open: boolean; supplier?: SupplierLite | null; defaultKind?: string; onClose: () => void; onSaved?: (id: number) => void;
}) {
  const [f, setF] = React.useState({ name: "", kind: defaultKind, phone: "", service: "", address: "", notes: "", wage: "" });
  const [err, setErr] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    if (!open) return;
    setErr(null);
    setF(
      supplier
        ? { name: supplier.name, kind: supplier.kind, phone: supplier.phone ?? "", service: supplier.service ?? "", address: supplier.address ?? "", notes: supplier.notes ?? "", wage: supplier.daily_wage_paise != null ? formatINR(supplier.daily_wage_paise, { symbol: false, compact: true }) : "" }
        : { name: "", kind: defaultKind, phone: "", service: "", address: "", notes: "", wage: "" },
    );
  }, [open, supplier, defaultKind]);
  if (!open) return null;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    if (!f.name.trim()) return setErr("Name is required");
    const wage = f.wage.trim() ? parseINR(f.wage) : null;
    if (wage !== null && Number.isNaN(wage)) return setErr("Invalid daily wage");
    setBusy(true);
    setErr(null);
    const body = { name: f.name.trim(), kind: f.kind, phone: f.phone.trim() || null, service: f.service.trim() || null, address: f.address.trim() || null, notes: f.notes.trim() || null, daily_wage_paise: wage };
    try {
      let id = supplier?.id;
      if (supplier) await api("PATCH", `/api/suppliers/${supplier.id}`, body);
      else id = (await api<{ id: number }>("POST", "/api/suppliers", body)).id;
      await refreshAll();
      toast.success(supplier ? "Details saved" : `${f.name.trim()} added`);
      onSaved?.(id!);
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={supplier ? `Edit ${supplier.name}` : "Add supplier, contractor or labourer"}>
        <form className="space-y-4" onSubmit={(e) => (e.preventDefault(), save())}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" required>
              <Input value={f.name} onChange={set("name")} autoFocus />
            </Field>
            <Field label="Type">
              <NativeSelect value={f.kind} onChange={set("kind")}>
                {SUPPLIER_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Phone">
              <Input type="tel" inputMode="tel" value={f.phone} onChange={set("phone")} placeholder="98765 43210" />
            </Field>
            <Field label={f.kind === "labour" ? "Skill / role" : "Service or material"}>
              <Input value={f.service} onChange={set("service")} placeholder={f.kind === "labour" ? "Mason, helper…" : "Cement, steel, electrical…"} />
            </Field>
            {f.kind === "labour" && (
              <Field label="Daily wage" hint="Used for attendance and wage bills">
                <MoneyInput value={f.wage} onValueChange={(v) => setF({ ...f, wage: v })} placeholder="e.g. 700" />
              </Field>
            )}
            <Field label="Address" className={f.kind === "labour" ? "" : "sm:col-span-2"}>
              <Input value={f.address} onChange={set("address")} />
            </Field>
            <Field label="Notes" className="sm:col-span-2">
              <Textarea value={f.notes} onChange={set("notes")} rows={2} />
            </Field>
          </div>
          {err && <p className="rounded-md bg-danger/10 px-3 py-2 text-sm text-danger">{err}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" loading={busy}>Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
