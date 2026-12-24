/**
 * Upload inputs (step 1), one part at a time (Stitch `stitch_roam_fleet_upload_inputs`, screens 1–8):
 * a progress row of parts, one card on screen, Back / Next slide between them. Next always works;
 * only "Continue to …" on the last card waits for every required file.
 */
import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Bell, CheckCircle2, Info, Loader2, Lock } from 'lucide-react';
import type { ReconRunSource } from '../../../services/reconApi';
import { cn } from '../../ui/utils';
import {
  firstOpenSourcePart,
  isBlockingSource,
  isMissingSource,
  isWaitingOnRoam,
  partIdForSource,
  type SourcePart,
  type SourcePartId,
  type SourcePartStatus,
} from './sourceParts';
import { btn, headingFont, Panel, StatusBox, TickList, TickRow } from './reconLook';
import { PhoneFixed, PhoneFooter, PhoneHelp } from '../../phone/PhoneFrame';
import { useChosenTabInView } from '../../business-finance/PhoneRow';

const PRIMARY = cn(btn.primary, 'disabled:cursor-not-allowed disabled:opacity-50');
const SECONDARY = cn(btn.secondary, 'disabled:cursor-not-allowed disabled:opacity-40');

function dotClass(tone: SourcePartStatus['tone']): string {
  if (tone === 'missing') return 'bg-[#e11d48]';
  if (tone === 'waiting') return 'bg-[#d97706]';
  return 'bg-[#94a3b8]';
}

function PartStatusChip({ status, onDark = false }: { status: SourcePartStatus; onDark?: boolean }) {
  if (status.tone === 'done') {
    return (
      <span className={cn('inline-flex items-center gap-1 text-[12px] font-semibold', onDark ? 'text-white' : 'text-[#059669]')}>
        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
        {status.label}
      </span>
    );
  }
  if (status.tone === 'locked') {
    return (
      <span className={cn('inline-flex items-center gap-1 text-[12px] font-medium', onDark ? 'text-white/80' : 'text-[#475569]')}>
        <Lock className="h-3 w-3" aria-hidden />
        {status.label}
      </span>
    );
  }
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 text-[12px] font-semibold',
        onDark ? 'text-white' : status.tone === 'missing' ? 'text-[#be123c]' : 'text-[#b45309]',
      )}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', dotClass(status.tone))} aria-hidden />
      {status.label}
    </span>
  );
}

function CardChip({ status }: { status: SourcePartStatus }) {
  const tone =
    status.tone === 'done'
      ? 'bg-[#d1fae5] text-[#047857]'
      : status.tone === 'missing'
        ? 'bg-[#ffe4e6] text-[#be123c]'
        : status.tone === 'waiting'
          ? 'bg-[#fef3c7] text-[#b45309]'
          : 'bg-[#f1f5f9] text-[#334155]';
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 text-[13px] font-semibold', tone)} data-testid="recon-sources-part-chip">
      {status.tone === 'done' ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> : null}
      {status.tone === 'locked' ? <Lock className="h-3 w-3" aria-hidden /> : null}
      {status.label}
    </span>
  );
}

export type SourcesContinue = {
  label: string;
  enabled: boolean;
  busy: boolean;
  onContinue: () => void;
};

function weekOfLabel(weekKey: string): string {
  const [y, m, d] = weekKey.split('-').map(Number);
  if (!y || !m || !d) return weekKey;
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function shortRange(start?: string, end?: string): string | null {
  if (!start || !end) return null;
  const fmt = (ymd: string) => {
    const [y, m, d] = ymd.split('-').map(Number);
    return { d, mon: new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12)).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }) };
  };
  const a = fmt(start.slice(0, 10));
  const b = fmt(end.slice(0, 10));
  return a.mon === b.mon ? `${a.d}–${b.d} ${b.mon}` : `${a.d} ${a.mon}–${b.d} ${b.mon}`;
}

