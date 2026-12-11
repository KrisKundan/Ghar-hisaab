"use client";
import * as React from "react";
import Link from "next/link";
import useSWR from "swr";
import { toast } from "sonner";
import { Download, Paperclip, ScanLine, Search, Upload } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { Combobox } from "@/components/ui/combobox";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Spinner, EmptyState } from "@/components/ui/misc";
import { PageHeader, Money } from "@/components/common";
import { AttachmentPreview, AttachmentThumb, type Attachment } from "@/components/attachments";
import { api, downloadAttachment, refreshAll } from "@/lib/client";
import { formatINR } from "@/lib/money";
import { formatDate } from "@/lib/dates";
import { formatBytes } from "@/lib/utils";
import type { ExpenseRowClient } from "@/lib/types";

type Row = Attachment & { expense_id: number; title: string; date: string; amount_paise: number; category: string; supplier_name: string | null };

export default function ReceiptsPage() {
  const [q, setQ] = React.useState("");
  const [dq, setDq] = React.useState("");
  React.useEffect(() => {
    const t = setTimeout(() => setDq(q), 300);
    return () => clearTimeout(t);
  }, [q]);
  const { data } = useSWR<{ attachments: Row[]; withoutReceipt: number }>(`/api/attachments${dq ? `?q=${encodeURIComponent(dq)}` : ""}`);
  const [preview, setPreview] = React.useState<Attachment | null>(null);
  const [uploading, setUploading] = React.useState(false);
  const totalSize = (data?.attachments ?? []).reduce((a, r) => a + r.size_bytes, 0);

  return (
    <>
      <PageHeader
        title="Bills and receipts"
        description={data ? `${data.attachments.length} file${data.attachments.length === 1 ? "" : "s"} · ${formatBytes(totalSize)}` : " "}
        actions={
          <>
            <Button variant="outline" asChild>
              <Link href="/expenses/new"><ScanLine /> Scan a new bill</Link>
            </Button>
            <Button onClick={() => setUploading(true)}><Upload /> Upload to an expense</Button>
          </>
        }
      />
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search file, expense or supplier" className="pl-9" />
        </div>
        <div className="flex gap-2 text-sm sm:ml-auto">
          <Button variant="ghost" size="sm" asChild><Link href="/expenses?receipts=with">Expenses with receipts</Link></Button>
          {data && data.withoutReceipt > 0 && (
            <Button variant="outline" size="sm" asChild><Link href="/expenses?receipts=without">{data.withoutReceipt} expense{data.withoutReceipt === 1 ? "" : "s"} without receipt</Link></Button>
          )}
        </div>
      </div>
      {!data ? (
        <Spinner />
      ) : data.attachments.length === 0 ? (
        <EmptyState icon={Paperclip} title={dq ? "No matching files" : "No receipts uploaded yet"} description="Attach photos of bills or PDF invoices to any expense. They're kept with your data and included in backups." action={<Button onClick={() => setUploading(true)}><Upload /> Upload a receipt</Button>} />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {data.attachments.map((a) => (
            <Card key={a.id} className="overflow-hidden p-2">
              <AttachmentThumb a={a} onOpen={() => setPreview(a)} />
              <div className="mt-2 space-y-0.5 px-0.5">
                <Link href={`/expenses/view?id=${a.expense_id}`} className="block truncate text-sm font-medium hover:text-primary">{a.title}</Link>
                <p className="truncate text-xs text-muted-foreground">{formatDate(a.date)} · <Money paise={a.amount_paise} compact /></p>
                <div className="flex items-center gap-1">
                  <p className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground" title={a.original_name}>{a.original_name}</p>
                  <button onClick={() => downloadAttachment(a.id).catch((e) => toast.error((e as Error).message))} className="rounded p-1 text-muted-foreground hover:bg-accent" aria-label="Download"><Download className="h-3.5 w-3.5" /></button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
      <AttachmentPreview file={preview} onClose={() => setPreview(null)} />
      <UploadDialog open={uploading} onClose={() => setUploading(false)} />
    </>
  );
}

function UploadDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data } = useSWR<{ rows: ExpenseRowClient[] }>(open ? "/api/expenses?pageSize=500" : null);
  const [exp, setExp] = React.useState<string | null>(null);
  const [files, setFiles] = React.useState<File[]>([]);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    if (open) {
      setFiles([]);
      setExp(null);
    }
  }, [open]);
  if (!open) return null;
  const options = (data?.rows ?? []).map((e) => ({ value: String(e.id), label: `${e.title} · ${formatINR(e.amount_paise, { compact: true })}`, hint: formatDate(e.date), keywords: [e.category_path, e.supplier_name ?? ""] }));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Upload bills to an expense">
        <div className="space-y-4">
          <Field label="Expense" required>
            <Combobox options={options} value={exp} onChange={setExp} placeholder="Search expenses" searchPlaceholder="Name, section, supplier…" />
          </Field>
          <Field label="Files" required hint="Photos are shrunk automatically. PDFs must be under 0.9 MB.">
            <Input type="file" multiple accept="image/*,application/pdf" onChange={(e) => setFiles(Array.from(e.target.files ?? []))} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button
            disabled={!exp || !files.length}
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const fd = new FormData();
                fd.set("expense_id", exp!);
                files.forEach((f) => fd.append("files", f));
                await api("POST", "/api/attachments", fd);
                await refreshAll();
                toast.success(`${files.length} file(s) uploaded`);
                onClose();
              } catch (e) {
                toast.error((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            Upload
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
