import React from 'react';
import { AlertCircle, FolderOpen, Search, type LucideIcon } from 'lucide-react';

/**
 * Shared COCKPIT page states (Stitch section 01 screens 5–8), drawn once and used by every page.
 * Words per page live in docs/stitch/driver-redesign-01-home-phone-prompt.txt (SHARED STATE WORDS).
 * Offline / saved-copy wording stays in components/offline (SavedCopyNote, SignalChip): not here.
 */

function Ring({ icon: Icon, tone = 'mint' }: { icon: LucideIcon; tone?: 'mint' | 'error' }) {
  return (
    <div
      className={
        tone === 'error'
          ? 'mb-5 flex h-14 w-14 items-center justify-center rounded-full border border-[var(--ck-danger)]/50 bg-[var(--ck-danger)]/10 text-[var(--ck-danger)]'
          : 'mb-5 flex h-16 w-16 items-center justify-center rounded-full border bg-[var(--ck-chip-active-bg)] ck-accent shadow-[0_0_24px_rgba(0,168,107,0.24)]'
      }
      style={tone === 'mint' ? { borderColor: 'color-mix(in srgb, var(--ck-mint) 45%, transparent)' } : undefined}
      aria-hidden
    >
      <Icon className="h-7 w-7" />
    </div>
  );
}

function Panel({ children, tone = 'mint' }: { children: React.ReactNode; tone?: 'mint' | 'error' }) {
  return (
    <div className="flex flex-1 items-center justify-center py-6">
      <section
        className="ck-glass flex w-full flex-col items-center p-8 text-center"
        style={tone === 'error' ? { borderColor: 'color-mix(in srgb, var(--ck-danger) 40%, transparent)' } : undefined}
      >
        {children}
      </section>
    </div>
  );
}

type Action = { label: string; onClick: () => void };

/** Screen 6 — Empty: ring, one short title, optional next step. */
export function CockpitEmpty({ title, icon = FolderOpen, action }: { title: string; icon?: LucideIcon; action?: Action }) {
  return (
    <Panel>
      <Ring icon={icon} />
      <h2 className="ck-head text-[22px] font-bold ck-text">{title}</h2>
      {action ? (
        <button type="button" onClick={action.onClick} className="ck-btn ck-btn-secondary mt-6 w-full">
          {action.label}
        </button>
      ) : null}
    </Panel>
  );
}

/** Screen 7 — Couldn't load: never a zero; Try again retries only the failed read. */
export function CockpitError({
  title,
  onRetry,
  retrying = false,
  secondary,
}: {
  title: string;
  onRetry: () => void;
  retrying?: boolean;
  secondary?: Action;
}) {
  return (
    <Panel tone="error">
      <div role="alert" className="flex w-full flex-col items-center">
        <Ring icon={AlertCircle} tone="error" />
        <h2 className="ck-head text-[22px] font-bold ck-text">{title}</h2>
        <button type="button" onClick={onRetry} disabled={retrying} className="ck-btn ck-btn-primary mt-6 w-full">
          {retrying ? 'Trying…' : 'Try again'}
        </button>
        {secondary ? (
          <button type="button" onClick={secondary.onClick} className="ck-btn ck-btn-secondary mt-3 w-full">
            {secondary.label}
          </button>
        ) : null}
      </div>
    </Panel>
  );
}

/** Screen 8 — No match: search/filter found nothing. */
export function CockpitNoMatch({ title, onClear }: { title: string; onClear: () => void }) {
  return (
    <Panel>
      <Ring icon={Search} />
      <h2 className="ck-head text-[22px] font-bold ck-text">{title}</h2>
      <button type="button" onClick={onClear} className="ck-btn ck-btn-secondary mt-6">
        Clear filters
      </button>
    </Panel>
  );
}

/** Screen 5 — Loading word for a page header ("Loading" + 16px arc spinner). */
export function CockpitLoadingWord({ label = 'Loading' }: { label?: string }) {
  return (
    <span role="status" aria-live="polite" className="flex items-center gap-2 text-xs ck-muted">
      <span
        className="h-4 w-4 rounded-full border-2 border-[var(--ck-track)] border-t-[var(--ck-mint)] motion-safe:animate-spin"
        aria-hidden
      />
      {label}
    </span>
  );
}

/** Pulsing glass placeholder block (aria-hidden; the loading word speaks). */
export function Skeleton({ className = '' }: { className?: string }) {
  return <div aria-hidden className={`rounded-xl bg-[var(--ck-raised)] motion-safe:animate-pulse ${className}`} />;
}

/** Screen 5 — generic page loading: same footprint as a page of glass rows. */
export function CockpitLoadingRows({ rows = 3 }: { rows?: number }) {
  return (
    <div aria-hidden className="flex flex-col gap-3">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="ck-glass flex h-16 items-center gap-3 px-3">
          <Skeleton className="h-10 w-10" />
          <Skeleton className="h-3 flex-1 rounded-full" />
        </div>
      ))}
    </div>
  );
}
