import {
  LayoutDashboard, ReceiptText, CirclePlus, FolderTree, PiggyBank, Truck, HardHat, Clock, Paperclip, ChartColumn, Trash2, Settings,
  CalendarDays, TrendingUp, History,
} from "lucide-react";

export const NAV = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/expenses", label: "All Expenses", icon: ReceiptText },
  { href: "/expenses/new", label: "Add Expense", icon: CirclePlus },
  { href: "/sections", label: "Sections", icon: FolderTree },
  { href: "/budget", label: "Budget", icon: PiggyBank },
  { href: "/suppliers", label: "Suppliers & Contractors", icon: Truck },
  { href: "/labour", label: "Labour", icon: HardHat },
  { href: "/pending", label: "Pending Payments", icon: Clock },
  { href: "/receipts", label: "Bills & Receipts", icon: Paperclip },
  { href: "/reports", label: "Reports & Analytics", icon: ChartColumn },
  { href: "/trash", label: "Recycle Bin", icon: Trash2 },
  { href: "/settings", label: "Settings & Backup", icon: Settings },
] as const;

export const TOOLS = [
  { href: "/calendar", label: "Expense Calendar", icon: CalendarDays },
  { href: "/materials", label: "Material Prices", icon: TrendingUp },
  { href: "/activity", label: "Activity History", icon: History },
] as const;

export function isActive(pathname: string, href: string) {
  const path = pathname.replace(/\/$/, "") || "/";
  if (href === "/") return path === "/";
  if (href === "/expenses") return path === "/expenses" || path === "/expenses/view";
  return path === href || path.startsWith(href + "/");
}

export function titleFor(raw: string): { label: string; href: string }[] {
  const all = [...NAV, ...TOOLS];
  const pathname = raw.replace(/\/$/, "") || "/";
  if (pathname === "/") return [{ label: "Overview", href: "/" }];
  if (pathname === "/expenses/view") return [{ label: "All Expenses", href: "/expenses" }, { label: "Expense", href: pathname }];
  if (pathname === "/suppliers/view") return [{ label: "Suppliers & Contractors", href: "/suppliers" }, { label: "Details", href: pathname }];
  const hit = all.find((n) => n.href === pathname) ?? all.find((n) => n.href !== "/" && pathname.startsWith(n.href));
  return hit ? [{ label: hit.label, href: hit.href }] : [];
}
