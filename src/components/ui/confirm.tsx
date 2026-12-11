"use client";
import * as React from "react";
import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { Button } from "./button";

type Opts = { title: string; description?: React.ReactNode; confirmText?: string; cancelText?: string; destructive?: boolean };
type Pending = Opts & { resolve: (v: boolean) => void };

const Ctx = React.createContext<(o: Opts) => Promise<boolean>>(async () => false);

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [p, setP] = React.useState<Pending | null>(null);
  const confirm = React.useCallback((o: Opts) => new Promise<boolean>((resolve) => setP({ ...o, resolve })), []);
  const close = (v: boolean) => {
    p?.resolve(v);
    setP(null);
  };
  return (
    <Ctx.Provider value={confirm}>
      {children}
      <AlertDialog.Root open={!!p} onOpenChange={(o) => !o && close(false)}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="fixed inset-0 z-[60] bg-black/40 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
          <AlertDialog.Content className="fixed left-1/2 top-1/2 z-[60] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border bg-card p-5 shadow-xl data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95">
            <AlertDialog.Title className="text-base font-semibold">{p?.title}</AlertDialog.Title>
            <AlertDialog.Description asChild>
              <div className="mt-2 text-sm text-muted-foreground">{p?.description ?? ""}</div>
            </AlertDialog.Description>
            <div className="mt-5 flex justify-end gap-2">
              <AlertDialog.Cancel asChild>
                <Button variant="outline">{p?.cancelText ?? "Cancel"}</Button>
              </AlertDialog.Cancel>
              <AlertDialog.Action asChild>
                <Button variant={p?.destructive ? "destructive" : "default"} onClick={() => close(true)}>
                  {p?.confirmText ?? "Confirm"}
                </Button>
              </AlertDialog.Action>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </Ctx.Provider>
  );
}

export const useConfirm = () => React.useContext(Ctx);
