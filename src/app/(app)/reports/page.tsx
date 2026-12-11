"use client";
import * as React from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { FileSpreadsheet, FileText, Printer, Sheet } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { Spinner, ErrorState } from "@/components/ui/misc";
import { PageHeader, DateRangeFilter, SectionFilter, useUrlState } from "@/components/common";
import { useSupplierOptions } from "@/lib/hooks";
import { downloadFile } from "@/lib/client";
import { formatINR } from "@/lib/money";
import { formatDate } from "@/lib/dates";
import { cn, qsFrom } from "@/lib/utils";

type Col = { key: string; label: string; type: string };
type Row = Record<string, string | number | null>;
type Report = { type: string; title: string; subtitle: string; projectName: string; generatedAt: string; columns: Col[]; groups: { label: string; rows: Row[]; subtotal: Row }[]; grandTotal: Row; summary: { label: string; value: string }[] };
type Resp = { report: Report; types: { value: string; label: string; description: string }[] };

function cell(c: Col, v: string | number | null | undefined) {
  if (v === null || v === undefined || v === "") return "";
  if (c.type === "money") return formatINR(Number(v));
  if (c.type === "date") return /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? formatDate(String(v)) : String(v);
  if (c.type === "percent") return `${v}%`;
  return String(v);
}

export default function ReportsPage() {
  const [f, setF, ready] = useUrlState(["type", "from", "to", "category", "supplier"]);
  const type = f.type ?? "complete";
  const qs = qsFrom({ type, from: f.from, to: f.to, category: f.category, supplier: f.supplier });
  const { data, error, isLoading, mutate } = useSWR<Resp>(ready ? `/api/reports${qs}` : null);
  const supplierOptions = useSupplierOptions();
  const [busy, setBusy] = React.useState<string | null>(null);
  const exp = async (format: string) => {
    setBusy(format);
    try {
      await downloadFile(`/api/reports${qs}&format=${format}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const r = data?.report;

  return (
    <>
      <PageHeader
        title="Reports & analytics"
        description="Choose a report, set filters, then preview, print or export."
        actions={
          <>
            <Button variant="outline" onClick={() => exp("xlsx")} loading={busy === "xlsx"} disabled={!r}><FileSpreadsheet /> Excel</Button>
            <Button variant="outline" onClick={() => exp("csv")} loading={busy === "csv"} disabled={!r}><Sheet /> CSV</Button>
            <Button variant="outline" onClick={() => exp("pdf")} loading={busy === "pdf"} disabled={!r}><FileText /> PDF</Button>
            <Button onClick={() => window.print()} disabled={!r}><Printer /> Print</Button>
          </>
        }
      />
      <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
        <div className="no-print space-y-3">
          <Card className="p-2">
            {(data?.types ?? []).map((t) => (
              <button key={t.value} onClick={() => setF({ type: t.value })} className={cn("block w-full rounded-md px-3 py-2 text-left", type === t.value ? "bg-primary/10 text-primary" : "hover:bg-accent")}>
                <span className="block text-sm font-medium">{t.label}</span>
                <span className="block text-xs text-muted-foreground">{t.description}</span>
              </button>
            ))}
            {!data && <Spinner />}
          </Card>
          <Card className="space-y-2 p-3">
            <p className="text-xs font-medium text-muted-foreground">Filters</p>
            <DateRangeFilter value={{ from: f.from, to: f.to }} onChange={(v) => setF({ from: v.from, to: v.to })} className="w-full" />
            <SectionFilter value={f.category} onChange={(v) => setF({ category: v })} />
            {type !== "budget" && <Combobox options={supplierOptions} value={f.supplier} onChange={(v) => setF({ supplier: v })} placeholder="All suppliers" clearable />}
          </Card>
        </div>

        <Card className="print-full min-w-0 overflow-hidden">
          {error ? (
            <div className="p-4"><ErrorState error={error} onRetry={() => mutate()} /></div>
          ) : !r || isLoading ? (
            <Spinner />
          ) : (
            <div className="p-4 sm:p-5">
              <div className="mb-4">
                <h2 className="text-lg font-semibold">{r.projectName} – {r.title}</h2>
                <p className="text-sm text-muted-foreground">{r.subtitle}</p>
                <p className="text-xs text-muted-foreground">Generated {r.generatedAt}</p>
              </div>
              <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {r.summary.map((s) => (
                  <div key={s.label} className="rounded-md border bg-muted/30 px-3 py-2">
                    <p className="text-[11px] text-muted-foreground">{s.label}</p>
                    <p className="text-sm font-semibold tabular">{s.value}</p>
                  </div>
                ))}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-[13px]">
                  <thead>
                    <tr className="border-b-2 text-xs text-muted-foreground">
                      {r.columns.map((c) => (
                        <th key={c.key} className={cn("whitespace-nowrap px-2 py-2 font-medium", c.type === "money" || c.type === "percent" ? "text-right" : "text-left")}>{c.label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {r.groups.length === 0 && (
                      <tr><td colSpan={r.columns.length} className="px-2 py-10 text-center text-muted-foreground">No transactions match this report.</td></tr>
                    )}
                    {r.groups.map((g, gi) => (
                      <React.Fragment key={gi}>
                        <tr className="bg-muted/60">
                          <td colSpan={r.columns.length} className="px-2 py-1.5 text-xs font-semibold">{g.label}</td>
                        </tr>
                        {g.rows.map((row, i) => (
                          <tr key={i} className="border-b border-border/60">
                            {r.columns.map((c) => (
                              <td key={c.key} className={cn("px-2 py-1.5 align-top", c.type === "money" || c.type === "percent" ? "whitespace-nowrap text-right tabular" : "", c.type === "date" && "whitespace-nowrap tabular", c.key === "section" && "whitespace-pre", (c.key === "title" || c.key === "for") && "min-w-[180px]", (c.key === "category" || c.key === "supplier" || c.key === "paid_to") && "min-w-[130px]", c.key === "qty" && "whitespace-nowrap")}>
                                {cell(c, row[c.key])}
                              </td>
                            ))}
                          </tr>
                        ))}
                        <tr className="border-b bg-muted/20 font-semibold">
                          {r.columns.map((c, i) => (
                            <td key={c.key} className={cn("px-2 py-1.5", c.type === "money" || c.type === "percent" ? "whitespace-nowrap text-right tabular" : "")}>
                              {i === 0 ? <span className="text-xs text-muted-foreground">Subtotal</span> : cell(c, g.subtotal[c.key])}
                            </td>
                          ))}
                        </tr>
                      </React.Fragment>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-foreground/30 bg-muted/50 font-bold">
                      {r.columns.map((c, i) => (
                        <td key={c.key} className={cn("px-2 py-2", c.type === "money" || c.type === "percent" ? "whitespace-nowrap text-right tabular" : "")}>
                          {i === 0 ? "GRAND TOTAL" : cell(c, r.grandTotal[c.key])}
                        </td>
                      ))}
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
