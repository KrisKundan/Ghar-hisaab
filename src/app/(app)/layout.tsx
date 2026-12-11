"use client";
import { BackendGate } from "@/components/backend-gate";
import { AppShell } from "@/components/shell/app-shell";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <BackendGate>
      <AppShell>{children}</AppShell>
    </BackendGate>
  );
}
