/** Pull from T-Tag pop-ups (Stitch "Roam Fleet T-Tag sync" screens 2, 3, 5, 6). */
import React from 'react';
import { AlertTriangle, Check, Clock, ExternalLink, Laptop, Puzzle, RefreshCw, Square, X } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '../../ui/dialog';
import { cn } from '../../ui/utils';
import type { TollTag } from '../../../types/vehicle';
import type { TtagSummary } from '../../../services/ttagPullApi';
import { btn, headingFont, splitCarName, tagLast4, TollPopup } from '../tollLook';
import { browserKind, extensionStoreUrl, type ProblemKind, type TtagPullController } from './useTtagPull';
import { dayLabel, isTtag, jmd, shortDayRange, statusSentence } from './ttagPullFormat';

const PROBLEMS: Record<ProblemKind, { title: string; body: string; action: 'pull' | 'update' | 'close' | 'reload' }> = {
  signed_out: { title: 'Signed out of T-Tag', body: 'T-Tag signed you out. Finished days are saved.', action: 'pull' },
  site_down: { title: "T-Tag isn't answering", body: "T-Tag isn't answering. Try again later.", action: 'close' },
  site_changed: { title: 'T-Tag website changed', body: "T-Tag has changed its website, so Roam can't read it right now. Use Import tags / statement CSV for now.", action: 'close' },
  too_old: { title: 'Update the Roam extension', body: 'Update the Roam extension to keep pulling.', action: 'update' },
  paused: { title: 'T-Tag pulls are paused', body: 'T-Tag pulls are paused right now.', action: 'close' },
  limit: { title: 'Pull limit reached', body: "You've used today's pulls.", action: 'close' },
  extension_busy: { title: 'A pull is already running', body: 'The Roam extension is still busy with a pull in this browser. Finish it or stop it in the T-Tag tab, then pull again.', action: 'close' },
  extension_reload: { title: 'Reload this page', body: 'The Roam extension was just updated. Reload this page, then pull again.', action: 'reload' },
  extension_failed: { title: "The pull couldn't run", body: "The Roam extension couldn't run this pull. Finished days are saved. Try again.", action: 'pull' },
};

function Shell({
  open,
  onClose,
  locked,
  label,
  width = 'sm:max-w-[560px]',
  children,
}: {
  open: boolean;
  onClose: () => void;
  locked?: boolean;
  label: string;
  width?: string;
  children: React.ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !locked) onClose(); }}>
      <DialogContent
        hideCloseButton
        aria-describedby={undefined}
        onEscapeKeyDown={(e) => { if (locked) e.preventDefault(); }}
        onPointerDownOutside={(e) => { if (locked) e.preventDefault(); }}
        className={cn('max-h-[92dvh] gap-0 overflow-y-auto rounded-[28px] border-0 bg-white p-7 shadow-[0_30px_60px_-20px_rgba(15,23,42,0.35)] dark:bg-slate-900', width)}
      >
        <DialogTitle className="sr-only">{label}</DialogTitle>
        {children}
      </DialogContent>
    </Dialog>
  );
}

function Circle({ tone, children }: { tone: 'indigo' | 'rose' | 'emerald'; children: React.ReactNode }) {
  const tint = { indigo: 'bg-[#e0e7ff] text-[#4f46e5]', rose: 'bg-[#ffe4e6] text-[#be123c]', emerald: 'bg-[#d1fae5] text-[#059669]' }[tone];
  return <span aria-hidden className={cn('inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-full', tint)}>{children}</span>;
}

function CloseX({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" aria-label="Close" onClick={onClick} className="-mr-2 -mt-1 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#475569] hover:bg-[#f5f6fe] dark:text-slate-300 dark:hover:bg-slate-800">
      <X className="h-5 w-5" aria-hidden />
    </button>
  );
}

