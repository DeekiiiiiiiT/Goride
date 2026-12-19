import type { ReactNode } from 'react';

export function CarKitScreenShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-[var(--ck-raised-border)] bg-[var(--ck-glass)] p-4">
      <header className="mb-3 space-y-1">
        <h2 className="text-lg font-semibold text-[var(--ck-text)]">{title}</h2>
        {subtitle ? <p className="text-sm text-[var(--ck-muted)]">{subtitle}</p> : null}
      </header>
      <div className="space-y-2 text-sm text-[var(--ck-text)]">{children}</div>
    </section>
  );
}

export function CarKitHeadingList({ labels }: { labels: string[] }) {
  return (
    <ul className="grid gap-2">
      {labels.map((label) => (
        <li key={label} className="rounded-lg bg-[var(--ck-raised)] px-3 py-2">
          {label}
        </li>
      ))}
    </ul>
  );
}
