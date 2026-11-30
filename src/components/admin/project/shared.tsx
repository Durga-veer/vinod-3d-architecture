import type { ReactNode } from "react";

/** Glass section card used by every block on the admin project page. */
export function Card({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="glass rounded-2xl p-5 shadow-rim md:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-2xl">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Field({
  label,
  children,
  className = "",
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={`grid gap-1 text-xs text-muted-foreground ${className}`}>
      {label}
      {children}
    </label>
  );
}

export function Notice({ kind, text }: { kind: "ok" | "error"; text: string }) {
  return (
    <p
      role={kind === "error" ? "alert" : "status"}
      className={`mt-3 rounded-md border px-3 py-2 text-sm ${kind === "error" ? "border-destructive/50 bg-destructive/10" : "border-primary/40 bg-primary/10"}`}
    >
      {text}
    </p>
  );
}
