// Pieces the car page shares with the catalogue sections page: chapter rows and chips, the path buttons, the slim car
// card, and "By problem".
import type { ReactNode } from "react";
import { Blob, Btn, Card, Chip, CouldNotLoad, Empty, InfoTip, LoadingTiles, PIcon } from "../kit/pdbKit";
import type { Chapter } from "./carChapters";

/** The car in one slim card, so the first sections show on the first view. Gearbox, body and engine code are behind (i). */
export function CarHero({ title, line, short, facts, onChangeVersion, badge, action, menu }: {
  title: string;
  line: string;
  /** Phone: two short lines; the name is already in the top bar. */
  short: [string, string];
  facts: Array<[string, string]>;
  onChangeVersion: () => void;
  /** "Verified by manual" for this car. */
  badge?: ReactNode;
  action: ReactNode;
  menu: ReactNode;
}) {
  return (
    <Card className="relative z-10 flex items-center gap-3 !p-3 md:gap-4 md:!px-6 md:!py-4" testId="fp-car-hero">
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[14px] border border-[var(--pdb-border)] bg-[var(--pdb-raised)]">
        <PIcon name="directions_car" size={26} className="text-[var(--pdb-primary)]" />
      </span>
      <div className="hidden min-w-0 md:block md:max-lg:flex-1">
        <h2 className="pdb-head text-[22px] font-extrabold leading-7">{title}</h2>
        <p className="text-[14px] text-[var(--pdb-muted)]">{line}</p>
        {badge ? <span className="mt-1 block">{badge}</span> : null}
      </div>
      <div className="min-w-0 flex-1 md:hidden">
        <p className="text-[15px] font-semibold leading-5">{short[0]}</p>
        {short[1] ? <p className="text-[13px] text-[var(--pdb-muted)]">{short[1]}</p> : null}
        {badge ? <span className="mt-1 block">{badge}</span> : null}
      </div>
      {facts.length ? (
        <span className="hidden lg:inline-flex">
          <InfoTip label="About this version" text={<span className="flex flex-col gap-1.5">{facts.map(([k, v]) => <span key={k} className="flex justify-between gap-4"><span className="text-[var(--pdb-muted)]">{k}</span><b>{v}</b></span>)}</span>} />
        </span>
      ) : null}
      <Btn onClick={onChangeVersion} className="shrink-0 whitespace-nowrap !px-4 md:!px-5"><span className="lg:hidden">Change</span><span className="hidden lg:inline">Change version</span></Btn>
      <span className="ml-auto hidden shrink-0 items-center gap-2 md:flex">{action}{menu}</span>
    </Card>
  );
}

export function NavRow({
  on,
  label,
  count,
  icon,
  from,
  to,
  sub,
  onClick,
}: {
  on: boolean;
  label: string;
  count?: number;
  icon?: string;
  from?: string;
  to?: string;
  sub?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`flex min-h-[44px] w-full items-center gap-3 rounded-[14px] text-left font-semibold transition ${sub ? "pl-12 pr-3 text-[13px]" : "px-3 text-[14px]"} ${
        on ? "bg-[var(--pdb-tint)] text-[var(--pdb-accent)]" : "text-[var(--pdb-text)] hover:bg-[var(--pdb-raised)]"
      }`}
    >
      {icon && from && to ? <Blob from={from} to={to} icon={icon} size={32} /> : icon ? <PIcon name={icon} className="text-[20px] text-[var(--pdb-muted)]" /> : null}
      <span className="flex-1">{label}</span>
      {count != null ? <span className="pdb-num text-[13px] text-[var(--pdb-muted)]">{count}</span> : null}
    </button>
  );
}

export function ChipBtn({ on, label, count, icon, chapter, onClick }: { on: boolean; label: string; count?: number; icon?: string; chapter?: Chapter; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`inline-flex min-h-[48px] shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4 text-[14px] font-semibold transition md:min-h-[44px] ${
        on
          ? "bg-[linear-gradient(135deg,#6d4aff_0%,#5427e6_60%,#8127cf_100%)] text-[#ffffff] shadow-[0_10px_20px_-10px_rgba(109,74,255,0.6)]"
          : "border border-[var(--pdb-border)] bg-[var(--pdb-solid)] text-[var(--pdb-text)]"
      }`}
    >
      {chapter ? <Blob from={chapter.from} to={chapter.to} icon={chapter.icon} size={24} /> : icon ? <PIcon name={icon} className="text-[18px]" /> : null}
      {label}
      {count != null ? <span className="pdb-num opacity-80">{count}</span> : null}
    </button>
  );
}

export function Trail({ items }: { items: Array<{ label: string; onClick?: () => void }> }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-[13px]" data-testid="fp-trail">
      {items.map((it, i) => (
        <span key={it.label} className="flex items-center gap-2">
          {i ? <PIcon name="chevron_right" className="text-[16px] text-[var(--pdb-faint)]" /> : null}
          {it.onClick ? (
            <button type="button" onClick={it.onClick} className="min-h-[44px] rounded-full border border-[var(--pdb-border)] bg-[var(--pdb-solid)] px-3 font-semibold">
              {it.label}
            </button>
          ) : (
            <span className="inline-flex min-h-[44px] items-center rounded-full bg-[var(--pdb-tint)] px-3 font-semibold text-[var(--pdb-accent)]">{it.label}</span>
          )}
        </span>
      ))}
    </div>
  );
}

export function ProblemPicker({
  loading,
  failed,
  onRetry,
  problems,
  picked,
  onPick,
}: {
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  problems: Array<{ id: string; label: string }>;
  picked: string;
  onPick: (id: string) => void;
}) {
  if (loading) return <LoadingTiles count={3} />;
  if (failed) return <CouldNotLoad onRetry={onRetry} />;
  if (!problems.length) return <Empty title="No problems on file yet." />;
  return (
    <div className="flex flex-col gap-2" data-testid="fp-problems">
      {problems.map((p) => (
        <button
          key={p.id}
          type="button"
          aria-pressed={picked === p.id}
          onClick={() => onPick(picked === p.id ? "" : p.id)}
          className={`flex min-h-[56px] items-center justify-between gap-3 rounded-[16px] border px-4 text-left text-[15px] font-semibold transition ${
            picked === p.id ? "border-[var(--pdb-primary)] bg-[var(--pdb-tint)] text-[var(--pdb-accent)]" : "border-[var(--pdb-border)] bg-[var(--pdb-solid)] hover:bg-[var(--pdb-raised)]"
          }`}
        >
          {p.label}
          {picked === p.id ? <Chip tone="violet">Showing its parts</Chip> : <PIcon name="chevron_right" className="text-[20px] text-[var(--pdb-faint)]" />}
        </button>
      ))}
    </div>
  );
}
