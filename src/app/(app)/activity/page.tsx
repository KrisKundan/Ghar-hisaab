"use client";
import * as React from "react";
import Link from "next/link";
import useSWR from "swr";
import { History } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { NativeSelect } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Spinner, EmptyState } from "@/components/ui/misc";
import { PageHeader } from "@/components/common";
import { formatDateTime } from "@/lib/dates";

type Row = { id: number; entity: string; entity_id: number | null; action: string; summary: string; created_at: string; username: string | null };
const ACTION_VARIANT: Record<string, "success" | "info" | "danger" | "warning" | "secondary"> = {
  create: "success", update: "info", delete: "danger", purge: "danger", restore: "warning", payment: "success", attach: "secondary", export: "secondary",
};

export default function ActivityPage() {
  const [entity, setEntity] = React.useState("");
  const [limit, setLimit] = React.useState(200);
  const { data } = useSWR<{ rows: Row[] }>(`/api/activity?limit=${limit}${entity ? `&entity=${entity}` : ""}`);
  const link = (r: Row) =>
    r.entity_id && r.entity === "expense" ? `/expenses/view?id=${r.entity_id}` : r.entity_id && r.entity === "supplier" ? `/suppliers/view?id=${r.entity_id}` : r.entity === "category" ? "/sections" : null;
  return (
    <>
      <PageHeader
        title="Activity history"
        description="Every addition, edit, payment, deletion and restore — with who did it and when."
        actions={
          <NativeSelect value={entity} onChange={(e) => setEntity(e.target.value)} className="w-48">
            <option value="">Everything</option>
            <option value="expense">Expenses & payments</option>
            <option value="category">Sections</option>
            <option value="supplier">Suppliers & advances</option>
            <option value="attendance">Attendance</option>
            <option value="backup">Backups</option>
            <option value="project">Projects</option>
          </NativeSelect>
        }
      />
      {!data ? (
        <Spinner />
      ) : data.rows.length === 0 ? (
        <EmptyState icon={History} title="No activity yet" />
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y">
            {data.rows.map((r) => {
              const href = link(r);
              return (
                <li key={r.id} className="flex items-start gap-3 px-4 py-2.5">
                  <Badge variant={ACTION_VARIANT[r.action] ?? "secondary"} className="mt-0.5 w-16 justify-center capitalize">{r.action}</Badge>
                  <div className="min-w-0 flex-1">
                    {href ? <Link href={href} className="text-sm hover:text-primary hover:underline">{r.summary}</Link> : <p className="text-sm">{r.summary}</p>}
                    <p className="text-xs text-muted-foreground">{formatDateTime(r.created_at)}{r.username ? ` · ${r.username}` : ""}</p>
                  </div>
                </li>
              );
            })}
          </ul>
          {data.rows.length >= limit && (
            <div className="border-t p-3 text-center">
              <Button variant="ghost" size="sm" onClick={() => setLimit(limit + 300)}>Show more</Button>
            </div>
          )}
        </Card>
      )}
    </>
  );
}
