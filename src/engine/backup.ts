import JSZip from "jszip";
import type { Store, ProjectDump } from "./store";
import { newId } from "./store";
import { bad } from "./core";
import { env } from "./env";
import { MAX_STORED_BYTES, sniffType } from "./files";
import { COLLECTIONS, type Activity, type CollName, type Collections, type Id, type Op, type Project } from "./types";

// Backup format = the laptop version's format (manifest.json + data.json + uploads/),
// so a laptop backup can be restored here to move your records to the cloud.

export async function createBackupZip(store: Store): Promise<{ data: Uint8Array; name: string; counts: Record<string, number> }> {
  const dumps: ProjectDump[] = [];
  for (const p of store.projects.values()) dumps.push(await store.dumpProject(p.id));
  const data: Record<string, unknown[]> = {
    projects: dumps.map((d) => d.project), categories: [], suppliers: [], expenses: [], payments: [], advance_adjustments: [], attachments: [], attendance: [], activity_log: [], tags: [], expense_tags: [],
  };
  const zip = new JSZip();
  let missing = 0;
  for (const d of dumps) {
    data.categories.push(...d.data.categories);
    data.suppliers.push(...d.data.suppliers);
    data.expenses.push(...d.data.expenses);
    data.payments.push(...d.data.payments);
    data.advance_adjustments.push(...d.data.adjustments);
    data.attendance.push(...d.data.attendance);
    data.activity_log.push(...d.activity.map((a) => ({ ...a, username: a.user })));
    for (const a of d.data.attachments) {
      const f = await store.getFile(a.id);
      if (f) {
        zip.file(`uploads/${a.stored_name}`, f.data, { createFolders: false });
        data.attachments.push(a);
      } else missing++;
    }
  }
  const counts = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v.length]));
  if (missing) counts.missing_files = missing;
  const created = new Date().toISOString();
  zip.file("manifest.json", JSON.stringify({ app: "ghar-hisab", format: 1, edition: "cloud", schema_version: 1, created_at: created, counts }, null, 2));
  zip.file("data.json", JSON.stringify(data));
  zip.file("README.txt", "Ghar Hisab full backup.\r\nRestore it from Settings & Backup → Restore backup.\r\ndata.json holds every record; uploads/ holds the bill and receipt files.\r\n");
  const out = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
  return { data: out, name: `ghar-hisab-backup-${created.slice(0, 16).replace(/[-:]/g, "").replace("T", "-")}.zip`, counts };
}

type Row = Record<string, unknown>;