function daysWithData(source: ReconRunSource): string {
  const days = Object.entries(source.coverage ?? {})
    .filter(([, v]) => v === 'covered' || v === 'covered_over_attest')
    .map(([k]) => k)
    .sort();
  if (days.length === 0) return 'nothing yet';
  if (days.length > 3) return `${days.length} days`;
  return days
    .map((ymd) => {
      const [y, m, d] = ymd.split('-').map(Number);
      return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
    })
    .join(', ');
}

/** One line per received file on the last card: "Uber weekly reports · 81 rows · 23–29 Nov". */
export function receivedLine(source: ReconRunSource): string {
  const bits = [source.label];
  if (source.status === 'attested_none') bits.push('marked no activity');
  else if (source.status === 'waived') bits.push('skipped by approver');
  else if (source.id === 'fuel_card_roam' && !source.lastUpload) bits.push('received from Roam');
  else if (source.lastUpload) {
    if (source.lastUpload.fromTtagPull) bits.push('pulled from T-Tag');
    if (source.lastUpload.rowCount != null) bits.push(`${source.lastUpload.rowCount} rows`);
    const r = shortRange(source.lastUpload.coverageStart, source.lastUpload.coverageEnd);
    if (r) bits.push(r);
  } else if (source.kind === 'native') {
    bits.push('filled in by Roam', daysWithData(source));
  } else {
    bits.push(daysWithData(source));
  }
  return bits.join(' · ');
}

