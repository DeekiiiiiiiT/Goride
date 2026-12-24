/**
 * Fleet Admin › Gas cards: the page's pieces (Stitch "Roam Fleet Gas cards" WEB A1–A9 and PHONE B1–B11).
 * Each piece takes `phone` and draws the desktop or the phone version.
 */
import React, { useEffect } from 'react';
import { Button, Chip, CompanyAvatar, cx, Icon, IconCircle, PlateBox, type Tone } from '../revamp/ui';
import type { ImportRecord, ImportResult, LateLine, LogRow, OpenUnmatched, PullStatus } from './gasCardsApi';
import {
  ACTION_LABEL, cardShort, dayLabel, HELD_TEXT, jmd, lineWhen, logReason, plural, PROBLEMS, rangeLabel, shortRange, timeOnly,
  whenFull, whenShort, type ProblemReason,
} from './gasCardsFormat';
import type { PullPanel } from './useJaaPull';

export type FleetName = (orgId: string) => string;

/* ── Small shared bits ───────────────────────────────────────────────────── */

export function SectionCard({ children, className, testId, reason }: { children: React.ReactNode; className?: string; testId?: string; reason?: string }) {
  return (
    <section className={cx('fa-card p-6', className)} data-testid={testId} data-reason={reason}>
      {children}
    </section>
  );
}

export function SectionHead({ title, sub, count, countTone = 'neutral' }: { title: string; sub?: string; count?: React.ReactNode; countTone?: Tone }) {
  return (
    <div className="mb-4">
      <div className="flex items-center gap-3">
        <h2 className="fa-head text-[20px] font-bold leading-[28px] text-[#0f172a]">{title}</h2>
        {count != null ? <Chip tone={countTone} dot={countTone !== 'neutral'}>{count}</Chip> : null}
      </div>
      {sub ? <p className="mt-1 text-[14px] text-[#475569]">{sub}</p> : null}
    </div>
  );
}

/** Edge colour bar on top of a panel. */
function TopEdge({ tone }: { tone: 'harbour' | 'rose' }) {
  return <div className={cx('absolute inset-x-0 top-0 h-1.5', tone === 'harbour' ? 'fa-harbour' : 'bg-[#fda4af]')} />;
}

