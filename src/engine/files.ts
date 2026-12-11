import type { Ctx } from "./core";
import { bad, notFound, put } from "./core";
import { newId, nowTs } from "./store";
import type { Id } from "./types";

/** Firestore documents are limited to 1 MiB, so one stored file must stay below this. */
export const MAX_STORED_BYTES = 950_000;

export function sniffType(buf: Uint8Array): { mime: string; ext: string } | null {
  if (buf.length < 12) return null;
  const s = (a: number, b: number) => String.fromCharCode(...buf.subarray(a, b));
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: "image/jpeg", ext: ".jpg" };
  if (buf[0] === 0x89 && s(1, 4) === "PNG") return { mime: "image/png", ext: ".png" };
  if (s(0, 5) === "%PDF-") return { mime: "application/pdf", ext: ".pdf" };
  if (s(0, 4) === "RIFF" && s(8, 12) === "WEBP") return { mime: "image/webp", ext: ".webp" };
  if (s(0, 4) === "GIF8") return { mime: "image/gif", ext: ".gif" };
  if (s(4, 8) === "ftyp" && /^(heic|heix|hevc|heim|heis|mif1|msf1)$/.test(s(8, 12))) return { mime: "image/heic", ext: ".heic" };
  return null;
}

async function sha256(data: Uint8Array): Promise<string | null> {
  try {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return null;
    const h = await subtle.digest("SHA-256", data as unknown as ArrayBuffer);
    return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return null;
  }
}

export type IncomingFile = { name: string; data: Uint8Array; originalSize?: number };

/** Stores one file for an expense. Images arrive already compressed by the browser. */
export async function saveAttachment(ctx: Ctx, expenseId: Id, file: IncomingFile) {
  if (!file.data.length) throw bad(`"${file.name}" is empty`);
  const type = sniffType(file.data);
  if (!type) throw bad(`"${file.name}" is not a supported file. Upload a photo (JPG, PNG, WEBP) or a PDF.`);
  if (type.mime === "image/heic") throw bad(`"${file.name}" is a HEIC photo, which browsers can't shrink. On iPhone, set Camera → Formats → Most Compatible, or share the photo as JPG.`);
  if (file.data.length > MAX_STORED_BYTES) {
    throw bad(
      type.mime === "application/pdf"
        ? `"${file.name}" is ${(file.data.length / 1024 / 1024).toFixed(1)} MB. PDFs must be under 0.9 MB in the free version — take a photo of the bill instead, or compress the PDF.`
        : `"${file.name}" is still too large after shrinking. Try a smaller photo.`,
    );
  }
  const e = ctx.store.col("expenses").get(expenseId);
  if (!e || e.deleted_at) throw notFound("Expense");
  const sha = await sha256(file.data);
  if (sha) {
    const same = [...ctx.store.col("attachments").values()].find((a) => a.expense_id === expenseId && a.sha256 === sha && !a.deleted_at);
    if (same) return { id: same.id, duplicate: true };
  }
  const id = newId();
  await ctx.store.putFile(id, { data: file.data, mime: type.mime });
  const name = file.name.split(/[\\/]/).pop()!.replace(/[\u0000-\u001f]/g, "").slice(0, 200) || `receipt${type.ext}`;
  put(ctx, "attachments", {
    id, project_id: ctx.projectId, expense_id: expenseId, original_name: name, stored_name: `${id}${type.ext}`, mime: type.mime,
    size_bytes: file.data.length, original_size: file.originalSize ?? null, sha256: sha, created_at: nowTs(), deleted_at: null,
  });
  return { id, duplicate: false };
}
