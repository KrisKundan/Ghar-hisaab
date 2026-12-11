"use client";
import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { PageHeader } from "@/components/common";
import { ExpenseForm, type ExpensePreset } from "@/components/expenses/expense-form";

function NewExpense() {
  const router = useRouter();
  const sp = useSearchParams();
  const [round, setRound] = React.useState(0);
  const preset: ExpensePreset = round === 0
    ? { title: sp.get("title") ?? undefined, amount: sp.get("amount") ?? undefined, category: sp.get("category") ?? undefined, date: sp.get("date") ?? undefined, description: sp.get("description") ?? undefined, supplier: sp.get("supplier") ?? undefined }
    : { category: sp.get("category") ?? undefined };
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Add expense" description="Only name, section, date and amount are required. Everything else is optional." />
      <ExpenseForm
        key={round}
        preset={preset}
        onCancel={() => router.back()}
        onSaved={(id, again) => {
          if (again) {
            setRound((r) => r + 1);
            window.scrollTo({ top: 0, behavior: "smooth" });
          } else router.push(`/expenses/view?id=${id}`);
        }}
      />
    </div>
  );
}

export default function Page() {
  return (
    <React.Suspense>
      <NewExpense />
    </React.Suspense>
  );
}