/* ---------- Screen 2: Get the Roam extension ---------- */
function ExtensionPopup({ ctl, variant }: { ctl: TtagPullController; variant: 'normal' | 'unsupported' | 'not_found' }) {
  const close = () => ctl.setOverlay(null);
  const edge = browserKind() === 'edge';
  return (
    <Shell open onClose={close} label="Get the Roam extension">
      <Circle tone="indigo"><Puzzle className="h-6 w-6" /></Circle>
      <h2 className="mt-5 text-[24px] font-bold leading-8 text-[#0b1026] dark:text-slate-50" style={headingFont}>Get the Roam extension</h2>
      {variant === 'unsupported' ? (
        <p className="mt-2 text-[15px] leading-6 text-[#475569] dark:text-slate-300">Use Chrome or Edge on a computer for this.</p>
      ) : (
        <>
          <p className="mt-2 text-[15px] leading-6 text-[#475569] dark:text-slate-300">
            To read your T-Tag account, add the free Roam extension to Chrome or Edge. Your T-Tag password stays in your browser; Roam never sees it.
          </p>
          {variant === 'not_found' ? (
            <p role="status" className="mt-3 rounded-2xl bg-[#fef3c7] px-4 py-3 text-[14px] font-medium text-[#b45309]">
              Still not found. Refresh this page after adding it.
            </p>
          ) : null}
        </>
      )}
      <div className="mt-7 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <button type="button" className={btn.secondary} onClick={close}>Close</button>
        {variant !== 'unsupported' ? (
          <>
            <button type="button" className={btn.secondary} disabled={ctl.starting} onClick={() => void ctl.startPull()}>
              {ctl.starting ? 'Checking…' : "I've added it"}
            </button>
            <a className={btn.primary} href={extensionStoreUrl()} target="_blank" rel="noopener noreferrer">
              {edge ? 'Add to Edge' : 'Add to Chrome'}
            </a>
          </>
        ) : null}
      </div>
    </Shell>
  );
}

