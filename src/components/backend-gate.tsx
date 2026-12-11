"use client";
import * as React from "react";
import { onAuthStateChanged, sendPasswordResetEmail, signInWithEmailAndPassword, type User as FbUser } from "firebase/auth";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { FirestoreStore } from "@/engine/firestore-store";
import { MemoryStore, type Store, type SyncStatus } from "@/engine/store";
import { ensureProject } from "@/engine/router";
import { env } from "@/engine/env";
import type { User } from "@/engine/types";
import { DEMO_MODE, FIREBASE_CONFIG, firebase } from "@/lib/firebase";
import { refreshAll, setBackend } from "@/lib/client";
import { compressImage } from "@/lib/compress";
import { asset } from "@/lib/paths";

const SyncCtx = React.createContext<SyncStatus & { kind: Store["kind"] | null; email: string | null }>({ online: true, pendingWrites: false, loaded: false, error: null, kind: null, email: null });
export const useSync = () => React.useContext(SyncCtx);

env.loadFont = async (name) => new Uint8Array(await (await fetch(asset(`/fonts/${name}`))).arrayBuffer());
env.compressImage = (data, mime) => compressImage(new Blob([data as BlobPart], { type: mime }));

function remembered(): number | null {
  try {
    const v = Number(localStorage.getItem("gh_project"));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

async function start(store: Store, user: User) {
  const want = remembered();
  if (want && store.projects.get(want) && !store.projects.get(want)!.deleted_at) await store.selectProject(want);
  await ensureProject(store, user);
  setBackend({ store, user });
}

function Splash({ text }: { text: string }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
      <img src={asset("/icon.svg")} alt="" className="h-10 w-10" />
      <span className="flex items-center gap-2">
        <Loader2 className="h-4 w-4 animate-spin" /> {text}
      </span>
    </div>
  );
}

/** Signs in (Firebase) or starts demo mode, loads the data, then renders the app. */
export function BackendGate({ children }: { children: React.ReactNode }) {
  const [phase, setPhase] = React.useState<"init" | "signed-out" | "loading" | "ready" | "unconfigured">("init");
  const [store, setStore] = React.useState<Store | null>(null);
  const [email, setEmail] = React.useState<string | null>(null);
  const [, force] = React.useReducer((x: number) => x + 1, 0);

  React.useEffect(() => {
    if ("serviceWorker" in navigator && location.protocol !== "file:") {
      navigator.serviceWorker.register(asset("/sw.js"), { scope: asset("/") }).catch(() => {});
    }
    if (DEMO_MODE) {
      const s = new MemoryStore();
      const user: User = { id: "demo", username: "demo", display_name: "Demo user", email: null };
      start(s, user).then(() => (setStore(s), setPhase("ready")));
      return;
    }
    if (!FIREBASE_CONFIG) {
      setPhase("unconfigured");
      return;
    }
    const { auth, db } = firebase();
    let current: FirestoreStore | null = null;
    return onAuthStateChanged(auth, async (u: FbUser | null) => {
      current?.close();
      current = null;
      setBackend(null);
      if (!u) {
        setStore(null);
        setPhase("signed-out");
        return;
      }
      setPhase("loading");
      setEmail(u.email);
      const s = new FirestoreStore(db);
      current = s;
      await s.ready();
      const user: User = { id: u.uid, username: u.email ?? u.uid, display_name: u.displayName, email: u.email };
      await start(s, user);
      setStore(s);
      setPhase("ready");
    });
  }, []);

  // Live updates: changes from your other devices refresh every open screen.
  React.useEffect(() => {
    if (!store) return;
    let t: ReturnType<typeof setTimeout> | null = null;
    let lastProject = store.projectId;
    const un = store.subscribe(() => {
      force();
      if (store.projectId !== lastProject) {
        lastProject = store.projectId;
        try {
          if (store.projectId) localStorage.setItem("gh_project", String(store.projectId));
        } catch {}
      }
      if (t) clearTimeout(t);
      t = setTimeout(() => refreshAll(), 250);
    });
    const onNet = () => force();
    window.addEventListener("online", onNet);
    window.addEventListener("offline", onNet);
    return () => {
      un();
      window.removeEventListener("online", onNet);
      window.removeEventListener("offline", onNet);
    };
  }, [store]);

  if (phase === "unconfigured") return <Unconfigured />;
  if (phase === "signed-out") return <SignIn />;
  if (phase !== "ready" || !store) return <Splash text={phase === "loading" ? "Loading your records…" : "Starting…"} />;
  const st = store.status();
  return <SyncCtx.Provider value={{ ...st, kind: store.kind, email }}>{children}</SyncCtx.Provider>;
}

function SignIn() {
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [info, setInfo] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await signInWithEmailAndPassword(firebase().auth, email.trim(), password);
    } catch (err) {
      const code = (err as { code?: string }).code ?? "";
      setError(
        /invalid-credential|wrong-password|user-not-found|invalid-email/.test(code)
          ? "Wrong email or password."
          : code.includes("too-many-requests")
            ? "Too many attempts. Wait a few minutes, or reset your password."
            : code.includes("network")
              ? "No internet connection. Signing in needs internet once; after that the app works offline."
              : (err as Error).message,
      );
      setLoading(false);
    }
  };
  const reset = async () => {
    if (!email.trim()) return setError("Type your email above first, then tap “Forgot password”.");
    try {
      await sendPasswordResetEmail(firebase().auth, email.trim());
      setInfo("Password reset email sent. Check your inbox (and spam folder).");
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  };
  return (
    <div className="flex min-h-dvh items-center justify-center bg-muted/40 px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center justify-center gap-2 text-lg font-semibold">
          <img src={asset("/icon.svg")} alt="" className="h-8 w-8" /> Ghar Hisab
        </div>
        <div className="rounded-xl border bg-card p-6 shadow-sm">
          <h1 className="text-lg font-semibold">Sign in</h1>
          <p className="mb-5 mt-1 text-sm text-muted-foreground">Use the email and password you added in Firebase.</p>
          <form onSubmit={submit} className="space-y-4">
            <Field label="Email" htmlFor="email">
              <Input id="email" type="email" autoComplete="username" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
            </Field>
            <Field label="Password" htmlFor="password">
              <Input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </Field>
            {error && <p className="rounded-md bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
            {info && <p className="rounded-md bg-success/10 px-3 py-2 text-sm text-success">{info}</p>}
            <Button type="submit" className="w-full" loading={loading}>
              Sign in
            </Button>
            <button type="button" onClick={reset} className="w-full text-center text-xs text-muted-foreground hover:text-foreground hover:underline">
              Forgot password?
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

function Unconfigured() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-3 px-6 text-sm">
      <h1 className="text-lg font-semibold">Almost there — Firebase isn’t connected yet</h1>
      <p className="text-muted-foreground">
        This copy of Ghar Hisab was built without a Firebase configuration. In your GitHub repository, open Settings → Secrets and variables → Actions, add a secret named{" "}
        <code className="rounded bg-muted px-1">FIREBASE_CONFIG</code> containing the config snippet from Firebase (Project settings → Your apps), then re-run the “Deploy” workflow under the Actions tab.
      </p>
      <p className="text-muted-foreground">SETUP.md in the project explains every step.</p>
    </div>
  );
}