export function ReconSourcesPartsDesk({
  parts,
  weekKey,
  renderSource,
  tollStrip,
  problemsBySource,
  onRemindRoam,
  remindBusyId,
  weekGrid,
  continueAction,
}: {
  parts: SourcePart[];
  weekKey: string;
  /** One file tile; `bigUpload` = the only required file in its part. */
  renderSource: (source: ReconRunSource, opts: { bigUpload: boolean }) => React.ReactNode;
  /** The "1 of 3 toll files received" line at the top of the Tolls card. */
  tollStrip?: React.ReactNode;
  /** Toll rows still to fix (they never block moving on). */
  problemsBySource: Record<string, number>;
  onRemindRoam: (sourceId: string) => void;
  remindBusyId: string | null;
  /** The week overview grid on the last card. */
  weekGrid: (sources: ReconRunSource[]) => React.ReactNode;
  continueAction?: SourcesContinue | null;
}) {
  // Kept by id, so a part appearing or dropping out after a refresh never moves the person.
  const [currentId, setCurrentId] = useState<SourcePartId>(() => parts[firstOpenSourcePart(parts)].id);
  const [direction, setDirection] = useState<'next' | 'back'>('next');
  const foundIndex = parts.findIndex((p) => p.id === currentId);
  const safeIndex = foundIndex >= 0 ? foundIndex : firstOpenSourcePart(parts);
  const current = parts[safeIndex];
  const last = safeIndex >= parts.length - 1;
  const pills = useChosenTabInView(current.id);
  const problemsIn = (p: SourcePart) => p.sources.reduce((n, s) => n + (problemsBySource[s.id] ?? 0), 0);

  const go = (to: number) => {
    if (to < 0 || to >= parts.length || to === safeIndex) return;
    setDirection(to > safeIndex ? 'next' : 'back');
    setCurrentId(parts[to].id);
  };
  const slide = cn('animate-in fade-in duration-300', direction === 'next' ? 'slide-in-from-right-8' : 'slide-in-from-left-8');
  const goToPart = (id: string) => go(parts.findIndex((p) => p.id === id));

  // Left / right arrow keys move Back / Next when no text box has focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (e.key === 'ArrowRight') go(safeIndex + 1);
      if (e.key === 'ArrowLeft') go(safeIndex - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="space-y-5" data-testid="recon-sources-parts">
      {/* Progress row: every part is a button. Phone: stays still under the step, and scrolls to the open part. */}
      <PhoneHelp text={`${current.id === 'check' ? 'Every required file for this week in one place.' : current.subtitle} Uploading the same file twice changes nothing.`} />
      <PhoneFixed>
      <div ref={pills} className="max-md:-mx-4 max-md:overflow-x-auto max-md:px-4 max-md:[scrollbar-width:none]">
        <ol className="max-md:mx-0 max-md:w-max max-md:!overflow-visible max-md:px-0 max-md:pb-0 max-md:pr-4 -mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none]" aria-label="Upload parts">
          {parts.map((p, i) => {
            const active = i === safeIndex;
            return (
              <li key={p.id} className="flex shrink-0">
                <button
                  type="button"
                  onClick={() => go(i)}
                  aria-current={active ? 'step' : undefined}
                  aria-label={`Part ${i + 1} ${p.short}: ${p.status.label}`}
                  data-testid={`recon-sources-pill-${p.id}`}
                  data-status={p.status.tone}
                  className={cn(
                    'flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-[14px] px-4 py-2 text-[14px] font-semibold transition max-md:min-h-12',
                    active
                      ? 'bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)]'
                      : 'border-[1.5px] border-[#e2e8f0] bg-white text-[#0b1026] hover:bg-[#f8f9fe] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100',
                  )}
                >
                  <span>
                    {i + 1} {p.short}
                  </span>
                  <PartStatusChip status={p.status} onDark={active} />
                </button>
              </li>
            );
          })}
        </ol>
        <div className="mt-3 max-md:hidden h-1.5 w-full overflow-hidden rounded-full bg-[#eef0f6] dark:bg-slate-800" aria-hidden>
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] transition-all duration-300"
            style={{ width: `${((safeIndex + 1) / parts.length) * 100}%` }}
          />
        </div>
      </div>
      </PhoneFixed>

      {/* One part at a time. The other parts stay mounted (hidden), so an open upload keeps its files. */}
      <section
        data-testid={`recon-sources-part-${current.id}`}
        aria-labelledby={`recon-sources-part-title-${current.id}`}
      >
        <header key={current.id} className={cn('max-md:hidden mb-5 flex flex-wrap items-start justify-between gap-3 border-t border-[#e9ecf5] pt-5 dark:border-slate-800', slide)}>
          <div className="min-w-0 flex-1">
            <h3 id={`recon-sources-part-title-${current.id}`} className='text-[22px] font-bold leading-7 text-[#0b1026] dark:text-slate-50' style={headingFont}>
              {current.title}
            </h3>
            <p className="mt-1 text-[14px] leading-5 text-[#475569] dark:text-slate-400">
              {current.id === 'check'
                ? `Every required file for the week of ${weekOfLabel(weekKey)} in one place.`
                : current.subtitle}
            </p>
          </div>
          <CardChip status={current.status} />
        </header>

        {current.id === 'check' ? (
          <div className={slide}>
            <CheckCard
              part={current}
              parts={parts}
              weekKey={weekKey}
              goToPart={goToPart}
              onRemindRoam={onRemindRoam}
              remindBusyId={remindBusyId}
              problemsIn={problemsIn}
              weekGrid={weekGrid}
              continueAction={continueAction}
            />
          </div>
        ) : null}
        {parts
          .filter((p) => p.id !== 'check')
          .map((p) => {
            const required = p.sources.filter((s) => s.requirement === 'required');
            const optional = p.sources.filter((s) => s.requirement !== 'required');
            return (
              <div
                key={p.id}
                hidden={p.id !== current.id}
                className={cn('space-y-4', slide)}
                data-testid={`recon-sources-body-${p.id}`}
              >
                {p.id === 'tolls' && tollStrip ? tollStrip : null}
                {required.map((s) => (
                  <div key={s.id}>{renderSource(s, { bigUpload: required.length === 1 })}</div>
                ))}
                {optional.length > 0 ? (
                  <p className="pt-2 text-[14px] font-semibold text-[#475569] dark:text-slate-400">Optional</p>
                ) : null}
                {optional.map((s) => (
                  <div key={s.id}>{renderSource(s, { bigUpload: false })}</div>
                ))}
                {problemsIn(p) > 0 ? (
                  <p className="flex items-start gap-2 rounded-2xl border border-[#fde68a] bg-[#fffbeb] px-4 py-3 text-[14px] text-[#b45309] dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
                    <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                    Fixing these rows now saves time in the Tolls step. They don&apos;t stop you moving on.
                  </p>
                ) : null}
                <p className="max-md:hidden flex items-start gap-2 pt-1 text-[13px] text-[#64748b] dark:text-slate-400">
                  <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                  Uploading the same file twice changes nothing.
                </p>
              </div>
            );
          })}

        <PhoneFooter>
        <footer className="flex items-center justify-between gap-3 border-[#e9ecf5] md:mt-6 md:border-t md:pt-5 dark:border-slate-800">
          <button
            type="button"
            onClick={() => go(safeIndex - 1)}
            disabled={safeIndex === 0}
            data-testid="recon-sources-back"
            className={SECONDARY}
          >
            <ArrowLeft className="h-4 w-4" aria-hidden />
            Back
          </button>
          <span className="text-[14px] font-medium text-[#475569] dark:text-slate-400">
            Part {safeIndex + 1} of {parts.length}
          </span>
          {last ? (
            <span className="w-[96px]" aria-hidden />
          ) : (
            <button type="button" onClick={() => go(safeIndex + 1)} data-testid="recon-sources-next" className={PRIMARY}>
              <span className="hidden sm:inline">Next: {parts[safeIndex + 1].title}</span>
              <span className="sm:hidden">Next</span>
              <ArrowRight className="h-4 w-4" aria-hidden />
            </button>
          )}
        </footer>
        </PhoneFooter>
      </section>
    </div>
  );
}

