"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Camera, ChevronRight, Star } from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { MoneyInput } from "@/components/ui/money-input";
import { DateInput } from "@/components/ui/date-input";
import { Combobox } from "@/components/ui/combobox";
import { useConfirm } from "@/components/ui/confirm";
import { useCategories, useCategoryOptions, useMeta, useSupplierOptions } from "@/lib/hooks";
import { api, ApiError, refreshAll } from "@/lib/client";
import { formatINR, parseINR } from "@/lib/money";
import { todayISO } from "@/lib/dates";
import { cn } from "@/lib/utils";

const PAY_CHOICES = [
  { v: "cash", l: "Paid · Cash" },
  { v: "upi", l: "Paid · UPI" },
  { v: "bank_transfer", l: "Paid · Bank" },
  { v: "unpaid", l: "Not paid yet" },
] as const;

function remember(key: string, v: string) {
  try {
    localStorage.setItem(key, v);
  } catch {}
}
function recall(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function QuickAdd({ open, onOpenChange, categoryId }: { open: boolean; onOpenChange: (o: boolean) => void; categoryId?: number }) {
  const router = useRouter();
  const confirm = useConfirm();
  const { data: cats } = useCategories();
  const { data: meta } = useMeta();
  const catOptions = useCategoryOptions({ withFavourites: true });
  const supplierOptions = useSupplierOptions();
  const amountRef = React.useRef<HTMLInputElement>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);

  const [amount, setAmount] = React.useState("");
  const [title, setTitle] = React.useState("");
  const [cat, setCat] = React.useState<string | null>(null);
  const [date, setDate] = React.useState<string | null>(todayISO());
  const [desc, setDesc] = React.useState("");
  const [pay, setPay] = React.useState<string>("cash");
  const [supplier, setSupplier] = React.useState<string | null>(null);
  const [files, setFiles] = React.useState<File[]>([]);
  const [saving, setSaving] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});

  React.useEffect(() => {
    if (!open) return;
    setAmount("");
    setTitle("");
    setDesc("");
    setFiles([]);
    setErrors({});
    setSupplier(null);
    setDate(todayISO());
    setPay(recall("gh_qa_pay") ?? "cash");
    setCat(categoryId ? String(categoryId) : recall("gh_qa_cat"));
    setTimeout(() => amountRef.current?.focus(), 80);
  }, [open, categoryId]);

  // Drop a remembered section that no longer exists
  React.useEffect(() => {
    if (cat && cats && !cats.flat.some((c) => String(c.id) === cat)) setCat(null);
  }, [cat, cats]);

  const chips = React.useMemo(() => {
    if (!cats || !meta) return [];
    const ids = [...cats.flat.filter((c) => c.is_favorite).map((c) => c.id), ...meta.recentCategories, ...meta.frequentCategories];
    const uniq = [...new Set(ids)].slice(0, 8);
    return uniq.map((id) => cats.flat.find((c) => c.id === id)).filter(Boolean) as typeof cats.flat;
  }, [cats, meta]);

  const titleSuggestions = React.useMemo(() => meta?.titles.map((t) => t.title) ?? [], [meta]);

  const onTitleChosen = (t: string) => {
    const known = meta?.titles.find((x) => x.title.toLowerCase() === t.toLowerCase());
    if (known) {
      if (!cat) setCat(String(known.category_id));
      if (!supplier && known.supplier_id) setSupplier(String(known.supplier_id));
    }
  };

  const save = async (force = false) => {
    const errs: Record<string, string> = {};
    const paise = parseINR(amount);
    if (paise === null || Number.isNaN(paise) || paise <= 0) errs.amount = "Enter the amount";
    if (!title.trim()) errs.title = "Give it a name";
    if (!cat) errs.cat = "Choose a section";
    if (!date) errs.date = "Choose a date";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    try {
      const { id } = await api<{ id: number }>("POST", "/api/expenses", {
        title: title.trim(),
        amount_paise: paise,
        category_id: Number(cat),
        date,
        description: desc.trim() || null,
        supplier_id: supplier ? Number(supplier) : null,
        initial_payment: pay !== "unpaid" ? { amount_paise: paise, method: pay, date } : null,
        force,
      });
      if (files.length) {
        const fd = new FormData();
        fd.set("expense_id", String(id));
        files.forEach((f) => fd.append("files", f));
        try {
          await api("POST", "/api/attachments", fd);
        } catch (e) {
          toast.error(`Expense saved, but the bill couldn't be uploaded: ${(e as Error).message}`);
        }
      }
      remember("gh_qa_cat", String(cat));
      remember("gh_qa_pay", pay);
      await refreshAll();
      onOpenChange(false);
      toast.success(`Saved ${formatINR(paise!)} – ${title.trim()}`, {
        action: { label: "Undo", onClick: async () => (await api("DELETE", `/api/expenses/${id}`), await refreshAll(), toast("Expense removed")) },
        cancel: { label: "View", onClick: () => router.push(`/expenses/view?id=${id}`) },
      });
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && (e.data as { duplicate?: unknown })?.duplicate) {
        const ok = await confirm({ title: "Possible duplicate", description: e.message + " Save this one anyway?", confirmText: "Save anyway" });
        if (ok) return save(true);
      } else toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const goFull = () => {
    const p = new URLSearchParams();
    if (title) p.set("title", title);
    if (amount) p.set("amount", amount);
    if (cat) p.set("category", cat);
    if (date) p.set("date", date);
    if (desc) p.set("description", desc);
    if (supplier) p.set("supplier", supplier);
    onOpenChange(false);
    router.push(`/expenses/new?${p.toString()}`);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Add expense" description="Quick entry — press Enter to save">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
          className="space-y-4"
        >
          <Field label="Amount" htmlFor="qa-amount" required error={errors.amount}>
            <MoneyInput ref={amountRef} id="qa-amount" value={amount} onValueChange={setAmount} placeholder="0" invalid={!!errors.amount} className="[&_input]:h-12 [&_input]:text-xl [&_input]:font-semibold" />
          </Field>
          <Field label="Expense name" htmlFor="qa-title" required error={errors.title}>
            <Input
              id="qa-title"
              list="qa-titles"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={(e) => onTitleChosen(e.target.value)}
              placeholder="e.g. Cement 50 bags"
              autoComplete="off"
            />
            <datalist id="qa-titles">
              {titleSuggestions.slice(0, 60).map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
          </Field>
          <Field label="Section" required error={errors.cat}>
            <Combobox options={catOptions} value={cat} onChange={setCat} placeholder="Choose section / subsection" searchPlaceholder="Search sections…" invalid={!!errors.cat} emptyText="No sections yet — create them under Sections" />
            {chips.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {chips.map((c) => (
                  <button
                    type="button"
                    key={c.id}
                    onClick={() => setCat(String(c.id))}
                    className={cn("flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs", String(c.id) === cat ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground hover:bg-accent")}
                  >
                    {c.is_favorite ? <Star className="h-3 w-3 fill-current" /> : null}
                    {c.depth ? c.path.split(" › ").slice(-2).join(" › ") : c.name}
                  </button>
                ))}
              </div>
            )}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Date" required error={errors.date}>
              <DateInput value={date} onChange={setDate} quick />
            </Field>
            <Field label="Supplier / paid to">
              <Combobox
                options={supplierOptions}
                value={supplier}
                onChange={setSupplier}
                placeholder="Optional"
                clearable
                onCreate={async (name) => {
                  const { id } = await api<{ id: number }>("POST", "/api/suppliers", { name, kind: "supplier" });
                  await refreshAll();
                  setSupplier(String(id));
                }}
                createLabel="Add supplier"
              />
            </Field>
          </div>
          <Field label="Payment">
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {PAY_CHOICES.map((c) => (
                <button
                  type="button"
                  key={c.v}
                  onClick={() => setPay(c.v)}
                  className={cn(
                    "rounded-md border px-2 py-2 text-xs font-medium",
                    pay === c.v ? (c.v === "unpaid" ? "border-danger bg-danger/10 text-danger" : "border-success bg-success/10 text-success") : "text-muted-foreground hover:bg-accent",
                  )}
                >
                  {c.l}
                </button>
              ))}
            </div>
          </Field>
          <Field label="Description">
            <Input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Optional note" />
          </Field>
          <div className="flex items-center justify-between gap-2">
            <input ref={fileRef} type="file" accept="image/*,application/pdf" multiple className="hidden" onChange={(e) => setFiles(Array.from(e.target.files ?? []))} />
            <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
              <Camera /> {files.length ? `${files.length} file${files.length > 1 ? "s" : ""} attached` : "Attach bill"}
            </Button>
            <button type="button" onClick={goFull} className="flex items-center text-xs font-medium text-primary hover:underline">
              More details (qty, rate, due date…) <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="sticky -bottom-4 -mx-4 border-t bg-card px-4 py-3 sm:static sm:mx-0 sm:border-0 sm:p-0">
            <Button type="submit" className="h-11 w-full text-base" loading={saving}>
              Save expense
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