export async function restoreBackupZip(store: Store, bytes: Uint8Array, onProgress?: (msg: string) => void) {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    throw bad("That file is not a valid backup (.zip) file.");
  }
  const man = zip.file("manifest.json");
  const dat = zip.file("data.json");
  if (!man || !dat) throw bad("This zip is not a Ghar Hisab backup (manifest.json or data.json missing).");
  const manifest = JSON.parse(await man.async("string"));
  if (manifest.app !== "ghar-hisab") throw bad("This zip is not a Ghar Hisab backup.");
  const d = JSON.parse(await dat.async("string")) as Record<string, Row[]>;
  const projects = (d.projects ?? []) as Project[];
  if (!projects.length) throw bad("The backup contains no projects.");

  // Laptop backups keep tags in separate tables; fold them into each expense.
  const tagName = new Map((d.tags ?? []).map((t) => [t.id as number, String(t.name)]));
  const tagsByExpense = new Map<number, string[]>();
  for (const et of d.expense_tags ?? []) {
    const n = tagName.get(et.tag_id as number);
    if (n) tagsByExpense.set(et.expense_id as number, [...(tagsByExpense.get(et.expense_id as number) ?? []), n]);
  }
  const usernames = new Map((d.users ?? []).map((u) => [u.id as number, String(u.display_name || u.username)]));
  const warnings: string[] = [];

  const pick = <K extends CollName>(coll: K, rows: Row[]): Collections[K][] => rows as unknown as Collections[K][];
  const byProject = <T extends { project_id: Id }>(rows: T[], pid: Id) => rows.filter((r) => r.project_id === pid);
  const expenses = pick("expenses", d.expenses ?? []).map((e) => ({ ...e, tags: Array.isArray(e.tags) ? e.tags : tagsByExpense.get(e.id) ?? [], created_by: e.created_by != null ? String(e.created_by) : null }));
  const sets: { [K in CollName]: Collections[K][] } = {
    categories: pick("categories", d.categories ?? []),
    suppliers: pick("suppliers", d.suppliers ?? []),
    expenses,
    payments: pick("payments", d.payments ?? []),
    adjustments: pick("adjustments", d.advance_adjustments ?? d.adjustments ?? []),
    attachments: [],
    attendance: pick("attendance", d.attendance ?? []),
  };

  // Files: shrink oversized photos to fit; skip anything that still can't be stored.
  onProgress?.("Preparing receipts…");
  const files = new Map<Id, { data: Uint8Array; mime: string }>();
  for (const a of pick("attachments", d.attachments ?? [])) {
    const entry = zip.file(`uploads/${a.stored_name}`);
    if (!entry) {
      warnings.push(`Receipt "${a.original_name}" was missing from the backup.`);
      continue;
    }
    let data = await entry.async("uint8array");
    let type = sniffType(data);
    if (type && type.mime.startsWith("image/") && type.mime !== "image/heic" && data.length > MAX_STORED_BYTES && env.compressImage) {
      data = await env.compressImage(data, type.mime);
      type = sniffType(data);
    }
    if (!type || data.length > MAX_STORED_BYTES || type.mime === "image/heic") {
      warnings.push(`Receipt "${a.original_name}" is too large for the free cloud storage and was not restored.`);
      continue;
    }
    files.set(a.id, { data, mime: type.mime });
    sets.attachments.push({ ...a, mime: type.mime, size_bytes: data.length, original_size: a.original_size ?? null });
  }

  // Replace everything.
  const previouslyOpen = store.projectId;
  onProgress?.("Removing current data…");
  for (const p of [...store.projects.values()]) await store.purgeProject(p.id);
  onProgress?.("Writing records…");
  const ops: Op[] = projects.map((p) => ({ coll: "projects", id: p.id, data: { ...p, deleted_at: p.deleted_at ?? null } }));
  for (const p of projects) for (const c of COLLECTIONS) for (const r of byProject(sets[c] as { project_id: Id; id: Id }[], p.id)) ops.push({ coll: c, id: r.id, data: r, project: p.id } as Op);
  await store.write(ops);
  onProgress?.("Uploading receipts…");
  let done = 0;
  for (const [id, f] of files) {
    await store.putFile(id, f);
    if (++done % 10 === 0) onProgress?.(`Uploading receipts… ${done}/${files.size}`);
  }
  for (const a of d.activity_log ?? []) {
    const act: Activity = {
      id: (a.id as number) ?? newId(), project_id: (a.project_id as number) ?? projects[0].id,
      user: (a.user as string) ?? (a.username as string) ?? (a.user_id != null ? usernames.get(a.user_id as number) ?? null : null),
      entity: String(a.entity), entity_id: (a.entity_id as number) ?? null, ref: (a.ref as string) ?? (a.entity_id != null ? `${a.entity}:${a.entity_id}` : null),
      action: String(a.action), summary: String(a.summary), created_at: String(a.created_at),
    };
    if (projects.some((p) => p.id === act.project_id)) store.addActivity(act);
  }
  const first =
    projects.find((p) => p.id === previouslyOpen && !p.deleted_at) ?? projects.find((p) => !p.deleted_at && !p.is_sample) ?? projects.find((p) => !p.deleted_at) ?? projects[0];
  await store.selectProject(first.id);
  return {
    counts: { projects: projects.length, expenses: expenses.length, payments: sets.payments.length, attachments: files.size },
    files: files.size,
    warnings,
    backupDate: manifest.created_at as string,
    stillSignedIn: true,
  };
}
