// Firestore-backed store.
// Layout:  projects/{projectId}                       – project documents
//          projects/{projectId}/{collection}/{id}     – categories, suppliers, expenses, payments,
//                                                       adjustments, attachments, attendance
//          projects/{projectId}/files/{attachmentId}  – compressed receipt bytes (≤ 950 KB each)
//          projects/{projectId}/activity/{id}         – activity log (read on demand, not live)
//
// The current project's records are kept live with snapshot listeners and cached on the
// device (IndexedDB), so the app opens instantly and works offline; writes made offline
// are queued by Firestore and sent when the connection returns.

import {
  Bytes, collection, deleteDoc, doc, getDoc, getDocs, limit, onSnapshot, orderBy, query, setDoc, where, writeBatch,
  type Firestore, type Unsubscribe,
} from "firebase/firestore";
import type { FileBlob, ProjectDump, Store, SyncStatus } from "./store";
import { COLLECTIONS, type Activity, type CollName, type Collections, type Id, type Op, type Project } from "./types";

const BATCH_LIMIT = 400;

export class FirestoreStore implements Store {
  readonly kind = "firestore" as const;
  projectId: Id | null = null;
  version = 0;
  projects = new Map<Id, Project>();
  private maps: { [K in CollName]: Map<Id, Collections[K]> } = Object.fromEntries(COLLECTIONS.map((c) => [c, new Map()])) as never;
  private unsubProject: Unsubscribe[] = [];
  private unsubProjects: Unsubscribe | null = null;
  private listeners = new Set<() => void>();
  private pending = new Set<string>();
  private loaded = false;
  private error: string | null = null;
  private fileCache = new Map<Id, FileBlob>();
  private projectsReady: Promise<void>;

  constructor(private db: Firestore) {
    this.projectsReady = new Promise((resolve) => {
      this.unsubProjects = onSnapshot(
        collection(db, "projects"),
        { includeMetadataChanges: true },
        (snap) => {
          this.projects = new Map(snap.docs.map((d) => [Number(d.id), d.data() as Project]));
          this.pendingFlag("projects", snap.metadata.hasPendingWrites);
          this.bump();
          resolve();
        },
        (err) => this.fail(err, resolve),
      );
    });
  }

  /** Resolves once the project list is known (from the server or the offline cache). */
  ready() {
    return this.projectsReady;
  }

  col<K extends CollName>(name: K): Map<Id, Collections[K]> {
    return this.maps[name];
  }

  async selectProject(id: Id) {
    if (this.projectId === id && this.loaded) return;
    this.unsubProject.forEach((u) => u());
    this.unsubProject = [];
    this.projectId = id;
    this.loaded = false;
    this.maps = Object.fromEntries(COLLECTIONS.map((c) => [c, new Map()])) as never;
    this.fileCache.clear();
    this.bump();
    await Promise.all(
      COLLECTIONS.map(
        (c) =>
          new Promise<void>((resolve) => {
            const u = onSnapshot(
              collection(this.db, "projects", String(id), c),
              { includeMetadataChanges: true },
              (snap) => {
                if (this.projectId !== id) return;
                (this.maps as Record<string, Map<Id, unknown>>)[c] = new Map(snap.docs.map((d) => [Number(d.id), d.data()]));
                this.pendingFlag(c, snap.metadata.hasPendingWrites);
                this.bump();
                resolve();
              },
              (err) => this.fail(err, resolve),
            );
            this.unsubProject.push(u);
          }),
      ),
    );
    this.loaded = true;
    this.bump();
  }

  private ref(op: Op) {
    if (op.coll === "projects") return doc(this.db, "projects", String(op.id));
    const pid = op.project ?? this.projectId;
    if (pid === null) throw new Error("No project selected");
    return doc(this.db, "projects", String(pid), op.coll, String(op.id));
  }

  async write(ops: Op[]) {
    if (!ops.length) return;
    // 1. Apply locally right away so the screen updates even when offline.
    for (const op of ops) {
      const pid = op.coll === "projects" ? null : op.project ?? this.projectId;
      if (op.coll !== "projects" && pid !== this.projectId) continue;
      const m = (op.coll === "projects" ? this.projects : this.maps[op.coll]) as Map<Id, unknown>;
      if (op.data) m.set(op.id, op.data);
      else m.delete(op.id);
    }
    this.bump();
    // 2. Persist. Each batch is atomic. We don't wait for the server: offline writes are
    //    queued on the device and sent automatically later.
    for (let i = 0; i < ops.length; i += BATCH_LIMIT) {
      const batch = writeBatch(this.db);
      for (const op of ops.slice(i, i + BATCH_LIMIT)) {
        if (op.data) batch.set(this.ref(op), op.data as never);
        else batch.delete(this.ref(op));
      }
      batch.commit().catch((err) => this.fail(err));
    }
  }

