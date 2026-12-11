"use client";
import * as React from "react";
import useSWR from "swr";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import {
  Check, Database, Download, FileSpreadsheet, KeyRound, Monitor, Moon, Pencil, Plus, ShieldCheck, Sparkles, Sun, Trash2, Upload, Users,
} from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { MoneyInput } from "@/components/ui/money-input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/misc";
import { useConfirm } from "@/components/ui/confirm";
import { PageHeader, Money } from "@/components/common";
import { useMe } from "@/lib/hooks";
import { useRouter } from "next/navigation";
import { EmailAuthProvider, reauthenticateWithCredential, updatePassword } from "firebase/auth";
import { DEMO_MODE, firebase } from "@/lib/firebase";
import { useSync } from "@/components/backend-gate";
import { api, downloadFile, refreshAll } from "@/lib/client";
import { formatINR, parseINR } from "@/lib/money";
import { formatDate, formatDateTime } from "@/lib/dates";
import { cn, formatBytes } from "@/lib/utils";

export default function SettingsPage() {
  const [tab, setTab] = React.useState("backup");
  React.useEffect(() => {
    const t = new URLSearchParams(location.search).get("tab");
    if (t) setTab(t);
  }, []);
  return (
    <>
      <PageHeader title="Settings & backup" description="Keep your records safe, bring in old data, and manage projects and access." />
      <Tabs value={tab} onValueChange={(t) => (setTab(t), history.replaceState(null, "", `?tab=${t}`))}>
        <TabsList className="max-w-full">
          <TabsTrigger value="backup"><Database /> Backup</TabsTrigger>
          <TabsTrigger value="import"><FileSpreadsheet /> Import</TabsTrigger>
          <TabsTrigger value="projects"><Sparkles /> Projects</TabsTrigger>
          <TabsTrigger value="account"><KeyRound /> Account</TabsTrigger>
          <TabsTrigger value="appearance"><Sun /> Appearance</TabsTrigger>
        </TabsList>
        <TabsContent value="backup"><BackupTab /></TabsContent>
        <TabsContent value="import"><ImportTab /></TabsContent>
        <TabsContent value="projects"><ProjectsTab /></TabsContent>
        <TabsContent value="account"><AccountTab /></TabsContent>
        <TabsContent value="appearance"><AppearanceTab /></TabsContent>
      </Tabs>
    </>
  );
}

