"use client";
import * as React from "react";
import { toast } from "sonner";
import { Download, Eye, FileText, Trash2, Upload } from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { api, attachmentUrl, downloadAttachment, refreshAll } from "@/lib/client";
import { Loader2 } from "lucide-react";
import { formatBytes } from "@/lib/utils";
import { formatDateTime } from "@/lib/dates";

export type Attachment = { id: number; original_name: string; mime: string; size_bytes: number; created_at: string };

/** Receipts are stored in the database, so each one is turned into a temporary browser URL. */
export function useAttachmentUrl(id: number | null) {
  const [url, setUrl] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    setUrl(null);
    setError(null);
    if (id === null) return;
    let alive = true;
    attachmentUrl(id).then((u) => alive && setUrl(u), (e) => alive && setError((e as Error).message));
    return () => {
      alive = false;
    };
  }, [id]);
  return { url, error };
}

export function AttachmentPreview({ file, onClose }: { file: Attachment | null; onClose: () => void }) {
  const { url, error } = useAttachmentUrl(file?.id ?? null);
  if (!file) return null;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={file.original_name} description={`${formatBytes(file.size_bytes)} · uploaded ${formatDateTime(file.created_at)}`} wide>
        <div className="flex min-h-[50vh] items-center justify-center rounded-md bg-muted/50">
          {error ? (
            <p className="p-6 text-sm text-danger">{error}</p>
          ) : !url ? (
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          ) : file.mime === "application/pdf" ? (
            <iframe src={url} title={file.original_name} className="h-[70vh] w-full rounded-md border-0" />
          ) : file.mime === "image/heic" ? (
            <p className="p-6 text-center text-sm text-muted-foreground">HEIC photos can’t be previewed in most browsers. Download to view.</p>
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt={file.original_name} className="max-h-[70vh] w-auto rounded-md object-contain" />
          )}
        </div>
        <div className="mt-3 flex justify-end">
          <Button variant="outline" onClick={() => downloadAttachment(file.id).catch((e) => toast.error((e as Error).message))}>
            <Download /> Download
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function AttachmentThumb({ a, onOpen }: { a: Attachment; onOpen: () => void }) {
  const isImage = a.mime.startsWith("image/") && a.mime !== "image/heic";
  const { url } = useAttachmentUrl(isImage ? a.id : null);
  return (
    <button type="button" onClick={onOpen} className="group relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-md border bg-muted/40 hover:border-primary/50">
      {isImage ? (
        url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt={a.original_name} className="h-full w-full object-cover" />
        ) : (
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
        )
      ) : (
        <div className="flex flex-col items-center gap-1 text-muted-foreground">
          <FileText className="h-8 w-8" />
          <span className="text-[11px] uppercase">{a.mime === "application/pdf" ? "PDF" : a.mime.split("/")[1]}</span>
        </div>
      )}
      <span className="absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 transition group-hover:bg-black/30 group-hover:opacity-100">
        <Eye className="h-5 w-5 text-white" />
      </span>
    </button>
  );
}

export function AttachmentManager({ expenseId, attachments }: { expenseId: number; attachments: Attachment[] }) {
  const ref = React.useRef<HTMLInputElement>(null);
  const [busy, setBusy] = React.useState(false);
  const [preview, setPreview] = React.useState<Attachment | null>(null);
  const confirm = useConfirm();

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.set("expense_id", String(expenseId));
      Array.from(files).forEach((f) => fd.append("files", f));
      const r = await api<{ saved: { duplicate: boolean }[] }>("POST", "/api/attachments", fd);
      const dup = r.saved.filter((s) => s.duplicate).length;
      toast.success(`${r.saved.length - dup} file(s) attached${dup ? ` · ${dup} already attached` : ""}`);
      await refreshAll();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
      if (ref.current) ref.current.value = "";
    }
  };

  const remove = async (a: Attachment) => {
    if (!(await confirm({ title: "Remove this file?", description: `"${a.original_name}" will go to the recycle bin.`, confirmText: "Remove", destructive: true }))) return;
    await api("DELETE", `/api/attachments/${a.id}`);
    await refreshAll();
    toast("File moved to recycle bin", { action: { label: "Undo", onClick: async () => (await api("POST", "/api/trash", { action: "restore", entity: "attachment", id: a.id }), refreshAll()) } });
  };

  return (
    <div>
      <input ref={ref} type="file" accept="image/*,application/pdf" multiple className="hidden" onChange={(e) => upload(e.target.files)} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {attachments.map((a) => (
          <div key={a.id} className="space-y-1">
            <AttachmentThumb a={a} onOpen={() => setPreview(a)} />
            <div className="flex items-center gap-1">
              <span className="min-w-0 flex-1 truncate text-xs" title={a.original_name}>
                {a.original_name}
              </span>
              <button onClick={() => downloadAttachment(a.id).catch((e) => toast.error((e as Error).message))} className="rounded p-1 text-muted-foreground hover:bg-accent" aria-label="Download">
                <Download className="h-3.5 w-3.5" />
              </button>
              <button onClick={() => remove(a)} className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-danger" aria-label="Remove">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ))}
        <button
          type="button"
          onClick={() => ref.current?.click()}
          disabled={busy}
          className="flex aspect-[4/3] flex-col items-center justify-center gap-1 rounded-md border border-dashed text-sm text-muted-foreground hover:border-primary/50 hover:text-foreground disabled:opacity-50"
        >
          <Upload className="h-5 w-5" />
          {busy ? "Uploading…" : "Add bill / receipt"}
        </button>
      </div>
      <AttachmentPreview file={preview} onClose={() => setPreview(null)} />
    </div>
  );
}