  addActivity(a: Activity) {
    const pid = a.project_id ?? this.projectId;
    if (pid === null) return;
    setDoc(doc(this.db, "projects", String(pid), "activity", String(a.id)), { ...a, project_id: pid }).catch((err) => this.fail(err));
  }

  async listActivity(opts: { limit: number; before?: Id | null; ref?: string | null }): Promise<Activity[]> {
    if (this.projectId === null) return [];
    const c = collection(this.db, "projects", String(this.projectId), "activity");
    let q;
    if (opts.ref) q = query(c, where("ref", "==", opts.ref));
    else if (opts.before) q = query(c, where("id", "<", opts.before), orderBy("id", "desc"), limit(opts.limit));
    else q = query(c, orderBy("id", "desc"), limit(opts.limit));
    try {
      const snap = await getDocs(q);
      return snap.docs.map((d) => d.data() as Activity).sort((a, b) => b.id - a.id).slice(0, opts.limit);
    } catch (err) {
      this.fail(err);
      return [];
    }
  }

  async putFile(id: Id, file: FileBlob) {
    this.fileCache.set(id, file);
    setDoc(doc(this.db, "projects", String(this.projectId), "files", String(id)), { data: Bytes.fromUint8Array(file.data), mime: file.mime }).catch((err) => this.fail(err));
  }

  async getFile(id: Id): Promise<FileBlob | null> {
    const hit = this.fileCache.get(id);
    if (hit) return hit;
    const snap = await getDoc(doc(this.db, "projects", String(this.projectId), "files", String(id)));
    if (!snap.exists()) return null;
    const d = snap.data() as { data: Bytes; mime: string };
    const f = { data: d.data.toUint8Array(), mime: d.mime };
    this.fileCache.set(id, f);
    return f;
  }

  async deleteFile(id: Id) {
    this.fileCache.delete(id);
    deleteDoc(doc(this.db, "projects", String(this.projectId), "files", String(id))).catch((err) => this.fail(err));
  }

  async dumpProject(id: Id): Promise<ProjectDump> {
    const data = {} as ProjectDump["data"];
    for (const c of COLLECTIONS) {
      if (id === this.projectId) (data as Record<string, unknown[]>)[c] = [...this.maps[c].values()];
      else (data as Record<string, unknown[]>)[c] = (await getDocs(collection(this.db, "projects", String(id), c))).docs.map((d) => d.data());
    }
    const activity = (await getDocs(collection(this.db, "projects", String(id), "activity"))).docs.map((d) => d.data() as Activity);
    // Files belong to the project being dumped; read them from that project.
    const prev = this.projectId;
    if (id !== prev) {
      for (const a of data.attachments) {
        const s = await getDoc(doc(this.db, "projects", String(id), "files", String(a.id)));
        if (s.exists()) {
          const d = s.data() as { data: Bytes; mime: string };
          this.fileCache.set(a.id, { data: d.data.toUint8Array(), mime: d.mime });
        }
      }
    }
    return { project: this.projects.get(id)!, data, activity };
  }

  async purgeProject(id: Id) {
    const refs = [];
    for (const c of [...COLLECTIONS, "activity"]) {
      const snap = await getDocs(collection(this.db, "projects", String(id), c));
      refs.push(...snap.docs.map((d) => d.ref));
      if (c === "attachments") refs.push(...snap.docs.map((d) => doc(this.db, "projects", String(id), "files", d.id)));
    }
    refs.push(doc(this.db, "projects", String(id)));
    for (let i = 0; i < refs.length; i += BATCH_LIMIT) {
      const batch = writeBatch(this.db);
      refs.slice(i, i + BATCH_LIMIT).forEach((r) => batch.delete(r));
      await batch.commit();
    }
    this.projects.delete(id);
    if (this.projectId === id) {
      this.unsubProject.forEach((u) => u());
      this.unsubProject = [];
      this.projectId = null;
    }
    this.bump();
  }

  status(): SyncStatus {
    return { online: typeof navigator === "undefined" ? true : navigator.onLine, pendingWrites: this.pending.size > 0, loaded: this.loaded, error: this.error };
  }
  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  close() {
    this.unsubProjects?.();
    this.unsubProject.forEach((u) => u());
  }

  private pendingFlag(key: string, on: boolean) {
    if (on) this.pending.add(key);
    else this.pending.delete(key);
  }
  private fail(err: unknown, resolve?: () => void) {
    const code = (err as { code?: string }).code;
    this.error =
      code === "permission-denied"
        ? "Your account isn't allowed to read or change this data. Check that your email is in the Firestore security rules."
        : code === "resource-exhausted"
          ? "The free daily Firebase limit was reached. It resets around 12:30–1:30 pm IST; changes are kept on this device until then."
          : `Sync problem: ${(err as Error).message ?? String(err)}`;
    console.error("[firestore]", err);
    this.bump();
    resolve?.();
  }
  private bump() {
    this.version++;
    this.listeners.forEach((l) => l());
  }
}