function BackupTab() {
  const confirm = useConfirm();
  const sync = useSync();
  const [busy, setBusy] = React.useState<string | null>(null);
  const [progress, setProgress] = React.useState<string | null>(null);
  const [last, setLast] = React.useState<string | null>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    try {
      setLast(localStorage.getItem("gh_last_backup"));
    } catch {}
  }, [busy]);
  const days = last ? Math.floor((Date.now() - new Date(last).getTime()) / 86400000) : null;

  const download = async () => {
    setBusy("dl");
    try {
      await downloadFile("/api/backup");
      toast.success("Backup downloaded. Keep a copy on Google Drive, a pen drive or email.");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const restore = async (file: File) => {
    const ok = await confirm({
      title: "Restore this backup?",
      description: (
        <>
          <p>All current records in the cloud will be <strong>replaced</strong> by the contents of “{file.name}”.</p>
          <p className="mt-2">A backup of your current data is downloaded first, so you can undo this. Backups from the laptop version work too.</p>
        </>
      ),
      confirmText: "Replace my data",
      destructive: true,
    });
    if (!ok) return;
    setBusy("restore");
    try {
      setProgress("Saving a safety copy of your current data…");
      await downloadFile("/api/backup");
      setProgress("Restoring… keep this page open.");
      const fd = new FormData();
      fd.set("file", file);
      const r = await api<{ counts: Record<string, number>; files: number; warnings: string[]; backupDate: string }>("POST", "/api/backup/restore", fd);
      toast.success(`Restored backup from ${formatDateTime(r.backupDate)}: ${r.counts.expenses} expenses, ${r.counts.payments} payments, ${r.files} receipts.`);
      r.warnings.slice(0, 5).forEach((w) => toast.warning(w));
      await refreshAll();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
      setProgress(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader title="Full backup" description="One .zip file with every record of every project — sections, expenses, payments, advances, suppliers, attendance, history — and all receipt photos." />
        <CardContent className="space-y-3">
          <Button onClick={download} loading={busy === "dl"}><Download /> Download full backup</Button>
          <p className={cn("text-sm", days !== null && days > 7 ? "text-warning" : "text-muted-foreground")}>
            {last ? `Last downloaded on this device ${formatDateTime(last)}${days !== null && days > 7 ? ` — ${days} days ago. Time for a fresh one.` : ""}` : "No backup downloaded on this device yet."}
          </p>
          <p className="text-xs text-muted-foreground">The free Firebase plan doesn’t keep backups for you. Download one every week and keep it somewhere safe.</p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader title="Restore from backup" description="Replace the cloud data with a backup .zip — from this app or from the laptop version." />
        <CardContent className="space-y-2">
          <input ref={fileRef} type="file" accept=".zip,application/zip" className="hidden" onChange={(e) => e.target.files?.[0] && restore(e.target.files[0])} />
          <Button variant="outline" onClick={() => fileRef.current?.click()} loading={busy === "restore"}><Upload /> Choose backup file…</Button>
          {progress && <p className="text-sm text-muted-foreground">{progress}</p>}
        </CardContent>
      </Card>
      <Card className="lg:col-span-2">
        <CardHeader title="Where your data is" />
        <CardContent className="space-y-1.5 text-sm text-muted-foreground">
          <p>{sync.kind === "memory" ? "Demo mode — nothing is being saved." : "Your records are stored in your own Firebase project (Cloud Firestore) and cached on each device you sign in from, so the app also works offline."}</p>
          <p>Receipt photos are shrunk to about 300 KB each and stored in the same database. PDFs must be under 0.9 MB.</p>
          <p>Status: {sync.error ? <span className="text-danger">{sync.error}</span> : !sync.online ? "offline — changes will sync later" : sync.pendingWrites ? "syncing…" : "all changes saved"}.</p>
        </CardContent>
      </Card>
    </div>
  );
}

type Preview = { rows: { line: number; status: "ok" | "error" | "duplicate"; message?: string; date?: string; title?: string; category?: string; amount_paise?: number; paid_paise?: number; supplier?: string }[]; counts: { total: number; ok: number; duplicates: number; errors: number }; created: number };

function ImportTab() {
  const [file, setFile] = React.useState<File | null>(null);
  const [preview, setPreview] = React.useState<Preview | null>(null);
  const [inclDup, setInclDup] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const run = async (dryRun: boolean, f = file) => {
    if (!f) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.set("file", f);
      fd.set("dryRun", dryRun ? "1" : "0");
      fd.set("includeDuplicates", inclDup ? "1" : "0");
      const r = await api<Preview>("POST", "/api/import", fd);
      if (dryRun) setPreview(r);
      else {
        toast.success(`Imported ${r.created} expense${r.created === 1 ? "" : "s"}`);
        setPreview(null);
        setFile(null);
        await refreshAll();
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const importable = preview ? preview.counts.ok + (inclDup ? preview.counts.duplicates : 0) : 0;
  return (
    <Card>
      <CardHeader title="Import from Excel or CSV" description="Bring in expenses from your old spreadsheet. New sections, subsections and suppliers are created automatically. You’ll see a preview before anything is saved." />
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => downloadFile("/api/import/template").catch((e) => toast.error(e.message))}><Download /> Download template (.xlsx)</Button>
          <label className="inline-flex">
            <input type="file" accept=".xlsx,.csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0] ?? null; setFile(f); setPreview(null); if (f) run(true, f); e.target.value = ""; }} />
            <span className={cn("inline-flex h-9 cursor-pointer items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90", busy && "opacity-50")}><Upload className="h-4 w-4" /> Choose file to import</span>
          </label>
        </div>
        <p className="text-xs text-muted-foreground">Columns recognised: Date, Expense, Section, Subsection (or Category as “Section › Sub”), Amount, Quantity, Unit, Price per unit, Amount paid, Supplier, Payment method, Cost type, Description, Remarks, Tags, Due date. Dates as DD/MM/YYYY.</p>
        {busy && !preview && <Spinner label="Reading file…" />}
        {preview && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-medium">{file?.name}:</span>
              <Badge variant="success">{preview.counts.ok} ready</Badge>
              <Badge variant="warning">{preview.counts.duplicates} possible duplicates</Badge>
              <Badge variant="danger">{preview.counts.errors} with errors (skipped)</Badge>
            </div>
            <div className="max-h-[420px] overflow-auto rounded-md border">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-muted text-muted-foreground">
                  <tr><th className="px-2 py-1.5 text-left">Row</th><th className="px-2 py-1.5 text-left">Status</th><th className="px-2 py-1.5 text-left">Date</th><th className="px-2 py-1.5 text-left">Expense</th><th className="px-2 py-1.5 text-left">Section</th><th className="px-2 py-1.5 text-right">Amount</th><th className="px-2 py-1.5 text-right">Paid</th><th className="px-2 py-1.5 text-left">Supplier</th></tr>
                </thead>
                <tbody>
                  {preview.rows.map((r) => (
                    <tr key={r.line} className={cn("border-t", r.status === "error" && "bg-danger/5", r.status === "duplicate" && "bg-warning/5")}>
                      <td className="px-2 py-1">{r.line}</td>
                      <td className="px-2 py-1">{r.status === "ok" ? <Badge variant="success">OK</Badge> : <span className={r.status === "error" ? "text-danger" : "text-warning"}>{r.message}</span>}</td>
                      <td className="px-2 py-1">{r.date ? formatDate(r.date) : ""}</td>
                      <td className="px-2 py-1">{r.title}</td>
                      <td className="px-2 py-1">{r.category}</td>
                      <td className="px-2 py-1 text-right tabular">{r.amount_paise != null && !Number.isNaN(r.amount_paise) ? formatINR(r.amount_paise) : ""}</td>
                      <td className="px-2 py-1 text-right tabular">{r.paid_paise ? formatINR(r.paid_paise) : ""}</td>
                      <td className="px-2 py-1">{r.supplier}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {preview.counts.duplicates > 0 && (
              <label className="flex items-center gap-2 text-sm"><Checkbox checked={inclDup} onCheckedChange={(v) => setInclDup(!!v)} /> Import possible duplicates too</label>
            )}
            <div className="flex gap-2">
              <Button onClick={() => run(false)} loading={busy} disabled={!importable}><Check /> Import {importable} expense{importable === 1 ? "" : "s"}</Button>
              <Button variant="ghost" onClick={() => (setPreview(null), setFile(null))}>Cancel</Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

type ProjectRow = { id: number; name: string; budget_paise: number | null; start_date: string | null; notes: string | null; is_sample: number; expense_count: number | null; spent: number | null };

function ProjectsTab() {
  const router = useRouter();
  const { data } = useSWR<{ projects: ProjectRow[]; current: number }>("/api/projects");
  const confirm = useConfirm();
  const [edit, setEdit] = React.useState<ProjectRow | "new" | null>(null);
  const [busy, setBusy] = React.useState(false);
  const select = async (id: number) => {
    await api("POST", "/api/projects/select", { id });
    await refreshAll();
    router.push("/");
  };
  const del = async (p: ProjectRow) => {
    if (!(await confirm({ title: `Delete “${p.name}”?`, description: `Its ${p.expense_count} expense(s) and everything else in it move to the recycle bin. You can restore the project from there.`, confirmText: "Delete project", destructive: true }))) return;
    try {
      await api("DELETE", `/api/projects/${p.id}`);
      await refreshAll();
      toast.success("Project moved to recycle bin");
      if (data?.current === p.id) router.push("/");
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  if (!data) return <Spinner />;
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title="Projects" description="Keep each construction project separate — e.g. a second house or a renovation later." action={<Button size="sm" onClick={() => setEdit("new")}><Plus /> New project</Button>} />
        <CardContent className="px-0 sm:px-0">
          <ul className="divide-y">
            {data.projects.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{p.name} {p.id === data.current && <Badge variant="success">Current</Badge>} {!!p.is_sample && <Badge variant="warning">Sample data</Badge>}</p>
                  <p className="text-xs text-muted-foreground">
                    {p.expense_count !== null ? <>{p.expense_count} expenses · <Money paise={p.spent} /> spent</> : "Open the project to see its totals"}
                    {p.budget_paise ? ` · budget ${formatINR(p.budget_paise, { compact: true })}` : ""}{p.start_date ? ` · started ${formatDate(p.start_date)}` : ""}
                  </p>
                </div>
                {p.id !== data.current && <Button size="sm" variant="outline" onClick={() => select(p.id)}>Open</Button>}
                <Button size="icon-sm" variant="ghost" onClick={() => setEdit(p)} aria-label="Edit"><Pencil /></Button>
                <Button size="icon-sm" variant="ghost" className="text-danger" onClick={() => del(p)} aria-label="Delete"><Trash2 /></Button>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      <Card>
        <CardHeader title="Sample data" description="Creates a separate “Sample House (demo)” project with realistic expenses, payments, an advance and attendance so you can explore. It never mixes with your real project — delete it here when done." />
        <CardContent>
          <Button variant="outline" loading={busy} onClick={async () => {
            setBusy(true);
            try {
              await api("POST", "/api/sample");
              await refreshAll();
              toast.success("Sample project created and opened");
              router.push("/");
            } catch (e) {
              toast.error((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}><Sparkles /> Create sample project</Button>
        </CardContent>
      </Card>
      <ProjectDialog target={edit} onClose={() => setEdit(null)} />
    </div>
  );
}

function ProjectDialog({ target, onClose }: { target: ProjectRow | "new" | null; onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = React.useState("");
  const [budget, setBudget] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    if (!target) return;
    if (target === "new") (setName(""), setBudget(""), setNotes(""));
    else (setName(target.name), setBudget(target.budget_paise != null ? formatINR(target.budget_paise, { symbol: false, compact: true }) : ""), setNotes(target.notes ?? ""));
  }, [target]);
  if (!target) return null;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={target === "new" ? "New project" : `Edit ${target.name}`}>
        <form className="space-y-4" onSubmit={async (e) => {
          e.preventDefault();
          const b = budget.trim() ? parseINR(budget) : null;
          if (!name.trim()) return toast.error("Name is required");
          if (b !== null && Number.isNaN(b)) return toast.error("Invalid budget");
          setBusy(true);
          try {
            if (target === "new") {
              await api("POST", "/api/projects", { name: name.trim(), budget_paise: b, notes: notes.trim() || null });
              await refreshAll();
              toast.success("Project created and opened");
              router.push("/");
            } else {
              await api("PATCH", `/api/projects/${target.id}`, { name: name.trim(), budget_paise: b, notes: notes.trim() || null });
              await refreshAll();
              toast.success("Project saved");
            }
            onClose();
          } catch (err) {
            toast.error((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}>
          <Field label="Name" required><Input value={name} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
          <Field label="Overall budget" hint="Optional"><MoneyInput value={budget} onValueChange={setBudget} /></Field>
          <Field label="Notes"><Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Plot no., address…" /></Field>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" loading={busy}>Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AccountTab() {
  const { data: me } = useMe();
  const [pw, setPw] = React.useState({ current: "", next: "", confirm: "" });
  const [busy, setBusy] = React.useState(false);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader title="Change password" description={`Signed in as ${me?.user.email ?? me?.user.username ?? ""}`} />
        <CardContent>
          <form className="space-y-3" onSubmit={async (e) => {
            e.preventDefault();
            if (pw.next !== pw.confirm) return toast.error("New passwords don’t match");
            if (pw.next.length < 8) return toast.error("Use at least 8 characters");
            setBusy(true);
            try {
              const u = firebase().auth.currentUser;
              if (!u || !u.email) throw new Error("Please sign in again.");
              await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, pw.current));
              await updatePassword(u, pw.next);
              toast.success("Password changed");
              setPw({ current: "", next: "", confirm: "" });
            } catch (err) {
              const code = (err as { code?: string }).code ?? "";
              toast.error(/invalid-credential|wrong-password/.test(code) ? "Current password is wrong." : (err as Error).message);
            } finally {
              setBusy(false);
            }
          }}>
            <Field label="Current password"><Input type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} required /></Field>
            <Field label="New password" hint="At least 8 characters"><Input type="password" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} required minLength={8} /></Field>
            <Field label="Confirm new password"><Input type="password" autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} required /></Field>
            <Button type="submit" loading={busy} disabled={DEMO_MODE}><ShieldCheck /> Change password</Button>
          </form>
        </CardContent>
      </Card>
      <Card>
        <CardHeader title="Give a family member access" description="Everyone with access sees and edits the same records." />
        <CardContent>
          <ol className="list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
            <li>In the Firebase console, open <strong>Authentication → Users → Add user</strong> and enter their email and a password.</li>
            <li>Open <strong>Firestore Database → Rules</strong> and add their email to the list at the top, next to yours. Click <strong>Publish</strong>.</li>
            <li>They open the same website address and sign in.</li>
          </ol>
          <p className="mt-3 text-xs text-muted-foreground">To remove someone, delete them in Authentication → Users and take their email out of the rules.</p>
        </CardContent>
      </Card>
    </div>
  );
}

function AppearanceTab() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);
  return (
    <Card>
      <CardHeader title="Theme" description="Light, dark, or follow your device." />
      <CardContent className="flex flex-wrap gap-2">
        {[["light", "Light", Sun], ["dark", "Dark", Moon], ["system", "System", Monitor]].map(([v, l, I]) => {
          const Icon = I as typeof Sun;
          return (
            <button key={v as string} onClick={() => setTheme(v as string)} className={cn("flex w-32 flex-col items-center gap-2 rounded-lg border p-4 text-sm", mounted && theme === v ? "border-primary bg-primary/5 text-primary" : "hover:bg-accent")}>
              <Icon className="h-5 w-5" /> {l as string}
            </button>
          );
        })}
      </CardContent>
      <CardContent className="border-t text-sm text-muted-foreground">
        Formats used everywhere: Indian Rupees (₹) with lakh/crore grouping (₹1,25,000.00) and dates as DD/MM/YYYY. Press <kbd className="rounded border bg-muted px-1.5 text-xs">N</kbd> on any page to add an expense.
      </CardContent>
    </Card>
  );
}
