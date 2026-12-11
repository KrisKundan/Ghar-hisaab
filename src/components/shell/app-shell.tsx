"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import * as Dialog from "@radix-ui/react-dialog";
import { toast } from "sonner";
import {
  Building2, Check, ChevronRight, CloudOff, RefreshCw, ChevronsUpDown, LogOut, Menu, Monitor, Moon, PanelLeftClose, PanelLeftOpen, Plus, Sun, User,
} from "lucide-react";
import { NAV, TOOLS, isActive, titleFor } from "./nav";
import { SheetContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown";
import { Tip } from "@/components/ui/tooltip";
import { ConfirmProvider } from "@/components/ui/confirm";
import { QuickAdd } from "@/components/expenses/quick-add";
import { useMe } from "@/lib/hooks";
import { api, refreshAll } from "@/lib/client";
import { asset } from "@/lib/paths";
import { DEMO_MODE, firebase } from "@/lib/firebase";
import { signOut } from "firebase/auth";
import { useSync } from "@/components/backend-gate";
import { cn } from "@/lib/utils";

type Crumb = { label: string; href?: string };
const CrumbCtx = React.createContext<(c: Crumb[] | null) => void>(() => {});
const QuickAddCtx = React.createContext<(preset?: { categoryId?: number }) => void>(() => {});

/** Pages call this to append their own breadcrumb (e.g. an expense title). */
export function useCrumbs(c: Crumb[] | null) {
  const set = React.useContext(CrumbCtx);
  const key = JSON.stringify(c);
  React.useEffect(() => {
    set(c);
    return () => set(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, set]);
}
export const useQuickAdd = () => React.useContext(QuickAddCtx);

function NavLinks({ collapsed, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const item = (n: (typeof NAV)[number] | (typeof TOOLS)[number]) => {
    const active = isActive(pathname, n.href);
    const link = (
      <Link
        key={n.href}
        href={n.href}
        onClick={onNavigate}
        className={cn(
          "group flex items-center gap-3 rounded-md px-2.5 py-2 text-[13.5px] font-medium transition-colors",
          active ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-accent hover:text-foreground",
          collapsed && "justify-center px-0",
        )}
      >
        <n.icon className={cn("h-[18px] w-[18px] shrink-0", active ? "text-primary" : "text-muted-foreground group-hover:text-foreground")} />
        {!collapsed && <span className="truncate">{n.label}</span>}
      </Link>
    );
    return collapsed ? (
      <Tip key={n.href} content={n.label} side="right">
        {link}
      </Tip>
    ) : (
      link
    );
  };
  return (
    <nav className="flex flex-col gap-0.5">
      {NAV.map(item)}
      <div className={cn("mb-1 mt-4 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/70", collapsed && "sr-only")}>Tools</div>
      {collapsed && <div className="my-2 h-px bg-border" />}
      {TOOLS.map(item)}
    </nav>
  );
}

function ProjectSwitcher({ collapsed }: { collapsed?: boolean }) {
  const { data } = useMe();
  const router = useRouter();
  const select = async (id: number) => {
    await api("POST", "/api/projects/select", { id });
    await refreshAll();
    router.refresh();
    toast.success("Switched project");
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className={cn("flex w-full items-center gap-2.5 rounded-md border bg-background/60 p-2 text-left hover:bg-accent", collapsed && "justify-center border-0 bg-transparent")}>
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <Building2 className="h-4 w-4" />
          </span>
          {!collapsed && (
            <>
              <span className="min-w-0 flex-1">
                <span className="block text-[11px] text-muted-foreground">Project</span>
                <span className="block truncate text-sm font-semibold">{data?.project?.name ?? "…"}</span>
              </span>
              <ChevronsUpDown className="h-4 w-4 text-muted-foreground" />
            </>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-60">
        <DropdownMenuLabel>Projects</DropdownMenuLabel>
        {data?.projects.map((p) => (
          <DropdownMenuItem key={p.id} onSelect={() => p.id !== data.project.id && select(p.id)}>
            <Check className={cn(p.id === data.project.id ? "opacity-100" : "opacity-0")} />
            <span className="truncate">{p.name}</span>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => router.push("/settings?tab=projects")}>
          <Plus /> Manage projects
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ThemeMenu() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);
  const Icon = !mounted ? Sun : theme === "dark" ? Moon : theme === "light" ? Sun : Monitor;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Theme">
          <Icon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        {[
          ["light", "Light", Sun],
          ["dark", "Dark", Moon],
          ["system", "System", Monitor],
        ].map(([v, l, I]) => {
          const Ico = I as typeof Sun;
          return (
            <DropdownMenuItem key={v as string} onSelect={() => setTheme(v as string)}>
              <Ico /> {l as string}
              {mounted && theme === v && <Check className="ml-auto" />}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Shows when you're offline, still syncing, or when Firebase reports a problem. */
function SyncBadge() {
  const s = useSync();
  let tone = "", label = "", tip = "";
  if (s.kind === "memory") (tone = "bg-warning/15 text-warning"), (label = "Demo"), (tip = "Demo mode: nothing is saved. Refreshing the page clears everything.");
  else if (s.error) (tone = "bg-danger/10 text-danger"), (label = "Sync problem"), (tip = s.error);
  else if (!s.online) (tone = "bg-warning/15 text-warning"), (label = "Offline"), (tip = "You're offline. Changes are saved on this device and will sync when you're back online.");
  else if (s.pendingWrites) (tone = "bg-info/10 text-info"), (label = "Syncing…"), (tip = "Sending your latest changes to the cloud.");
  if (!label) return null;
  const Icon = s.error || !s.online ? CloudOff : RefreshCw;
  return (
    <Tip content={tip} side="bottom">
      <span className={cn("flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium", tone)} tabIndex={0}>
        <Icon className={cn("h-3.5 w-3.5", label === "Syncing…" && "animate-spin")} />
        <span className="hidden sm:inline">{label}</span>
      </span>
    </Tip>
  );
}

function UserMenu() {
  const { data } = useMe();
  const logout = async () => {
    if (DEMO_MODE) return location.reload();
    await signOut(firebase().auth);
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Account">
          <User />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-52">
        <DropdownMenuLabel>Signed in as {data?.user.email || data?.user.display_name || data?.user.username}</DropdownMenuLabel>
        <DropdownMenuItem asChild>
          <Link href="/settings?tab=account">
            <User /> Account & password
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={logout}>
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = React.useState(false);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [extraCrumbs, setExtraCrumbs] = React.useState<Crumb[] | null>(null);
  const [quick, setQuick] = React.useState<{ open: boolean; categoryId?: number }>({ open: false });

  React.useEffect(() => {
    try {
      setCollapsed(localStorage.getItem("gh_sidebar") === "1");
    } catch {}
  }, []);
  const toggle = () => {
    setCollapsed((c) => {
      try {
        localStorage.setItem("gh_sidebar", c ? "0" : "1");
      } catch {}
      return !c;
    });
  };
  React.useEffect(() => setMobileOpen(false), [pathname]);

  const openQuick = React.useCallback((preset?: { categoryId?: number }) => setQuick({ open: true, categoryId: preset?.categoryId }), []);
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === "n" && !e.metaKey && !e.ctrlKey && !e.altKey && !/input|textarea|select/i.test(t.tagName) && !t.isContentEditable) {
        e.preventDefault();
        openQuick();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openQuick]);

  const base: Crumb[] = titleFor(pathname);
  const crumbs: Crumb[] = extraCrumbs ? [...(base.length > 1 ? base.slice(0, -1) : base), ...extraCrumbs] : base;

  return (
    <ConfirmProvider>
      <CrumbCtx.Provider value={setExtraCrumbs}>
        <QuickAddCtx.Provider value={openQuick}>
          <div className="flex min-h-dvh">
            {/* Desktop sidebar */}
            <aside className={cn("no-print sticky top-0 hidden h-dvh shrink-0 flex-col border-r bg-card transition-[width] duration-200 lg:flex", collapsed ? "w-[68px]" : "w-64")}>
              <div className={cn("flex items-center gap-2 px-4 pb-2 pt-4", collapsed && "justify-center px-2")}>
                {!collapsed && (
                  <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
                    <img src={asset("/icon.svg")} alt="" className="h-6 w-6" />
                    Ghar Hisab
                  </Link>
                )}
                <Button variant="ghost" size="icon-sm" onClick={toggle} className={cn(!collapsed && "ml-auto")} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
                  {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
                </Button>
              </div>
              <div className={cn("px-3 pb-3", collapsed && "px-2")}>
                <ProjectSwitcher collapsed={collapsed} />
              </div>
              <div className={cn("flex-1 overflow-y-auto px-3 pb-4 scrollbar-thin", collapsed && "px-2")}>
                <NavLinks collapsed={collapsed} />
              </div>
            </aside>

            {/* Mobile sidebar */}
            <Dialog.Root open={mobileOpen} onOpenChange={setMobileOpen}>
              <SheetContent className="flex flex-col">
                <div className="flex items-center gap-2 px-4 pb-2 pt-4 font-semibold">
                  <img src={asset("/icon.svg")} alt="" className="h-6 w-6" /> Ghar Hisab
                </div>
                <div className="px-3 pb-3">
                  <ProjectSwitcher />
                </div>
                <div className="flex-1 overflow-y-auto px-3 pb-6">
                  <NavLinks onNavigate={() => setMobileOpen(false)} />
                </div>
              </SheetContent>
            </Dialog.Root>

            <div className="flex min-w-0 flex-1 flex-col">
              <header className="no-print sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/85 px-3 backdrop-blur sm:px-5">
                <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu">
                  <Menu />
                </Button>
                <nav aria-label="Breadcrumb" className="flex min-w-0 flex-1 items-center gap-1 text-sm">
                  <Link href="/" className="hidden shrink-0 text-muted-foreground hover:text-foreground sm:inline">
                    Home
                  </Link>
                  {crumbs.map((c, i) => (
                    <React.Fragment key={i}>
                      <ChevronRight className={cn("h-3.5 w-3.5 shrink-0 text-muted-foreground/60", i === 0 && "hidden sm:block")} />
                      {c.href && i < crumbs.length - 1 ? (
                        <Link href={c.href} className="truncate text-muted-foreground hover:text-foreground">
                          {c.label}
                        </Link>
                      ) : (
                        <span className="truncate font-medium">{c.label}</span>
                      )}
                    </React.Fragment>
                  ))}
                </nav>
                <Button size="sm" className="hidden sm:inline-flex" onClick={() => openQuick()}>
                  <Plus /> Quick add
                </Button>
                <SyncBadge />
                <ThemeMenu />
                <UserMenu />
              </header>
              <main className="mx-auto w-full max-w-[1400px] flex-1 px-3 py-4 pb-28 sm:px-5 sm:py-6 print-full">{children}</main>
            </div>
          </div>

          {/* Floating add button (every page) */}
          {pathname.replace(/\/$/, "") !== "/expenses/new" && (
            <button
              onClick={() => openQuick()}
              className="no-print fixed bottom-5 right-5 z-40 flex h-14 items-center gap-2 rounded-full bg-primary px-5 text-primary-foreground shadow-lg shadow-primary/30 transition-transform hover:scale-[1.03] active:scale-95 sm:bottom-6 sm:right-6"
              style={{ marginBottom: "env(safe-area-inset-bottom)" }}
              aria-label="Add expense"
            >
              <Plus className="h-5 w-5" />
              <span className="text-sm font-semibold">Add expense</span>
            </button>
          )}
          <QuickAdd open={quick.open} categoryId={quick.categoryId} onOpenChange={(o) => setQuick((q) => ({ ...q, open: o }))} />
        </QuickAddCtx.Provider>
      </CrumbCtx.Provider>
    </ConfirmProvider>
  );
}
