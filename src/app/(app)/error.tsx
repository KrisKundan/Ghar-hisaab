"use client";
import { Button } from "@/components/ui/button";

export default function Error({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <div className="mx-auto max-w-md rounded-lg border border-danger/30 bg-danger/5 p-6 text-center">
      <p className="font-semibold text-danger">Something went wrong on this page.</p>
      <p className="mt-1 text-sm text-muted-foreground">{error.message || "Unexpected error"}. Your data is safe.</p>
      <Button className="mt-4" onClick={reset}>Try again</Button>
    </div>
  );
}
