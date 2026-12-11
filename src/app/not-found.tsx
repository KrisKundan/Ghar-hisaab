import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 text-center">
      <p className="text-4xl font-semibold">404</p>
      <p className="text-muted-foreground">This page doesn’t exist.</p>
      <Link href="/" className="text-sm font-medium text-primary hover:underline">Go to the overview</Link>
    </div>
  );
}