function CheckCard({
  part,
  parts,
  weekKey,
  goToPart,
  onRemindRoam,
  remindBusyId,
  problemsIn,
  weekGrid,
  continueAction,
}: {
  part: SourcePart;
  parts: SourcePart[];
  weekKey: string;
  goToPart: (id: string) => void;
  onRemindRoam: (sourceId: string) => void;
  remindBusyId: string | null;
  problemsIn: (p: SourcePart) => number;
  weekGrid: (sources: ReconRunSource[]) => React.ReactNode;
  continueAction?: SourcesContinue | null;
}) {
  const all = part.sources;
  const still = all.filter(isBlockingSource);
  const received = all.filter((s) => !isBlockingSource(s) && !(s.requirement !== 'required' && s.status !== 'received' && s.status !== 'attested_none'));
  const required = all.filter((s) => s.requirement === 'required');
  const titleOf = (id: string) => parts.find((p) => p.id === id)?.title ?? '';
  const ready = still.length === 0;

  return (
    <div className="space-y-6" data-testid="recon-sources-check">
      {ready ? (
        <StatusBox tone="good" title={`Every required file for the week of ${weekOfLabel(weekKey)} is in.`}>
          Nothing required is missing
        </StatusBox>
      ) : (
        <div>
          <div className="mb-2 flex items-center justify-between gap-3">
            <h4 className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">Still missing</h4>
            <span className="text-[13px] font-semibold text-[#be123c]">{still.length} required</span>
          </div>
          <ul
            className="divide-y divide-[#e9ecf5] overflow-hidden rounded-2xl border border-[#fecdd3] bg-white dark:divide-slate-800 dark:border-rose-900 dark:bg-slate-900"
            data-testid="recon-sources-still-missing"
          >
            {still.map((s) => {
              const roam = isWaitingOnRoam(s);
              const partId = partIdForSource(s.id);
              return (
                <li key={s.id} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <span className="flex min-w-0 items-start gap-3 text-[15px] text-[#0b1026] dark:text-slate-100">
                    <span className={cn('mt-2 h-2 w-2 shrink-0 rounded-full', isMissingSource(s) ? 'bg-[#e11d48]' : 'bg-[#d97706]')} aria-hidden />
                    <span>
                      <span className="font-semibold">{s.label}</span>
                      <span className="text-[#475569] dark:text-slate-400"> · {titleOf(partId)}{roam ? ' · Roam sends this' : ''}</span>
                    </span>
                  </span>
                  {roam ? (
                    <button type="button" className={SECONDARY} disabled={remindBusyId === s.id} onClick={() => onRemindRoam(s.id)}>
                      {remindBusyId === s.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Bell className="h-4 w-4" aria-hidden />}
                      Remind Roam
                    </button>
                  ) : (
                    <button type="button" className={SECONDARY} onClick={() => goToPart(partId)}>
                      Go to {titleOf(partId)}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {received.length > 0 ? (
        <div data-testid="recon-sources-received">
          <TickList title="Received">
            {received.map((s) => (
              <TickRow key={s.id} tone={s.kind === 'native' && !s.lastUpload ? 'quiet' : 'good'}>
                {receivedLine(s)}
              </TickRow>
            ))}
          </TickList>
        </div>
      ) : null}

      {required.length > 0 ? <WeekOverview grid={weekGrid(required)} /> : null}

      {parts
        .filter((p) => p.id !== 'check' && problemsIn(p) > 0)
        .map((p) => {
          const n = problemsIn(p);
          return (
            <div
              key={p.id}
              className="flex flex-col gap-3 rounded-2xl border border-[#fde68a] bg-[#fffbeb] px-4 py-3 sm:flex-row sm:items-center sm:justify-between dark:border-amber-900 dark:bg-amber-950/30"
              data-testid={`recon-sources-fix-${p.id}`}
            >
              <p className="text-[14px] text-[#b45309] dark:text-amber-300">
                {n} toll {n === 1 ? 'row' : 'rows'} in the {p.title} {n === 1 ? 'file still needs' : 'files still need'} a fix.
                You can fix {n === 1 ? 'it' : 'them'} now in {p.title} or later in the Tolls step.
              </p>
              <button type="button" className={SECONDARY} onClick={() => goToPart(p.id)}>
                Go to {p.title}
              </button>
            </div>
          );
        })}

      {continueAction ? (
        <Panel className="flex flex-col gap-3 p-4 max-md:border max-md:border-[#e9ecf5] max-md:!bg-white sm:flex-row sm:items-center sm:justify-between md:p-5">
          <div className="min-w-0">
            <p className='text-[16px] font-bold text-[#0b1026] dark:text-slate-50' style={headingFont}>{continueAction.label}</p>
            <p
              className={cn(
                'text-[13px] font-semibold',
                !ready ? 'text-[#be123c]' : continueAction.enabled ? 'text-[#059669]' : 'text-[#b45309]',
              )}
            >
              {!ready
                ? `${still.length} required ${still.length === 1 ? 'file' : 'files'} still to come`
                : continueAction.enabled
                  ? 'Ready'
                  : 'Roam is still working out this week’s numbers. This unlocks on its own.'}
            </p>
          </div>
          <button
            type="button"
            className={cn(PRIMARY, 'w-full sm:w-auto')}
            disabled={!continueAction.enabled || continueAction.busy}
            onClick={continueAction.onContinue}
            data-testid="recon-sources-continue"
          >
            {continueAction.busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {continueAction.label}
            {continueAction.busy ? null : <ArrowRight className="h-4 w-4" aria-hidden />}
          </button>
        </Panel>
      ) : null}
    </div>
  );
}

/** Week overview: the grid on desktop; on phones a button opens it (Stitch "View week overview"). */
function WeekOverview({ grid }: { grid: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <h4 className="mb-2 hidden text-[15px] font-semibold text-[#0b1026] md:block dark:text-slate-100">Week overview</h4>
      <button
        type="button"
        className={cn(SECONDARY, 'md:hidden')}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {open ? 'Hide week overview' : 'View week overview'}
      </button>
      <div className={cn(open ? 'mt-3 block' : 'hidden', 'md:mt-0 md:block')}>{grid}</div>
    </div>
  );
}
