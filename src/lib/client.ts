"use client";
// Pages talk to "/api/..." addresses exactly like the laptop version, but there is no
// server: each call is answered in the browser by the engine, which reads and writes
// Firebase (or memory, in demo mode).

import { mutate } from "swr";
import { handle } from "@/engine/router";
import type { Store } from "@/engine/store";
import type { User } from "@/engine/types";
import type { Download } from "@/engine/exporters";
import { prepareUpload } from "./compress";

export class ApiError extends Error {
  constructor(public status: number, message: string, public data?: unknown) {
    super(message);
  }
}

let backend: { store: Store; user: User } | null = null;
export function setBackend(b: { store: Store; user: User } | null) {
  backend = b;
}
export function getBackend() {
  return backend;
}

async function call(method: string, url: string, body?: unknown): Promise<unknown> {
  if (!backend) throw new ApiError(401, "Please sign in again.");
  const u = new URL(url, "http://local");
  let files, fields, json;
  if (body instanceof FormData) {
    files = [];
    fields = {} as Record<string, string>;
    for (const [k, v] of body.entries()) {
      if (typeof v === "string") fields[k] = v;
      // Receipt photos are shrunk; import/backup files are passed through untouched.
      else files.push(k === "files" ? await prepareUpload(v as File) : { name: (v as File).name, data: new Uint8Array(await (v as File).arrayBuffer()) });
    }
  } else json = body;
  const r = await handle(backend.store, backend.user, { method, path: u.pathname, query: u.searchParams, body: json, files, fields });
  if (r.status >= 400) {
    const d = r.data as { error?: string; data?: unknown };
    throw new ApiError(r.status, d?.error || `Request failed (${r.status})`, d?.data);
  }
  return r.data;
}

export const fetcher = (url: string) => call("GET", url);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function api<T = any>(method: "POST" | "PATCH" | "PUT" | "DELETE" | "GET", url: string, body?: unknown): Promise<T> {
  return (await call(method, url, body)) as T;
}

/** Re-run every query so dashboards, lists and totals update immediately after a change. */
export function refreshAll() {
  return mutate(() => true, undefined, { revalidate: true });
}

export function saveBlob(data: Uint8Array, name: string, mime: string) {
  const blob = new Blob([data as BlobPart], { type: mime });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

export async function downloadFile(url: string) {
  const d = (await call("GET", url)) as Download;
  if (!d || !d.__download) throw new Error("Nothing to download");
  saveBlob(d.data, d.name, d.mime);
}

// ---- receipts as object URLs (there is no file server) ------------------------------------
const urlCache = new Map<number, Promise<string>>();
export function attachmentUrl(id: number): Promise<string> {
  let p = urlCache.get(id);
  if (!p) {
    p = (call("GET", `/api/attachments/${id}`) as Promise<Download>).then((d) => URL.createObjectURL(new Blob([d.data as BlobPart], { type: d.mime })));
    p.catch(() => urlCache.delete(id));
    urlCache.set(id, p);
  }
  return p;
}
export async function downloadAttachment(id: number) {
  const d = (await call("GET", `/api/attachments/${id}`)) as Download;
  saveBlob(d.data, d.name, d.mime);
}
