/**
 * Week Reconciliation step 5 Fuel — one part at a time (owner, 15 Nov 2026; Stitch
 * "Fuel step redesign" screens 1–8). Replaces the five stacked sections: a progress row
 * of five parts, one card on screen, Back / Next slide between them. Next always works;
 * only Finalize fuel waits until every part is clear. Layout only — each part's content
 * comes from the fuel wizard.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, Lock } from 'lucide-react';
import { cn } from '../../ui/utils';
import { btn } from '../../settings/settingsLook';
import { usePhoneFrame } from '../../phone/PhoneFrame';
import { PhonePartTabs, PhoneStillOpen } from './FuelStepPhone';

export type FuelSlideTone = 'fix' | 'review' | 'done' | 'info' | 'locked';

export type FuelSlidePart = {
  id: 'checks' | 'disputes' | 'policy' | 'distance' | 'finalize';
  /** Card title, e.g. "Fuel checks". */
  title: string;
  /** Short name in the progress row, e.g. "Policy". */
  short: string;
  description: string;
  status: { text: string; tone: FuelSlideTone };
  testId: string;
  /** The part's content; a function gets `goTo(partId)` (used by the Finalize card's "Go to" buttons). */
  content: React.ReactNode | ((api: { goTo: (id: FuelSlidePart['id']) => void }) => React.ReactNode);
};

const CHIP: Record<FuelSlideTone, string> = {
  fix: 'bg-[#ffe4e6] text-[#be123c]',
  review: 'bg-[#fef3c7] text-[#b45309]',
  done: 'bg-[#d1fae5] text-[#047857]',
  info: 'bg-[#f1f5f9] text-[#334155]',
  locked: 'bg-[#f1f5f9] text-[#64748b]',
};

/** Status words on the part buttons (no chip: coloured text, white on the picked part). */
const WORD: Record<FuelSlideTone, string> = {
  fix: 'text-[#be123c]',
  review: 'text-[#b45309]',
  done: 'text-[#047857]',
  info: 'text-[#475569]',
  locked: 'text-[#64748b]',
};

/** Where the step opens: the first part that still needs something, else the last part. */
export function firstOpenPartIndex(parts: Pick<FuelSlidePart, 'status'>[]): number {
  const i = parts.findIndex((p) => p.status.tone === 'fix' || p.status.tone === 'review');
  return i >= 0 ? i : Math.max(0, parts.length - 1);
}

/** Parts before the last one that still need something (the Finalize card lists them). */
export function openParts<T extends Pick<FuelSlidePart, 'status'>>(parts: T[]): T[] {
  return parts.slice(0, -1).filter((p) => p.status.tone === 'fix' || p.status.tone === 'review');
}

function StatusChip({ status, onDark = false }: { status: FuelSlidePart['status']; onDark?: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] font-semibold',
        onDark ? 'bg-white/20 text-white' : CHIP[status.tone],
      )}
    >
      {status.tone === 'done' ? <CheckCircle2 className="h-3 w-3" aria-hidden /> : null}
      {status.tone === 'locked' ? <Lock className="h-3 w-3" aria-hidden /> : null}
      {status.tone === 'fix' || status.tone === 'review' || status.tone === 'info' ? <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden /> : null}
      {status.text}
    </span>
  );
}

