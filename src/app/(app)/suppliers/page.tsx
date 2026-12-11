"use client";
import * as React from "react";
import Link from "next/link";
import useSWR from "swr";
import { Phone, Plus, Search, Truck, Wallet } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Spinner, EmptyState, ErrorState } from "@/components/ui/misc";
import { PageHeader, Money, StatCard } from "@/components/common";
import { SupplierDialog } from "@/components/supplier-dialog";
import { PaymentDialog, type PaymentTarget } from "@/components/payments";
import { formatDate } from "@/lib/dates";
import { supplierKindLabel } from "@/lib/constants";
import { cn } from "@/lib/utils";
import type { SupplierSummary } from "@/lib/types";



export default function SuppliersPage() {
  const [kind, setKind] = React.useState("all");
  const [q, setQ] = React.useState("");
  const [adding, setAdding] = React.useState(false);
  const [pay, setPay] = React.useState<PaymentTarget | null>(null);
  const { data, error, mutate } = useSWR<{ suppliers: SupplierSummary[] }>("/api/suppliers");
  if (error) return <ErrorState error={error} onRetry={() => mutate()} />;
  const all = data?.suppliers ?? [];
  const list = all.filter((s) => (kind === "all" ? s.kind !== "labour" : s.kind === kind)).filter((s) => !q || `${s.name} ${s.service ?? ""} ${s.phone ?? ""}`.toLowerCase().includes(q.toLowerCase()));
  const sum = (k: keyof SupplierSummary) => list.reduce((a, s) => a + (s[k] as number), 0);

  return (
    <>
      <PageHeader
        title="Suppliers and contractors"
        description="Everyone you buy from or pay for work. Labourers are on the Labour page."
        actions={
          <>
            <Button variant="outline" onClick={() => setPay({ kind: "advance" })}>
              <Wallet /> Record advance
            </Button>
            <Button onClick={() => setAdding(true)}>
              <Plus /> Add
            </Button>
          </>
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Total billed" value={<Money paise={sum("billed")} />} />
        <StatCard label="Total paid (cash out)" value={<Money paise={sum("cash_paid")} />} tone="success" />
        <StatCard label="Outstanding on bills" value={<Money paise={sum("outstanding")} />} tone={sum("outstanding") > 0 ? "danger" : undefined} />
        <StatCard label="Unadjusted advances" value={<Money paise={sum("advance_unadjusted")} />} tone={sum("advance_unadjusted") > 0 ? "info" : undefined} sub="Money with them, not yet set against a bill" />
      </div>
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center">
        <Tabs value={kind} onValueChange={setKind}>
          <TabsList>
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="supplier">Suppliers</TabsTrigger>
            <TabsTrigger value="contractor">Contractors</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="relative flex-1 sm:max-w-xs sm:ml-auto">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, service, phone" className="pl-9" />
        </div>
      </div>
      {!data ? (
        <Spinner />
      ) : list.length === 0 ? (
        <EmptyState icon={Truck} title={q ? "No matches" : "No suppliers yet"} description="Add suppliers here, or just type a new name while adding an expense." action={<Button onClick={() => setAdding(true)}><Plus /> Add supplier</Button>} />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 text-left font-medium">Name</th>
                  <th className="px-3 py-2.5 text-left font-medium">Contact</th>
                  <th className="px-3 py-2.5 text-right font-medium">Billed</th>
                  <th className="px-3 py-2.5 text-right font-medium">Paid</th>
                  <th className="px-3 py-2.5 text-right font-medium">Outstanding</th>
                  <th className="px-3 py-2.5 text-right font-medium">Advance balance</th>
                  <th className="px-4 py-2.5 text-right font-medium">Net due</th>
                </tr>
              </thead>
              <tbody>
                {list.map((s) => (
                  <tr key={s.id} className="border-t hover:bg-accent/30">
                    <td className="px-4 py-2.5">
                      <Link href={`/suppliers/view?id=${s.id}`} className="font-medium hover:text-primary hover:underline">{s.name}</Link>
                      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Badge variant={s.kind === "contractor" ? "info" : "secondary"}>{supplierKindLabel(s.kind)}</Badge>
                        {s.service && <span className="truncate">{s.service}</span>}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-muted-foreground">
                      {s.phone ? <a href={`tel:${s.phone.replace(/\s/g, "")}`} className="flex items-center gap-1 hover:text-foreground"><Phone className="h-3 w-3" />{s.phone}</a> : "—"}
                      {s.last_date && <p className="text-xs">Last: {formatDate(s.last_date)}</p>}
                    </td>
                    <td className="px-3 py-2.5 text-right"><Money paise={s.billed} /><p className="text-xs text-muted-foreground">{s.bill_count} bill{s.bill_count === 1 ? "" : "s"}</p></td>
                    <td className="px-3 py-2.5 text-right text-success"><Money paise={s.cash_paid} /></td>
                    <td className={cn("px-3 py-2.5 text-right", s.outstanding > 0 && "text-danger")}><Money paise={s.outstanding} /></td>
                    <td className="px-3 py-2.5 text-right">{s.advance_unadjusted ? <Money paise={s.advance_unadjusted} className="text-info" /> : <span className="text-muted-foreground">—</span>}</td>
                    <td className={cn("px-4 py-2.5 text-right font-semibold", s.net_due > 0 ? "text-danger" : s.net_due < 0 ? "text-info" : "")}>
                      <Money paise={Math.abs(s.net_due)} />
                      {s.net_due < 0 && <p className="text-[11px] font-normal">advance in hand</p>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      <SupplierDialog open={adding} onClose={() => setAdding(false)} defaultKind={kind === "contractor" ? "contractor" : "supplier"} />
      <PaymentDialog target={pay} onClose={() => setPay(null)} />
    </>
  );
}
