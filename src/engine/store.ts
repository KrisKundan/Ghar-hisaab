// Storage abstraction. All business logic works on in-memory maps of the current
// project's records; a Store keeps those maps in sync with where data really lives.
//   - FirestoreStore (firestore-store.ts): Firebase, with offline cache, used in production
//   - MemoryStore (below): plain memory, used by the automated tests and the demo mode

import { COLLECTIONS, type Activity, type CollName, type Collections, type Id, type Op, type Project } from "./types";

export type SyncStatus = { online: boolean; pendingWrites: boolean; loaded: boolean; error: string | null };
export type FileBlob = { data: Uint8Array; mime: string };
export type ProjectDump = { project: Project; data: { [K in CollName]: Collections[K][] }; activity: Activity[] };

export interface Store {
  readonly kind: "memory" | "firestore";
  projectId: Id | null;
  version: number; // increments on every change (used to cache derived indexes)
  projects: Map<Id, Project>;
  col<K extends CollName>(name: K): Map<Id, Collections[K]>;
  /** Apply changes immediately in memory and persist them (atomically where possible). */
  write(ops: Op[]): Promise<void>;
  selectProject(id: Id): Promise<void>;
  addActivity(a: Activity): void;
  listActivity(opts: { limit: number; before?: Id | null; ref?: string | null }): Promise<Activity[]>;
  putFile(id: Id, file: FileBlob): Promise<void>;
  getFile(id: Id): Promise<FileBlob | null>;
  deleteFile(id: Id): Promise<void>;
  /** Every record of a project (for backups); loads from the source, not just the cache. */
  dumpProject(id: Id): Promise<ProjectDump>;
  /** Remove every record of a project, including files and activity. */
  purgeProject(id: Id): Promise<void>;
  status(): SyncStatus;
  subscribe(fn: () => void): () => void;
}

let lastId = 0;
/** Numeric ids that are unique across devices and roughly time-ordered. */
export function newId(): Id {
  let id = Date.now() * 1000 + Math.floor(Math.random() * 1000);
  if (id <= lastId) id = lastId + 1;
  lastId = id;
  return id;
}

export function nowTs() {
  return new Date().toISOString();
}

export class MemoryStore implements Store {
  readonly kind = "memory" as const;
  projectId: Id | null = null;
  version = 0;
  projects = new Map<Id, Project>();
  private all = new Map<Id, { [K in CollName]: Map<Id, Collections[K]> }>();
  private activity: Activity[] = [];
  private files = new Map<Id, FileBlob>();
  private listeners = new Set<() => void>();

  private bucket(pid: Id) {
    let b = this.all.get(pid);
    if (!b) {
      b = Object.fromEntries(COLLECTIONS.map((c) => [c, new Map()])) as { [K in CollName]: Map<Id, Collections[K]> };
      this.all.set(pid, b);
    }
    return b;
  }
  col<K extends CollName>(name: K): Map<Id, Collections[K]> {
    if (this.projectId === null) return new Map();
    return this.bucket(this.projectId)[name];
  }
  async write(ops: Op[]) {
    for (const op of ops) {
      if (op.coll === "projects") {
        if (op.data) this.projects.set(op.id, structuredClone(op.data));
        else this.projects.delete(op.id);
        continue;
      }
      const pid = op.project ?? this.projectId;
      if (pid === null) throw new Error("No project selected");
      const m = this.bucket(pid)[op.coll] as Map<Id, unknown>;
      if (op.data) m.set(op.id, structuredClone(op.data));
      else m.delete(op.id);
    }
    this.bump();
  }
  async selectProject(id: Id) {
    this.projectId = id;
    this.bump();
  }
  addActivity(a: Activity) {
    this.activity.push(a);
  }
  async listActivity(opts: { limit: number; before?: Id | null; ref?: string | null }) {
    return this.activity
      .filter((a) => a.project_id === this.projectId || a.project_id === null)
      .filter((a) => (opts.ref ? a.ref === opts.ref : true))
      .filter((a) => (opts.before ? a.id < opts.before : true))
      .sort((a, b) => b.id - a.id)
      .slice(0, opts.limit);
  }
  async putFile(id: Id, file: FileBlob) {
    this.files.set(id, file);
  }
  async getFile(id: Id) {
    return this.files.get(id) ?? null;
  }
  async deleteFile(id: Id) {
    this.files.delete(id);
  }
  async dumpProject(id: Id): Promise<ProjectDump> {
    const b = this.bucket(id);
    return {
      project: this.projects.get(id)!,
      data: Object.fromEntries(COLLECTIONS.map((c) => [c, [...b[c].values()]])) as ProjectDump["data"],
      activity: this.activity.filter((a) => a.project_id === id),
    };
  }
  async purgeProject(id: Id) {
    const b = this.bucket(id);
    for (const a of b.attachments.values()) this.files.delete(a.id);
    this.all.delete(id);
    this.activity = this.activity.filter((a) => a.project_id !== id);
    this.projects.delete(id);
    this.bump();
  }
  status() {
    return { online: true, pendingWrites: false, loaded: true, error: null };
  }
  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private bump() {
    this.version++;
    this.listeners.forEach((l) => l());
  }
}