export function FuelDeskSlides({ parts }: { parts: FuelSlidePart[] }) {
  const phone = usePhoneFrame() !== null;
  const startAt = useMemo(() => firstOpenPartIndex(parts), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [index, setIndex] = useState(startAt);
  const [direction, setDirection] = useState<'next' | 'back'>('next');
  const current = parts[Math.min(index, parts.length - 1)];
  const last = index >= parts.length - 1;

  const go = (to: number) => {
    if (to < 0 || to >= parts.length || to === index) return;
    setDirection(to > index ? 'next' : 'back');
    setIndex(to);
  };

  // Left / right arrow keys move Back / Next when no text box has focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (e.key === 'ArrowRight') go(index + 1);
      if (e.key === 'ArrowLeft') go(index - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const content = typeof current.content === 'function' ? current.content({ goTo: (id) => go(parts.findIndex((p) => p.id === id)) }) : current.content;
  if (phone) {
    return (
      <div data-testid="recon-fuel-slides">
        <PhonePartTabs parts={parts} current={current.id} onPick={go} />
        <section key={current.id} data-testid={current.testId} aria-label={current.title}>{content}</section>
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="recon-fuel-slides">
      {/* Progress row: five parts, each a button. */}
      <div>
        <div
          className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] md:mx-0 md:grid md:grid-cols-5 md:overflow-visible md:px-0 md:pb-0"
          role="tablist"
          aria-label="Fuel parts"
        >
          {parts.map((p, i) => {
            const active = i === index;
            return (
              <button
                key={p.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => go(i)}
                data-testid={`recon-fuel-part-${p.id}`}
                className={cn(
                  'flex min-h-[44px] shrink-0 items-center gap-2 rounded-full px-4 text-left transition md:min-h-[96px] md:flex-col md:items-start md:justify-start md:gap-1 md:rounded-2xl md:px-3 md:py-3',
                  active
                    ? 'bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)] md:bg-gradient-to-br'
                    : 'border-[1.5px] border-[#e2e8f0] bg-white text-[#0b1026] hover:bg-[#f8f9fe] md:border md:bg-[#f8f9fe] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100',
                )}
              >
                <span className="flex items-center gap-1 whitespace-nowrap text-[14px] font-semibold md:whitespace-normal md:text-[13px] md:leading-[18px]">
                  {p.status.tone === 'locked' && !active ? <Lock className="h-3 w-3 shrink-0" aria-hidden /> : null}
                  {i + 1} {p.short}
                </span>
                <span
                  className={cn(
                    'whitespace-nowrap rounded-full text-[12px] font-semibold md:whitespace-normal md:text-[13px]',
                    active ? 'bg-white/20 px-2 py-0.5 text-white md:bg-transparent md:p-0' : WORD[p.status.tone],
                  )}
                >
                  {p.status.text}
                </span>
              </button>
            );
          })}
        </div>
        <div className="mt-3 hidden h-1.5 w-full overflow-hidden rounded-full bg-[#eef0f6] md:block dark:bg-slate-800" aria-hidden>
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] transition-all duration-300"
            style={{ width: `${((index + 1) / parts.length) * 100}%` }}
          />
        </div>
      </div>

      {/* One part at a time. */}
      <section
        key={current.id}
        className={cn(
          'rounded-[24px] border border-[#eef0f6] bg-white p-5 shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] animate-in fade-in duration-300 md:bg-[#fbfbff] md:p-6 dark:border-slate-800 dark:bg-slate-900',
          direction === 'next' ? 'slide-in-from-right-8' : 'slide-in-from-left-8',
        )}
        data-testid={current.testId}
        aria-label={current.title}
      >
        <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-['Plus_Jakarta_Sans',Inter,sans-serif] text-[20px] font-bold leading-7 text-[#0b1026] md:text-[22px] dark:text-slate-50">
              {current.title}
            </h3>
            <p className="mt-1 text-[14px] leading-5 text-[#475569] dark:text-slate-400">{current.description}</p>
          </div>
          <StatusChip status={current.status} />
        </header>

        <div>{content}</div>

        <footer className="mt-6 flex flex-col-reverse items-stretch gap-3 border-t border-[#e9ecf5] pt-5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
          <button
            type="button"
            onClick={() => go(index - 1)}
            disabled={index === 0}
            data-testid="recon-fuel-back"
            className={cn(btn.secondary, 'disabled:cursor-not-allowed disabled:opacity-40 max-sm:w-full')}
          >
            <ArrowLeft className="h-4 w-4" aria-hidden />
            {index > 0 ? parts[index - 1].title : 'Back'}
          </button>
          <span className="text-center text-[14px] text-[#475569] dark:text-slate-400">
            Part {index + 1} of {parts.length}
          </span>
          {last ? (
            <span className="hidden w-[120px] sm:block" aria-hidden />
          ) : (
            <button
              type="button"
              onClick={() => go(index + 1)}
              data-testid="recon-fuel-next"
              className={cn(btn.primary, 'max-sm:w-full')}
            >
              Next: {parts[index + 1].title}
              <ArrowRight className="h-4 w-4" aria-hidden />
            </button>
          )}
        </footer>
      </section>
    </div>
  );
}

/** Finalize card: what is still open, each with a jump button (Stitch screen 5). */
export function FuelStillOpenList({
  items,
  onGo,
}: {
  items: Array<{ id: FuelSlidePart['id']; title: string; status: FuelSlidePart['status'] }>;
  onGo: (id: FuelSlidePart['id']) => void;
}) {
  const phone = usePhoneFrame() !== null;
  if (items.length === 0) return null;
  if (phone) {
    return <PhoneStillOpen rows={items.map((p) => ({ id: p.id, title: p.title, text: p.status.text, tone: p.status.tone === 'fix' ? 'bad' : 'warn', onOpen: () => onGo(p.id) }))} />;
  }
  return (
    <div className="mb-5 space-y-2" data-testid="recon-fuel-still-open">
      <p className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">
        Still open ({items.length})
      </p>
      {items.map((p) => (
        <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#f5f6fe] px-4 py-3 dark:bg-slate-800/60">
          <p className="flex items-center gap-2 text-[15px] font-semibold text-[#0b1026]">
            <span
              className={cn('h-2 w-2 rounded-full', p.status.tone === 'fix' ? 'bg-[#e11d48]' : 'bg-[#f59e0b]')}
              aria-hidden
            />
            {p.title}: {p.status.text.toLowerCase()}
          </p>
          <button
            type="button"
            onClick={() => onGo(p.id)}
            className="h-11 rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-4 text-sm font-semibold text-[#0b1026] hover:bg-[#f8f9fe]"
          >
            Go to {p.title}
          </button>
        </div>
      ))}
    </div>
  );
}