/** Phone bottom sheet (drawn as B3, B6, B8). */
export function Sheet({ title, icon, iconTone, onClose, children, footer, label }: {
  title: React.ReactNode; icon?: string; iconTone?: Tone; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; label: string;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={label}>
      <div className="absolute inset-0 bg-[#334155]/45 backdrop-blur-[6px]" onClick={onClose} />
      <div className="absolute inset-x-0 bottom-0 max-h-[90vh] overflow-y-auto rounded-t-[28px] bg-white px-5 pb-6 pt-3 shadow-[0_-16px_40px_-20px_rgba(15,23,42,0.4)]">
        <div className="mx-auto mb-4 h-1.5 w-12 rounded-full bg-[#cbd5e1]" />
        <div className="mb-4 flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            {icon ? <IconCircle tone={iconTone ?? 'teal'} icon={icon} size={48} /> : null}
            <h2 className="fa-head min-w-0 text-[22px] font-bold leading-[28px] text-[#0f172a]">{title}</h2>
          </div>
          <button type="button" onClick={onClose} className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-full border-[1.5px] border-[#cbd5e1] px-4 text-[15px] font-semibold text-[#0f172a]">
            Close <Icon name="close" className="text-[18px]" />
          </button>
        </div>
        <div className="space-y-4 text-[15px] text-[#475569]">{children}</div>
        {footer ? <div className="mt-6 flex flex-col gap-3">{footer}</div> : null}
      </div>
    </div>
  );
}

/** Phone sticky bottom button bar. */
export function BottomBar({ children }: { children: React.ReactNode }) {
  return <div className="fixed inset-x-0 bottom-0 z-20 border-t border-[#e2e8f0] bg-white/95 px-4 pb-5 pt-3 backdrop-blur">{children}</div>;
}

export function AccountChip({ label }: { label: string }) {
  const initials = label.replace(/\[.*\]/, '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || 'JA';
  return (
    <span className="inline-flex items-center gap-2.5 rounded-full border border-[#e2e8f0] bg-white py-1.5 pl-1.5 pr-4 text-[14px] font-bold text-[#0f172a] shadow-sm">
      <span className="fa-harbour flex h-8 w-8 items-center justify-center rounded-[10px] text-[12px] font-extrabold">{initials}</span>
      {label}
    </span>
  );
}

/* ── Status card (A1 top, B1 top) ────────────────────────────────────────── */

export function statusText(status: PullStatus | null): string {
  if (!status) return '';
  if (status.pulledUpTo) {
    const last = status.lastRun;
    const by = last?.startedByName ? ` by ${last.startedByName}` : '';
    const when = last ? ` · last pull ${whenShort(last.finishedAt || last.startedAt)}${by}` : '';
    return `Pulled up to ${dayLabel(status.pulledUpTo)}${when}.`;
  }
  if (status.lastUploadAt) {
    const day = new Date(Date.parse(status.lastUploadAt)).toLocaleDateString('en-CA', { timeZone: 'America/Jamaica' });
    return `Never pulled. Last statement upload: ${dayLabel(day)}.`;
  }
  return 'Never pulled.';
}

export function StatusCard({
  phone, status, account, pullReason, pullDisabled, starting, extMissing, onPull, onUpload, onHowTo, tiles,
}: {
  phone: boolean;
  status: PullStatus | null;
  account: string;
  pullReason: string | null;
  pullDisabled: boolean;
  starting: boolean;
  extMissing: boolean;
  onPull: () => void;
  onUpload: () => void;
  onHowTo: () => void;
  tiles: { newFills: number; waiting: number; weeks: number };
}) {
  const used = status ? `${status.pullsToday} of ${status.settings.maxPerDay} pulls used today.` : '';
  const pullBtn = (
    <Button kind="primary" icon="cloud_download" disabled={pullDisabled || starting} onClick={onPull} data-testid="jaa-pull-button" className={phone ? 'w-full' : undefined}>
      {starting ? 'Starting…' : 'Pull from Advance Fleet Card'}
    </Button>
  );
  const reason = pullReason ? (
    <p className={cx('mt-2 text-[14px] text-[#475569]', phone && 'text-center')} data-testid="jaa-pull-reason">{pullReason}</p>
  ) : null;

  if (phone) {
    return (
      <>
        <SectionCard className="relative overflow-hidden">
          <div className="mb-3"><AccountChip label={account} /></div>
          <p className="fa-head text-[17px] font-bold leading-[24px] text-[#0f172a]" data-testid="jaa-status">{statusText(status)}</p>
          {used ? <p className="mt-1 text-[14px] text-[#64748b]">{used}</p> : null}
          <div className="mt-4">
            {pullBtn}
            <p className="mt-2 flex items-center justify-center gap-2 text-[14px] text-[#475569]" data-testid="jaa-phone-computer-only">
              <Icon name="laptop" className="text-[18px]" />
              Needs Chrome or Edge on a computer.
            </p>
          </div>
        </SectionCard>
        <Tiles phone tiles={tiles} />
      </>
    );
  }

  return (
    <SectionCard className="relative grid overflow-hidden p-0 lg:grid-cols-[1fr_300px]">
      <div className="p-6">
        <div className="flex items-start gap-4">
          <IconCircle tone="teal" icon="local_gas_station" size={48} />
          <div>
            <p className="fa-head text-[18px] font-bold leading-[26px] text-[#0f172a]" data-testid="jaa-status">{statusText(status)}</p>
            {used ? <p className="mt-1 text-[14px] text-[#64748b]">{used}</p> : null}
          </div>
        </div>
        {extMissing ? (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-[16px] bg-[#eef2ff] p-4" data-testid="jaa-extension-missing">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-[12px] bg-white text-[#4338ca]"><Icon name="extension" /></span>
              <span className="fa-head text-[17px] font-bold text-[#0f172a]">Add the Roam staff reader</span>
            </div>
            <Button size="sm" onClick={onHowTo}>How to add it</Button>
          </div>
        ) : null}
        <div className="mt-5 flex flex-wrap items-start gap-3">
          <div>
            {pullBtn}
            {reason}
          </div>
          <Button onClick={onUpload} data-testid="jaa-upload-button">Upload statement instead</Button>
        </div>
        <div className="mt-6"><Tiles phone={false} tiles={tiles} /></div>
      </div>
      <div aria-hidden className="relative hidden items-center justify-center bg-gradient-to-br from-[#e0f2fe] via-[#ecfeff] to-[#d1fae5] lg:flex">
        <div className="relative">
          <span className="material-symbols-outlined fa-fill text-[#0d9488]/80" style={{ fontSize: 120 }}>local_gas_station</span>
          <span className="material-symbols-outlined fa-fill absolute -bottom-2 -right-10 rotate-[-12deg] text-[#0ea5e9]/80" style={{ fontSize: 84 }}>credit_card</span>
        </div>
      </div>
    </SectionCard>
  );
}

function Tiles({ phone, tiles }: { phone: boolean; tiles: { newFills: number; waiting: number; weeks: number } }) {
  const items: Array<{ v: number; label: string; tone: Tone; icon: string }> = [
    { v: tiles.newFills, label: phone ? 'New fills' : 'New fills last pull', tone: 'teal', icon: 'check_circle' },
    { v: tiles.waiting, label: 'Waiting for you', tone: 'amber', icon: 'hourglass_top' },
    { v: tiles.weeks, label: 'Weeks received', tone: 'sky', icon: 'calendar_month' },
  ];
  return (
    <div className="grid grid-cols-3 gap-3">
      {items.map((t) => (
        <div key={t.label} className={cx('fa-card relative overflow-hidden', phone ? 'p-4' : 'p-5')}>
          <div className={cx('absolute inset-x-0 top-0 h-1', t.tone === 'teal' ? 'bg-[#0d9488]' : t.tone === 'amber' ? 'bg-[#f97316]' : 'bg-[#38bdf8]')} />
          {!phone ? <IconCircle tone={t.tone} icon={t.icon} size={32} /> : null}
          <div className={cx('fa-head fa-nums font-extrabold text-[#0f172a]', phone ? 'text-[30px]' : 'mt-3 text-[32px]')}>{t.v}</div>
          <div className="text-[14px] font-semibold leading-[18px] text-[#475569]">{t.label}</div>
        </div>
      ))}
    </div>
  );
}

/* ── Pull in progress (A2) ───────────────────────────────────────────────── */

type StepState = 'done' | 'now' | 'todo' | 'bad';

function StepDot({ n, state }: { n: number; state: StepState }) {
  if (state === 'done') return <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#ccfbf1] text-[#0f766e]"><Icon name="check" className="text-[18px]" /></span>;
  if (state === 'bad') return <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#ffe4e6] font-bold text-[#be123c]">!</span>;
  return (
    <span className={cx('flex h-8 w-8 items-center justify-center rounded-full text-[14px] font-bold', state === 'now' ? 'fa-harbour' : 'border-2 border-[#cbd5e1] text-[#475569]')}>
      {n}
    </span>
  );
}

export function ProgressPanel({ panel, phone, onOpenAgain, onCancel }: {
  panel: Extract<NonNullable<PullPanel>, { kind: 'progress' }>; phone: boolean; onOpenAgain: () => void; onCancel: () => void;
}) {
  const st = (n: 1 | 2 | 3): StepState => (panel.step > n ? 'done' : panel.step === n ? 'now' : 'todo');
  const reading = panel.step === 2 && panel.label ? panel.label : `Reading ${shortRange(panel.from, panel.to)}`;
  return (
    <SectionCard className="relative overflow-hidden" testId="jaa-progress">
      <TopEdge tone="harbour" />
      <div className="mb-5 flex items-center justify-between gap-3">
        <h2 className="fa-head text-[22px] font-bold text-[#0f172a]">Pulling from Advance Fleet Card</h2>
        <Chip tone="indigo">Running</Chip>
      </div>
      <ol className="space-y-5">
        <li className="flex items-start justify-between gap-3" data-testid="jaa-step-signin" data-state={st(1)}>
          <div className="flex items-start gap-4">
            <StepDot n={1} state={st(1)} />
            <div>
              <div className={cx('text-[16px]', st(1) === 'now' ? 'font-bold text-[#0f172a]' : 'text-[#475569]')}>Sign in to Advance Fleet Card in the tab we opened</div>
              {st(1) === 'now' ? <div className="text-[14px] text-[#64748b]">Waiting for you · stops after 10 minutes</div> : null}
            </div>
          </div>
          {st(1) === 'now' && !phone ? <Button size="sm" onClick={onOpenAgain} data-testid="jaa-open-again">Open it again</Button> : null}
        </li>
        <li className="flex items-start gap-4" data-testid="jaa-step-reading" data-state={st(2)}>
          <StepDot n={2} state={st(2)} />
          <div className={cx('pt-1 text-[16px]', st(2) === 'now' ? 'font-bold text-[#0f172a]' : 'text-[#475569]')}>{reading}</div>
        </li>
        <li className="flex items-start gap-4" data-testid="jaa-step-saving" data-state={st(3)}>
          <StepDot n={3} state={st(3)} />
          <div className={cx('pt-1 text-[16px]', st(3) === 'now' ? 'font-bold text-[#0f172a]' : 'text-[#475569]')}>{panel.step === 3 && panel.label ? panel.label : 'Saving'}</div>
        </li>
      </ol>
      <div className="mt-6 h-2 overflow-hidden rounded-full bg-[#eef2f7]" role="progressbar" aria-valuenow={panel.pct} aria-valuemin={0} aria-valuemax={100} aria-label="Pull progress">
        <div className="fa-harbour h-full rounded-full transition-all duration-500" style={{ width: `${Math.max(4, panel.pct)}%` }} />
      </div>
      <div className="mt-5 flex justify-end gap-3">
        {st(1) === 'now' && phone ? <Button size="sm" onClick={onOpenAgain} data-testid="jaa-open-again">Open it again</Button> : null}
        {panel.step < 3 ? <Button kind="danger" size="sm" onClick={onCancel} data-testid="jaa-cancel">Cancel</Button> : null}
      </div>
    </SectionCard>
  );
}

/* ── Summary (A3, B2) ────────────────────────────────────────────────────── */

export function SummaryPanel({
  source, result, late, from, to, finishedAt, fleetName, phone, onAddCard, onDone, asScreen,
}: {
  source: 'pull' | 'upload';
  result: ImportResult;
  late: LateLine[];
  from: string | null;
  to: string | null;
  finishedAt: string;
  fleetName: FleetName;
  phone: boolean;
  onAddCard: (cardCode: string) => void;
  onDone: () => void;
  asScreen?: boolean;
}) {
  const cards = groupCards(result.unmatched.map((u) => ({ cardCode: u.cardCode, amount: u.amount, plate: u.plate, model: u.vehicleModel })));
  const lateRows = groupLate(late);
  const title = source === 'pull' ? 'Pull done' : 'Upload saved';
  const head = (
    <div className="flex items-start justify-between gap-3">
      <div className="flex items-start gap-4">
        <IconCircle tone="teal" icon="check" size={48} />
        <div>
          <h2 className="fa-head text-[22px] font-bold text-[#0f172a]">{title}</h2>
          <div className="text-[14px] text-[#475569]">
            {from && to ? `${rangeLabel(from, to, true)} · ` : ''}
            {whenFull(finishedAt)}
          </div>
        </div>
      </div>
      <Chip tone="teal">Done</Chip>
    </div>
  );
  const sub = (t: string) => <h3 className="mb-2 mt-6 border-b border-[#e2e8f0] pb-2 text-[14px] font-semibold text-[#334155]">{t}</h3>;
  const nothing = result.fleets.length === 0 && result.fees.count === 0 && cards.length === 0;

  const body = (
    <>
      {sub('Fleets')}
      {result.fleets.length === 0 ? <p className="text-[14px] text-[#64748b]">{nothing ? 'Nothing new: every line was already in Roam.' : 'No fleet lines.'}</p> : null}
      {result.fleets.map((f) => (
        <div key={f.organizationId} className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f1f5f9] py-3" data-testid="jaa-summary-fleet">
          <div className="flex items-center gap-3">
            <CompanyAvatar id={f.organizationId} name={fleetName(f.organizationId)} size={40} />
            <div>
              <div className="font-semibold text-[#0f172a]">{fleetName(f.organizationId)}</div>
              <div className="text-[14px] text-[#475569]">
                {plural(f.fills, 'new fill')} · {jmd(f.amount)} · {f.declined} declined · {f.duplicates} already in Roam
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {f.fills ? <Chip tone="teal">{f.fills} new</Chip> : null}
            {f.declined ? <Chip tone="rose">{f.declined} declined</Chip> : null}
            {f.duplicates ? <Chip tone="neutral">{f.duplicates} already in Roam</Chip> : null}
          </div>
        </div>
      ))}
      {result.fees.count ? (
        <div data-testid="jaa-summary-fees">
          {sub('Card fees')}
          <div className="flex items-center justify-between gap-3 py-2">
            <div className="flex items-center gap-3">
              <IconCircle tone="teal" icon="receipt_long" />
              <span className="font-semibold text-[#0f172a]">{plural(result.fees.count, 'card fee')} · {jmd(result.fees.amount)}</span>
            </div>
            <Chip tone="neutral">Roam&apos;s cost</Chip>
          </div>
        </div>
      ) : null}
      {cards.length ? (
        <div>
          {sub('Cards not in Roam')}
          {cards.map((c) => (
            <div key={c.cardCode} className="flex flex-wrap items-center justify-between gap-3 py-2">
              <div className="flex items-center gap-3">
                <IconCircle tone="rose" icon="credit_card" />
                <div>
                  <div className="flex flex-wrap items-center gap-2 font-semibold text-[#0f172a]">
                    Card {cardShort(c.cardCode)} {c.plate ? <PlateBox plate={c.plate} /> : null}
                    {c.model ? <span className="font-normal text-[#475569]">{c.model}</span> : null}
                  </div>
                  <div className="text-[14px] text-[#475569]">{plural(c.count, 'fill')} · {jmd(c.amount)}</div>
                </div>
              </div>
              <Button size="sm" onClick={() => onAddCard(c.cardCode)} className={phone ? 'w-full' : undefined} data-testid="jaa-add-card">Add card</Button>
            </div>
          ))}
        </div>
      ) : null}
      {lateRows.length ? (
        <div data-testid="jaa-summary-late">
          {sub('Closed weeks')}
          <p className="mb-2 text-[14px] text-[#475569]">These fills are in weeks that are already closed. They&apos;re waiting in week recon.</p>
          {lateRows.map((l) => (
            <div key={`${l.organizationId}-${l.date}`} className="flex flex-wrap items-center justify-between gap-3 py-2">
              <div className="flex items-center gap-3">
                <IconCircle tone="rose" icon="calendar_month" />
                <span className="font-semibold text-[#0f172a]">{fleetName(l.organizationId)} · {lineWhen(l.date)} · {jmd(l.amount)}</span>
              </div>
              <Chip tone="rose">Waiting in week recon</Chip>
            </div>
          ))}
        </div>
      ) : null}
      {result.weeks.length ? (
        <div data-testid="jaa-summary-weeks">
          {sub('Weeks received')}
          {result.weeks.map((w) => (
            <div key={w} className="flex items-center justify-between gap-3 border-b border-[#f1f5f9] py-2.5 last:border-0">
              <span className="flex items-center gap-3 text-[15px] text-[#0f172a]"><Icon name="check_circle" className="text-[20px] text-[#0f766e]" />{rangeLabel(w, addDaysIso(w, 6), true)}</span>
              <Chip tone="teal">Received</Chip>
            </div>
          ))}
        </div>
      ) : null}
      {result.held ? <p className="mt-4 rounded-[12px] bg-[#fffbeb] p-3 text-[14px] text-[#92400e]">{plural(result.held, 'line')} waiting for you to look at.</p> : null}
      {result.leftOut || result.failed || result.problems.length ? (
        <p className="mt-4 rounded-[12px] bg-[#fff7ed] p-3 text-[14px] text-[#9a3412]">
          {result.leftOut ? `${plural(result.leftOut, 'line')} left out. ` : ''}
          {result.failed ? `${plural(result.failed, 'line')} didn't save; pull or upload again to add them. ` : ''}
          {result.problems.length && !result.failed ? `${plural(result.problems.length, 'line')} couldn't be read.` : ''}
        </p>
      ) : null}
    </>
  );

  if (asScreen) {
    return (
      <div data-testid="jaa-summary">
        <SectionCard className="mb-4">{head}</SectionCard>
        <SectionCard>{body}</SectionCard>
        <BottomBar>
          <Button kind="primary" onClick={onDone} className="w-full" data-testid="jaa-done">Done</Button>
        </BottomBar>
      </div>
    );
  }
  return (
    <SectionCard className="relative overflow-hidden" testId="jaa-summary">
      <TopEdge tone="harbour" />
      {head}
      {body}
      <div className="mt-6 flex justify-end">
        <Button kind="primary" onClick={onDone} data-testid="jaa-done" className={phone ? 'w-full' : undefined}>Done</Button>
      </div>
    </SectionCard>
  );
}

function addDaysIso(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function groupCards(lines: Array<{ cardCode: string; amount: number; plate?: string; model?: string }>) {
  const map = new Map<string, { cardCode: string; count: number; amount: number; plate?: string; model?: string }>();
  for (const l of lines) {
    const g = map.get(l.cardCode) || { cardCode: l.cardCode, count: 0, amount: 0, plate: l.plate, model: l.model };
    g.count += 1;
    g.amount = Math.round((g.amount + l.amount) * 100) / 100;
    g.plate = g.plate || l.plate;
    g.model = g.model || l.model;
    map.set(l.cardCode, g);
  }
  return [...map.values()];
}

function groupLate(late: LateLine[]) {
  const map = new Map<string, LateLine>();
  for (const l of late) {
    const k = `${l.organizationId}|${l.date}`;
    const g = map.get(k) || { ...l, amount: 0 };
    g.amount = Math.round((g.amount + l.amount) * 100) / 100;
    map.set(k, g);
  }
  return [...map.values()];
}

/* ── Problem (A4) ────────────────────────────────────────────────────────── */

export function ProblemPanel({ reason, nextAllowedAt, from, to, message, phone, onAction, onClose }: {
  reason: ProblemReason; nextAllowedAt?: string | null; from?: string; to?: string; message?: string; phone: boolean;
  onAction: (a: (typeof PROBLEMS)[ProblemReason]['action']) => void; onClose: () => void;
}) {
  const p = PROBLEMS[reason];
  const text = reason === 'limit' ? `${p.text}${nextAllowedAt ? timeOnly(nextAllowedAt) : 'a later time'}.` : p.text;
  const runProblem = !['limit', 'paused', 'too_old', 'extension_busy', 'extension_reload', 'running'].includes(reason);
  const steps: Array<{ label: string; state: StepState }> = runProblem
    ? reason === 'signin_timeout' || reason === 'cancelled'
      ? [{ label: 'Signed in', state: reason === 'cancelled' ? 'todo' : 'bad' }, { label: from && to ? `Reading ${shortRange(from, to)}` : 'Reading', state: 'todo' }, { label: 'Saving', state: 'todo' }]
      : reason === 'import_failed'
        ? [{ label: 'Signed in', state: 'done' }, { label: from && to ? `Reading ${shortRange(from, to)}` : 'Reading', state: 'done' }, { label: 'Saving', state: 'bad' }]
        : [{ label: 'Signed in', state: reason === 'signed_out' || reason === 'site_down' ? 'bad' : 'done' }, { label: from && to ? `Reading ${shortRange(from, to)}` : 'Reading', state: reason === 'signed_out' || reason === 'site_down' ? 'todo' : 'bad' }, { label: 'Saving', state: 'todo' }]
    : [];
  const primary = p.action !== 'close';
  return (
    <SectionCard className="relative overflow-hidden" testId="jaa-problem" reason={reason}>
      <TopEdge tone="rose" />
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-4">
          <IconCircle tone="rose" icon={runProblem ? 'cloud_off' : 'schedule'} size={48} />
          <h2 className="fa-head text-[22px] font-bold text-[#0f172a]">{runProblem ? 'Pull stopped' : "Can't pull right now"}</h2>
        </div>
        <Chip tone="rose">{runProblem ? 'Stopped' : 'Waiting'}</Chip>
      </div>
      <p className="mt-4 text-[17px] text-[#0f172a] md:pl-16">{text}</p>
      {message && reason === 'extension_failed' ? <p className="mt-1 text-[14px] text-[#64748b] md:pl-16">{message}</p> : null}
      {steps.length ? (
        <ul className="mt-4 space-y-2.5 md:pl-16">
          {steps.map((s) => (
            <li key={s.label} className="flex items-center gap-3 text-[15px] text-[#334155]">
              {s.state === 'done' ? <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#5eead4]/60 text-[#0f766e]"><Icon name="check" className="text-[16px]" /></span>
                : s.state === 'bad' ? <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#ffe4e6] text-[13px] font-bold text-[#be123c]">!</span>
                  : <span className="h-6 w-6 rounded-full border-2 border-[#cbd5e1]" />}
              {s.label}
            </li>
          ))}
        </ul>
      ) : null}
      <div className={cx('mt-6 flex gap-3', phone ? 'flex-col-reverse' : 'justify-end')}>
        {primary ? <Button onClick={onClose} className={phone ? 'w-full' : undefined}>Close</Button> : null}
        <Button kind={primary ? 'primary' : 'secondary'} onClick={() => (primary ? onAction(p.action) : onClose())} data-testid="jaa-problem-action" className={phone ? 'w-full' : undefined}>
          {ACTION_LABEL[p.action]}
        </Button>
      </div>
    </SectionCard>
  );
}

/* ── Waiting for staff (A1, B1) ─────────────────────────────────────────── */

export function UnmatchedList({ rows, phone, busyId, onAddCard, onRetry, onHeld }: {
  rows: OpenUnmatched[]; phone: boolean; busyId: string | null; onAddCard: (cardCode: string) => void; onRetry: (row: OpenUnmatched) => void;
  onHeld: (row: OpenUnmatched, action: 'fuel' | 'leave') => void;
}) {
  // A held line needs a yes or no from staff; the others need their card added.
  const actions = (r: OpenUnmatched) =>
    r.reason ? (
      <>
        {r.amount > 0 ? <Button size="sm" onClick={() => onHeld(r, 'fuel')} data-testid="jaa-held-fuel" change>Save as fuel</Button> : null}
        <Button size="sm" onClick={() => onHeld(r, 'leave')} data-testid="jaa-held-leave" change>Leave out</Button>
      </>
    ) : (
      <>
        <Button size="sm" onClick={() => onAddCard(r.cardCode)} data-testid="jaa-add-card">Add card</Button>
        <Button size="sm" disabled={busyId === r.id} onClick={() => onRetry(r)} data-testid="jaa-retry">{busyId === r.id ? 'Trying…' : 'Retry'}</Button>
      </>
    );
  const why = (r: OpenUnmatched) => <Chip tone="amber">{r.reason ? HELD_TEXT[r.reason] ?? 'Needs a look' : "Card isn't in Roam"}</Chip>;
  const when = (r: OpenUnmatched) => {
    const [d, t] = String(r.transDate || '').split('T');
    return d ? lineWhen(d, t?.slice(0, 5)) : '—';
  };
  const head = <SectionHead title="Waiting for you" sub={phone ? undefined : "These lines don't count for any fleet yet."} count={plural(rows.length, 'line')} countTone="amber" />;
  if (!rows.length) {
    return (
      <SectionCard testId="jaa-unmatched">
        <SectionHead title="Waiting for you" />
        <div className="flex flex-col items-center py-6 text-center">
          <IconCircle tone="teal" icon="check_circle" size={48} />
          <p className="fa-head mt-3 text-[16px] font-bold text-[#0f172a]">Nothing is waiting.</p>
        </div>
      </SectionCard>
    );
  }
  if (phone) {
    return (
      <div data-testid="jaa-unmatched">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="fa-head text-[22px] font-bold text-[#0f172a]">Waiting for you</h2>
          <Chip tone="amber">{plural(rows.length, 'line')}</Chip>
        </div>
        <div className="space-y-3">
          {rows.map((r) => (
            <SectionCard key={r.id} className="p-5" testId="jaa-unmatched-row">
              <div className="flex items-start justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 font-semibold text-[#0f172a]">Card {cardShort(r.cardCode)} {r.plate ? <PlateBox plate={r.plate} /> : null}</div>
                <div className="fa-head text-[18px] font-bold text-[#0f172a]">{jmd(r.amount)}</div>
              </div>
              {r.vehicleModel ? <div className="mt-1 text-[14px] text-[#475569]">{r.vehicleModel}</div> : null}
              <div className="mt-2 text-[15px] text-[#334155]">{when(r)}{r.liters ? ` · ${r.liters} L` : ''}</div>
              {r.vendor ? <div className="text-[15px] text-[#334155]">{r.vendor}</div> : null}
              <div className="mt-2">{why(r)}</div>
              <div className="mt-4 flex gap-3 [&>button]:min-h-[48px] [&>button]:flex-1">{actions(r)}</div>
            </SectionCard>
          ))}
        </div>
      </div>
    );
  }
  return (
    <SectionCard testId="jaa-unmatched">
      {head}
      <table className="w-full text-left text-[15px]">
        <thead>
          <tr className="border-b border-[#e2e8f0] text-[13px] font-semibold text-[#334155]">
            <th className="py-3 pr-3">Card</th><th className="py-3 pr-3">When</th><th className="py-3 pr-3 text-right max-lg:hidden">Amount</th>
            <th className="py-3 pr-3 text-right max-lg:hidden">Litres</th><th className="py-3 pr-3 max-lg:hidden">Station</th><th className="py-3 text-right">Actions</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b border-[#f1f5f9] last:border-0" data-testid="jaa-unmatched-row">
              <td className="py-3 pr-3">
                <div className="flex flex-wrap items-center gap-2 font-semibold text-[#0f172a]">Card {cardShort(r.cardCode)} {why(r)}</div>
                {r.plate || r.vehicleModel ? (
                  <div className="mt-1 flex items-center gap-2 text-[13px] text-[#475569]">{r.plate ? <PlateBox plate={r.plate} /> : null}{r.vehicleModel}</div>
                ) : null}
              </td>
              <td className="py-3 pr-3 text-[#334155]"><span className="fa-nums block font-semibold text-[#0f172a] lg:hidden">{jmd(r.amount)}</span>{when(r)}<span className="block text-[14px] lg:hidden">{[r.vendor, r.liters ? `${r.liters} L` : ''].filter(Boolean).join(' · ')}</span></td>
              <td className="fa-nums py-3 pr-3 text-right font-semibold text-[#0f172a] max-lg:hidden">{jmd(r.amount)}</td>
              <td className="fa-nums whitespace-nowrap py-3 pr-3 text-right text-[#334155] max-lg:hidden">{r.liters ? `${r.liters} L` : '—'}</td>
              <td className="py-3 pr-3 text-[#334155] max-lg:hidden">{r.vendor || '—'}</td>
              <td className="py-3">
                <div className="flex justify-end gap-2 whitespace-nowrap max-lg:flex-col">{actions(r)}</div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </SectionCard>
  );
}

/* ── Imports (A1, B7) ────────────────────────────────────────────────────── */

export function importLines(r: ImportRecord): string {
  const declined = r.declined || 0;
  const fills = Math.max(0, (r.savedEntries || 0) - declined);
  const bits = [plural(fills, 'fill')];
  if (declined) bits.push(`${declined} declined`);
  if (r.feeCount) bits.push(plural(r.feeCount, 'fee'));
  if (r.unmatchedCount) bits.push(`${r.unmatchedCount} waiting`);
  return bits.join(' · ');
}

export function importDates(r: ImportRecord, withYear = false): string {
  if (r.fromDate && r.toDate) return rangeLabel(r.fromDate, r.toDate, withYear);
  const w = r.statementWeeks || [];
  if (w.length) return rangeLabel(w[0], addDaysIso(w[w.length - 1], 6), withYear);
  return '—';
}

export function ImportsList({ rows, phone, onRemove }: { rows: ImportRecord[]; phone: boolean; onRemove: (r: ImportRecord) => void }) {
  const kind = (r: ImportRecord) => (r.source === 'pull' ? <Chip tone="indigo">Pull</Chip> : <Chip tone="sky">Upload</Chip>);
  const when = (r: ImportRecord) => whenFull(r.uploadedAt || r.createdAt);
  if (!rows.length) {
    return (
      <SectionCard testId="jaa-imports">
        <SectionHead title="Imports" sub="Every pull and upload. Remove one if it was wrong." />
        <p className="py-4 text-center text-[15px] text-[#64748b]">No pulls or uploads yet.</p>
      </SectionCard>
    );
  }
  if (phone) {
    return (
      <div data-testid="jaa-imports">
        <p className="mb-4 text-[15px] text-[#334155]">Every pull and upload. Remove one if it was wrong.</p>
        <div className="space-y-3">
          {rows.map((r) => (
            <SectionCard key={r.id} className="p-5" testId="jaa-import-row">
              {kind(r)}
              <div className="fa-head mt-3 text-[18px] font-bold text-[#0f172a]">{importDates(r, true)}</div>
              <div className="mt-2 text-[15px] text-[#475569]">{when(r)}{r.createdByName ? ` · ${r.createdByName}` : ''}</div>
              <div className="text-[15px] text-[#475569]">{importLines(r)}</div>
              <Button kind="danger" className="mt-4 w-full" onClick={() => onRemove(r)} data-testid="jaa-remove-import" change>Remove import</Button>
            </SectionCard>
          ))}
        </div>
      </div>
    );
  }
  return (
    <SectionCard testId="jaa-imports">
      <SectionHead title="Imports" sub="Every pull and upload. Remove one if it was wrong." count={rows.length} />
      <table className="w-full text-left text-[15px]">
        <thead>
          <tr className="border-b border-[#e2e8f0] text-[13px] font-semibold text-[#334155]">
            <th className="py-3 pr-3">Kind</th><th className="py-3 pr-3">When</th><th className="py-3 pr-3 max-lg:hidden">Who</th>
            <th className="py-3 pr-3">Dates</th><th className="py-3 pr-3">Lines</th><th className="py-3 text-right">Action</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b border-[#f1f5f9] last:border-0" data-testid="jaa-import-row">
              <td className="py-3 pr-3">{kind(r)}</td>
              <td className="py-3 pr-3 text-[#334155]">{when(r)}{r.createdByName ? <span className="block text-[14px] lg:hidden">{r.createdByName}</span> : null}</td>
              <td className="py-3 pr-3 text-[#334155] max-lg:hidden">{r.createdByName || '—'}</td>
              <td className="py-3 pr-3 text-[#334155]">{importDates(r)}</td>
              <td className="py-3 pr-3 text-[#334155]">{importLines(r)}</td>
              <td className="py-3 text-right">
                <Button kind="danger" size="sm" onClick={() => onRemove(r)} data-testid="jaa-remove-import" change>Remove import</Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </SectionCard>
  );
}

/* ── Pull log (A1, B10) ──────────────────────────────────────────────────── */

export function logNewFills(r: LogRow): number {
  return (r.summary?.result?.fleets || []).reduce((s, f) => s + f.fills, 0);
}

function ResultChip({ r }: { r: LogRow }) {
  if (r.status === 'done') return <Chip tone="teal">Done</Chip>;
  if (r.status === 'failed') return <Chip tone="rose">Failed</Chip>;
  if (r.status === 'stopped') return <Chip tone="rose">Stopped</Chip>;
  return <Chip tone="indigo">Running</Chip>;
}

export function PullLog({ rows, phone, page, hasMore, onPrev, onNext, loading }: {
  rows: LogRow[]; phone: boolean; page: number; hasMore: boolean; onPrev: () => void; onNext: () => void; loading: boolean;
}) {
  if (phone) {
    return (
      <div data-testid="jaa-log">
        <div className="space-y-3">
          {rows.map((r) => (
            <SectionCard key={r.runId} className="p-5" testId="jaa-log-row">
              <ResultChip r={r} />
              <div className="fa-head mt-3 text-[18px] font-bold text-[#0f172a]">{rangeLabel(r.fromDate, r.toDate, true)}</div>
              <div className="mt-2 text-[15px] text-[#475569]">{whenFull(r.startedAt)}{r.startedByName ? ` · ${r.startedByName}` : ''}</div>
              <div className="text-[15px] text-[#475569]">
                {r.status === 'done'
                  ? `${plural(logNewFills(r), 'new fill')} · ${plural((r.summary?.result?.fleets || []).length, 'fleet')}`
                  : `${logReason(r.status, r.stopReason) || 'Stopped'} · nothing saved`}
              </div>
            </SectionCard>
          ))}
          {!rows.length && !loading ? <p className="py-6 text-center text-[15px] text-[#64748b]">No pulls yet.</p> : null}
        </div>
        <Button className="mt-4 w-full" disabled={!hasMore || loading} onClick={onNext} data-testid="jaa-log-more">{loading ? 'Loading…' : 'Load more'}</Button>
        {!hasMore && rows.length ? <p className="mt-2 text-center text-[15px] text-[#334155]">That&apos;s every pull.</p> : null}
      </div>
    );
  }
  return (
    <SectionCard testId="jaa-log">
      <SectionHead title="Pull log" sub="Every pull, newest first." />
      {rows.length ? (
        <table className="w-full text-left text-[15px]">
          <thead>
            <tr className="border-b border-[#e2e8f0] text-[13px] font-semibold text-[#334155]">
              <th className="py-3 pr-3">When</th><th className="py-3 pr-3">Who</th><th className="py-3 pr-3">Dates</th>
              <th className="py-3 pr-3 text-right">New fills</th><th className="py-3 pr-3 text-right">Fleets</th><th className="py-3">Result</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.runId} className="border-b border-[#f1f5f9] last:border-0" data-testid="jaa-log-row">
                <td className="py-3 pr-3 text-[#334155]">{whenFull(r.startedAt)}</td>
                <td className="py-3 pr-3 text-[#334155]">{r.startedByName || '—'}</td>
                <td className="py-3 pr-3 text-[#334155]">{rangeLabel(r.fromDate, r.toDate)}</td>
                <td className="fa-nums py-3 pr-3 text-right font-semibold text-[#0f172a]">{r.status === 'done' ? logNewFills(r) : 0}</td>
                <td className="fa-nums py-3 pr-3 text-right text-[#334155]">{r.status === 'done' ? (r.summary?.result?.fleets || []).length : '—'}</td>
                <td className="py-3">
                  <span className="flex flex-wrap items-center gap-2"><ResultChip r={r} /><span className="text-[13px] text-[#475569]">{logReason(r.status, r.stopReason)}</span></span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="py-4 text-center text-[15px] text-[#64748b]">{loading ? 'Loading…' : 'No pulls yet.'}</p>
      )}
      <div className="mt-4 flex items-center justify-between border-t border-[#e2e8f0] pt-4">
        <Button size="sm" disabled={page === 0 || loading} onClick={onPrev}>Previous</Button>
        <span className="text-[14px] text-[#475569]">Page {page + 1}</span>
        <Button size="sm" disabled={!hasMore || loading} onClick={onNext} data-testid="jaa-log-more">Next</Button>
      </div>
    </SectionCard>
  );
}