/* ---------- Screen 3: Pull in progress ---------- */
function ProgressPopup({ ctl, o }: { ctl: TtagPullController; o: Extract<NonNullable<TtagPullController['overlay']>, { kind: 'progress' }> }) {
  const rowCls = 'flex items-start gap-3';
  const num = (n: number, state: 'done' | 'now' | 'later') =>
    state === 'done' ? (
      <span aria-hidden className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#d1fae5] text-[#059669]"><Check className="h-3.5 w-3.5" /></span>
    ) : (
      <span aria-hidden className={cn('mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] font-bold', state === 'now' ? 'bg-[#4f46e5] text-white' : 'bg-[#eef0f6] text-[#64748b]')}>{n}</span>
    );
  const st = (n: 1 | 2 | 3) => (o.step > n ? 'done' : o.step === n ? 'now' : 'later') as 'done' | 'now' | 'later';
  return (
    <Shell open locked onClose={() => {}} label="Pulling from T-Tag" width="sm:max-w-[540px]">
      <div className="flex items-center gap-4">
        <span aria-hidden className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#e0e7ff] text-[#4f46e5]"><RefreshCw className="h-5 w-5 animate-spin [animation-duration:2.5s]" /></span>
        <div>
          <h2 className="text-[20px] font-bold leading-7 text-[#0b1026] dark:text-slate-50" style={headingFont}>Pulling from T-Tag</h2>
          {o.range ? <p className="text-[13px] text-[#64748b]">{o.range}</p> : null}
        </div>
      </div>
      <div className="mt-6 space-y-5 rounded-[20px] bg-[#f5f6fe] p-5 dark:bg-slate-800/60" role="status" aria-live="polite">
        <div className={rowCls}>
          {num(1, st(1))}
          <div className="min-w-0">
            <p className={cn('text-[15px]', st(1) === 'now' ? 'font-semibold text-[#0b1026] dark:text-slate-50' : 'text-[#475569] dark:text-slate-300')}>Sign in to T-Tag in the tab we opened.</p>
            {o.step <= 2 ? (
              <button type="button" className={cn(btn.secondary, 'mt-3 h-11 md:h-11')} onClick={ctl.reopenTtag}>
                <ExternalLink className="h-4 w-4" aria-hidden />Open T-Tag again
              </button>
            ) : null}
          </div>
        </div>
        <div className={rowCls}>
          {num(2, st(2))}
          <div className="min-w-0 flex-1">
            <p className={cn('text-[15px]', st(2) === 'now' ? 'font-semibold text-[#0b1026] dark:text-slate-50' : 'text-[#475569] dark:text-slate-300')}>Reading your tags</p>
            {o.step === 2 && o.label ? <p className="mt-0.5 text-[13px] text-[#4f46e5]">{o.label}</p> : null}
            {o.step === 2 ? (
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-[#e9ecf5]" aria-hidden>
                <div className="h-full rounded-full bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] transition-[width] duration-500" style={{ width: `${Math.max(6, o.pct)}%` }} />
              </div>
            ) : null}
          </div>
        </div>
        <div className={rowCls}>
          {num(3, st(3))}
          <p className={cn('text-[15px]', st(3) === 'now' ? 'font-semibold text-[#0b1026] dark:text-slate-50' : 'text-[#475569] dark:text-slate-300')}>Saving to Roam.</p>
        </div>
      </div>
      <div className="mt-6 flex justify-end">
        <button type="button" className={btn.secondary} onClick={() => void ctl.cancelPull()}>
          <Square className="h-3.5 w-3.5" aria-hidden />Cancel
        </button>
      </div>
    </Shell>
  );
}

/* ---------- Screen 5: Pull summary ---------- */
function SummaryPopup({
  ctl,
  summary,
  range,
  tags,
  onAddTag,
  onOpenWeek,
}: {
  ctl: TtagPullController;
  summary: TtagSummary;
  range: string;
  tags: TollTag[];
  onAddTag?: (tagNumber: string) => void;
  onOpenWeek?: (weekKey: string | null) => void;
}) {
  const close = () => ctl.setOverlay(null);
  const stopped = summary.status !== 'done';
  const byId = new Map(tags.map((t) => [t.id, t]));
  const nothingNew = !stopped && summary.tollsNew === 0 && summary.topupsNew === 0 && !(summary.rebatesNew ?? 0) && !summary.accountOnly?.length && !summary.inRoamMissing?.length;
  const missing = (summary.inRoamMissing ?? []).map((m) => (typeof m === 'string' ? m : m.tagNumber));
  const firstWithBalance = summary.tags.find((t) => t.providerBalance != null);
  const stopWhy: Record<string, string> = {
    sign_in_timeout: "T-Tag sign-in wasn't finished.",
    cancelled: 'You cancelled it.',
    page_cap: 'It reached the most pages one pull can read.',
    idle_timeout: 'The T-Tag tab stopped answering.',
    ticket_expired: 'It ran out of time.',
  };
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const lastWeek = ctl.status?.lastWeekStart ?? null;

  return (
    <Shell open onClose={close} label="Pull summary" width="sm:max-w-[640px]">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-4">
          <span aria-hidden className={cn('inline-flex h-12 w-12 items-center justify-center rounded-full', stopped ? 'bg-[#fef3c7] text-[#b45309]' : 'bg-[#d1fae5] text-[#059669]')}>
            {stopped ? <Clock className="h-5 w-5" /> : <Check className="h-5 w-5" />}
          </span>
          <div>
            <h2 className="text-[24px] font-bold leading-8 text-[#0b1026] dark:text-slate-50" style={headingFont}>Pull summary</h2>
            {range ? <p className="text-[14px] text-[#475569] dark:text-slate-300">{range}</p> : null}
          </div>
        </div>
        <CloseX onClick={close} />
      </div>

      {nothingNew ? (
        <p className="mt-6 text-[15px] text-[#475569] dark:text-slate-300">
          No new tolls{ctl.status?.fleetPulledUpTo ? ` since ${dayLabel(ctl.status.fleetPulledUpTo)}` : ''}.
          {firstWithBalance?.providerBalance != null ? ` Balance ${jmd(firstWithBalance.providerBalance)}.` : ''}
        </p>
      ) : (
        <div className="mt-6 space-y-4">
          {stopped ? (
            <div className="rounded-[20px] bg-[#fef9e7] p-5 dark:bg-amber-950/30">
              <p className="text-[16px] font-bold text-[#0b1026] dark:text-slate-50">Pull stopped: {stopWhy[summary.stopReason ?? ''] ?? "it didn't finish."}</p>
              {summary.unfinishedDays?.length ? (
                <p className="mt-1 text-[15px] text-[#475569] dark:text-slate-300">{shortDayRange(summary.unfinishedDays)} weren&apos;t finished. Pull again to finish.</p>
              ) : null}
            </div>
          ) : null}

          {summary.tags.filter((t) => t.onAccount !== false).map((t) => {
            const tag = byId.get(t.tagId);
            const { plate, car } = splitCarName(tag?.assignedVehicleName);
            return (
              <div key={t.tagId} className="rounded-[20px] bg-[#eef2ff] px-5 py-4 dark:bg-indigo-950/30">
                <p className="text-[16px] text-[#0b1026] dark:text-slate-50">
                  {plate ? <strong className="font-bold">{plate}</strong> : null}
                  {plate && car ? <span className="text-[#475569] dark:text-slate-300"> · {car}</span> : !plate && car ? <span>{car}</span> : null}
                  {(plate || car) ? <span className="text-[#475569] dark:text-slate-300"> · </span> : null}
                  <span className="tabular-nums">••••{t.tagLast4 || tagLast4(t.tagNumber)}</span>
                </p>
                <p className="mt-1 text-[15px] text-[#475569] dark:text-slate-300">
                  {plural(t.tollsNew, 'new toll', 'new tolls')} · {plural(t.topupsNew, 'top-up', 'top-ups')}
                  {(t.rebatesNew ?? 0) > 0 ? ` · ${plural(t.rebatesNew ?? 0, 'rebate', 'rebates')} (${jmd((t.rebatesMinor ?? 0) / 100)})` : ''}
                  {' · '}{t.duplicates} already in Roam
                  {t.providerBalance != null ? ` · balance ${jmd(t.providerBalance)}` : ''}
                </p>
              </div>
            );
          })}

          {!stopped && summary.unfinishedDays?.length ? (
            <div className="flex gap-4 rounded-[20px] bg-[#fef9e7] p-5 dark:bg-amber-950/30">
              <Clock className="mt-0.5 h-5 w-5 shrink-0 text-[#b45309]" aria-hidden />
              <div>
                <p className="text-[16px] font-bold text-[#0b1026] dark:text-slate-50">Not finished</p>
                <p className="mt-0.5 text-[15px] text-[#475569] dark:text-slate-300">{shortDayRange(summary.unfinishedDays)} weren&apos;t finished. Pull again to finish.</p>
              </div>
            </div>
          ) : null}

          {summary.accountOnly?.length ? (
            <section>
              <h3 className="text-[17px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>On your T-Tag account but not in Roam</h3>
              <p className="text-[13px] text-[#64748b]">Tolls aren&apos;t read for these tags.</p>
              <ul className="mt-3 divide-y divide-[#e9ecf5] rounded-[20px] border border-[#e9ecf5] dark:divide-slate-800 dark:border-slate-800">
                {summary.accountOnly.map((a) => (
                  <li key={a.tagNumber} className="flex items-center justify-between gap-3 px-5 py-3">
                    <span className="text-[15px] text-[#0b1026] dark:text-slate-100">••••{tagLast4(a.tagNumber)}{a.name ? ` · ${a.name}` : ''}</span>
                    {onAddTag ? (
                      <button type="button" className={cn(btn.secondary, 'h-11 md:h-11')} aria-label={`Add tag ending ${tagLast4(a.tagNumber)}`} onClick={() => { close(); onAddTag(a.tagNumber); }}>Add</button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {missing.length ? (
            <section>
              <h3 className="text-[17px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>In Roam but not on this T-Tag account</h3>
              <p className="mt-2 text-[15px] tabular-nums text-[#0b1026] dark:text-slate-100">{missing.map((n) => `••••${tagLast4(n)}`).join(' · ')}</p>
              <p className="text-[13px] text-[#64748b]">Signed in to a different T-Tag account? Pull again with that account.</p>
            </section>
          ) : null}

          {summary.lateTolls > 0 ? (
            <div className="flex flex-wrap items-center gap-4 rounded-[20px] bg-[#fef9e7] p-5 dark:bg-amber-950/30">
              <Clock className="h-5 w-5 shrink-0 text-[#b45309]" aria-hidden />
              <p className="min-w-0 flex-1 text-[15px] text-[#0b1026] dark:text-slate-100">
                {plural(summary.lateTolls, 'toll belongs', 'tolls belong')} to {summary.lateWeeks?.length === 1 ? 'a week' : 'weeks'} already closed. They&apos;re waiting in week recon.
              </p>
              {onOpenWeek ? (
                <button type="button" className={btn.secondary} onClick={() => { close(); onOpenWeek(summary.lateWeeks?.[0] ?? null); }}>Open closed week</button>
              ) : null}
            </div>
          ) : null}
        </div>
      )}

      <div className="mt-7 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        {nothingNew ? (
          <button type="button" className={btn.primary} onClick={close}>Done</button>
        ) : (
          <>
            <button type="button" className={btn.secondary} onClick={close}>Done</button>
            {stopped ? (
              <button type="button" className={btn.primary} onClick={() => void ctl.startPull()}>Pull again</button>
            ) : onOpenWeek ? (
              <button type="button" className={btn.primary} onClick={() => { close(); onOpenWeek(lastWeek); }}>Go to week recon</button>
            ) : null}
          </>
        )}
      </div>
    </Shell>
  );
}

/* ---------- Screen 6: Pull problem ---------- */
function ProblemPopup({ ctl, problem, body }: { ctl: TtagPullController; problem: ProblemKind; body?: string }) {
  const p = PROBLEMS[problem];
  const close = () => ctl.setOverlay(null);
  return (
    <Shell open onClose={close} label={p.title}>
      <div className="flex items-start justify-between">
        <Circle tone="rose"><AlertTriangle className="h-6 w-6" /></Circle>
        {p.action !== 'close' ? <CloseX onClick={close} /> : null}
      </div>
      <h2 className="mt-5 text-[24px] font-bold leading-8 text-[#0b1026] dark:text-slate-50" style={headingFont}>{p.title}</h2>
      <p className="mt-2 text-[15px] leading-6 text-[#475569] dark:text-slate-300">{body ?? p.body}</p>
      <div className="mt-7 flex justify-end">
        {p.action === 'close' ? <button type="button" className={btn.secondary} onClick={close}>Close</button> : null}
        {p.action === 'pull' ? <button type="button" className={btn.primary} onClick={() => void ctl.startPull()}>Pull again</button> : null}
        {p.action === 'reload' ? <button type="button" className={btn.primary} onClick={() => window.location.reload()}>Reload page</button> : null}
        {p.action === 'update' ? (
          <a className={btn.primary} href={extensionStoreUrl()} target="_blank" rel="noopener noreferrer" onClick={close}>Update</a>
        ) : null}
      </div>
    </Shell>
  );
}

/** All desktop pull pop-ups. Mount once on any page that has a Pull from T-Tag button. */
export function TtagPullOverlays({
  ctl,
  tags = [],
  onAddTag,
  onOpenWeek,
}: {
  ctl: TtagPullController;
  tags?: TollTag[];
  onAddTag?: (tagNumber: string) => void;
  onOpenWeek?: (weekKey: string | null) => void;
}) {
  const o = ctl.overlay;
  if (!o) return null;
  if (o.kind === 'extension') return <ExtensionPopup ctl={ctl} variant={o.variant} />;
  if (o.kind === 'progress') return <ProgressPopup ctl={ctl} o={o} />;
  if (o.kind === 'summary') return <SummaryPopup ctl={ctl} summary={o.summary} range={o.range} tags={tags} onAddTag={onAddTag} onOpenWeek={onOpenWeek} />;
  return <ProblemPopup ctl={ctl} problem={o.problem} body={o.body} />;
}

/* ---------- Phone: needs a computer (phone Screen 2) ---------- */
export function TtagNeedsComputerSheet({
  open,
  onOpenChange,
  ctl,
  tags,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ctl: TtagPullController;
  tags: TollTag[];
}) {
  const sentence = statusSentence(ctl.status);
  const pulled = new Map((ctl.status?.tags ?? []).map((t) => [t.id, t]));
  const ttags = tags.filter((t) => isTtag(t) && t.status !== 'Retired');
  return (
    <TollPopup
      open={open}
      onOpenChange={onOpenChange}
      title="Pull from T-Tag"
      footer={<button type="button" className={cn(btn.primary, 'w-full')} onClick={() => onOpenChange(false)}>OK</button>}
    >
      <div className="flex items-center gap-4 rounded-[20px] bg-[#eef2ff] p-4 dark:bg-indigo-950/30">
        <span aria-hidden className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white text-[#4f46e5]"><Laptop className="h-5 w-5" /></span>
        <p className="text-[15px] text-[#0b1026] dark:text-slate-100">Pulling from T-Tag needs Chrome or Edge on a computer.</p>
      </div>
      {sentence ? (
        <p className="mt-4 text-[15px] text-[#475569] dark:text-slate-300">
          {sentence.lead} {sentence.ready ? <strong className="font-semibold text-[#4f46e5]">Last week is ready to pull.</strong> : null}
        </p>
      ) : null}
      {ttags.length ? (
        <ul className="mt-4 divide-y divide-[#e9ecf5] overflow-hidden rounded-[20px] bg-[#f5f6fe] dark:divide-slate-800 dark:bg-slate-800/60">
          {ttags.map((t) => {
            const p = pulled.get(t.id);
            const { plate } = splitCarName(t.assignedVehicleName);
            const bal = p?.providerBalance ?? t.providerBalance ?? null;
            return (
              <li key={t.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <span className="flex min-w-0 items-center gap-3">
                  {plate ? <span className="rounded-lg border border-[#d7dbe8] bg-white px-2 py-0.5 text-[14px] font-semibold text-[#0b1026]">{plate}</span> : null}
                  <span className="tabular-nums text-[15px] text-[#0b1026] dark:text-slate-100">••••{tagLast4(t.tagNumber)}</span>
                </span>
                <span className="text-right">
                  <span className="block text-[17px] font-bold tabular-nums text-[#0b1026] dark:text-slate-50">{bal != null ? jmd(bal) : '—'}</span>
                  <span className="block text-[12px] text-[#475569] dark:text-slate-300">{p?.pulledUpTo ? `Pulled up to ${dayLabel(p.pulledUpTo)}` : 'Not pulled yet'}</span>
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
    </TollPopup>
  );
}
