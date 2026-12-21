import React from 'react';
import { ArrowRight, Milestone, RefreshCw, RotateCcw, Wallet, X } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '../../ui/sheet';
import { cn } from '../../ui/utils';
import { btn, Chip, headingFont, Grabber, MaskedTag } from '../tollLook';
import {
  isFullRebate, jamaicaDay, jmdMinor, longDayLabel, timeLabel, whoPaysChip, dayLabel,
  type TagTx,
} from './tagActivityModel';

/** The 40px circle for a transaction kind: toll slate, top-up emerald, rebate violet. */
export function KindCircle({ kind, size = 40 }: { kind: TagTx['kind']; size?: 40 | 48 }) {
  const look = kind === 'toll'
    ? 'bg-[#f1f5f9] text-[#475569] dark:bg-slate-800 dark:text-slate-300'
    : kind === 'topup'
      ? 'bg-[#d1fae5] text-[#047857] dark:bg-emerald-950/60 dark:text-emerald-300'
      : 'bg-[#ede9fe] text-[#6d28d9] dark:bg-violet-950/60 dark:text-violet-300';
  const Icon = kind === 'toll' ? Milestone : kind === 'topup' ? Wallet : RotateCcw;
  return (
    <span aria-hidden className={cn('inline-flex shrink-0 items-center justify-center rounded-full', look)} style={{ width: size, height: size }}>
      <Icon className={size === 48 ? 'h-5 w-5' : 'h-[18px] w-[18px]'} />
    </span>
  );
}

export function txTitle(tx: TagTx): string {
  if (tx.kind === 'toll') return tx.toll.plazaName || 'Toll';
  if (tx.kind === 'rebate') return tx.rebate.plazaName || 'Rebate';
  return 'Top-up';
}

export function txSubline(tx: TagTx, opts: { driver: boolean }): string {
  if (tx.kind === 'toll') {
    return [timeLabel(tx.at), tx.toll.lane ? `Lane ${tx.toll.lane}` : null, opts.driver ? tx.toll.driverName : null]
      .filter(Boolean).join(' · ');
  }
  if (tx.kind === 'rebate') return [timeLabel(tx.at), 'Rebate', isFullRebate(tx) ? 'full toll back' : null].filter(Boolean).join(' · ');
  return tx.topup.reference ? `T-Tag ref ${tx.topup.reference}` : 'T-Tag top-up';
}

export function TxAmount({ tx, className }: { tx: TagTx; className?: string }) {
  const money = tx.kind === 'toll' ? jmdMinor(tx.amountMinor, '-') : jmdMinor(tx.amountMinor, '+');
  return (
    <span
      className={cn('whitespace-nowrap font-bold tabular-nums', tx.kind === 'toll' ? 'text-[#0b1026] dark:text-slate-50' : 'text-[#047857] dark:text-emerald-300', className)}
      style={headingFont}
    >
      {money}
    </span>
  );
}

export function TxChip({ tx }: { tx: TagTx }) {
  if (tx.kind === 'toll') {
    const c = whoPaysChip(tx.toll);
    return <Chip tone={c.tone}>{c.label}</Chip>;
  }
  if (tx.kind === 'topup') return <Chip tone="emerald">Done</Chip>;
  return null;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <span className="text-[15px] text-[#475569] dark:text-slate-300">{label}</span>
      <span className="min-w-0 text-right text-[15px] text-[#0b1026] dark:text-slate-50">{children}</span>
    </div>
  );
}

function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');
}

export function DriverMark({ name }: { name: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span aria-hidden className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-[#4f46e5] to-[#0ea5e9] text-[11px] font-bold text-white">
        {initials(name)}
      </span>
      {name}
    </span>
  );
}

function PulledFrom({ source }: { source?: string | null }) {
  if (source === 'ttag_portal') {
    return <span className="inline-flex items-center gap-1.5"><RefreshCw className="h-4 w-4" aria-hidden />Pulled from T-Tag</span>;
  }
  return <span>{source === 'tag_statement' ? 'T-Tag statement file' : 'Imported'}</span>;
}

/** Everything about one transaction: side panel on a computer, bottom sheet on a phone. */
export function TxDetail({
  tx, open, onOpenChange, phone, tagNumber, provider, carLabel, onOpenWeek,
}: {
  tx: TagTx | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  phone: boolean;
  tagNumber: string;
  provider: string;
  carLabel: string | null;
  onOpenWeek?: (weekKey: string | null, step: 'tolls' | 'tag_account') => void;
}) {
  const title = tx ? (tx.kind === 'toll' ? 'Toll' : tx.kind === 'topup' ? 'Top-up' : 'Rebate') : '';
  const weekKey = tx ? (tx.kind === 'toll' ? tx.toll.weekKey : tx.kind === 'rebate' ? tx.rebate.weekKey : tx.topup.weekKey) ?? null : null;
  const when = tx ? (tx.kind === 'topup' ? longDayLabel(tx.day) : `${longDayLabel(tx.day)} · ${timeLabel(tx.at)}`) : '';

  const body = tx ? (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <KindCircle kind={tx.kind} size={48} />
          {phone ? (
            <SheetTitle className="!text-[22px] !font-bold !text-[#0b1026] dark:!text-slate-50" style={headingFont}>{title}</SheetTitle>
          ) : (
            <SheetTitle className="text-[22px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>{title}</SheetTitle>
          )}
        </div>
        {!phone ? (
          <button
            type="button"
            aria-label="Close"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#f5f6fe] text-[#0b1026] hover:bg-[#eef0fb] dark:bg-slate-800 dark:text-slate-100"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        ) : null}
      </div>
      <SheetDescription className="sr-only">{`${title} on ${when}`}</SheetDescription>

      <p className="mt-6"><TxAmount tx={tx} className={phone ? 'text-[36px]' : 'text-[40px]'} /></p>
      <p className="mt-1 text-[15px] text-[#475569] dark:text-slate-300">{when}</p>

      <div className="mt-6 rounded-2xl bg-[#f5f6fe] px-5 py-2 dark:bg-slate-800/60">
        {tx.kind === 'toll' ? (
          <>
            <Row label="Plaza">{tx.toll.plazaName || '—'}</Row>
            {tx.toll.lane ? <Row label="Lane">{tx.toll.lane}</Row> : null}
            <Row label="Tag">{provider} <MaskedTag tagNumber={tagNumber} /></Row>
            <Row label="Car">{tx.toll.plate && carLabel?.startsWith(tx.toll.plate) ? carLabel : tx.toll.plate || carLabel || '—'}</Row>
            <Row label="Driver">{tx.toll.driverName ? <DriverMark name={tx.toll.driverName} /> : 'Not known'}</Row>
            <Row label="Who pays"><TxChip tx={tx} /></Row>
            <Row label="Came from"><PulledFrom source={tx.toll.source} /></Row>
          </>
        ) : tx.kind === 'topup' ? (
          <>
            <Row label="Status"><Chip tone="emerald">Done</Chip></Row>
            {tx.topup.reference ? <Row label="T-Tag reference">{tx.topup.reference}</Row> : null}
            <Row label="Tag">{provider} <MaskedTag tagNumber={tagNumber} /></Row>
          </>
        ) : (
          <>
            <Row label="Plaza">{tx.rebate.plazaName || '—'}</Row>
            <Row label="Tag">{provider} <MaskedTag tagNumber={tagNumber} /></Row>
            <Row label="Goes to">The fleet</Row>
            <Row label="Came from"><PulledFrom source={tx.rebate.source} /></Row>
          </>
        )}
      </div>

      {tx.kind === 'toll' && tx.rebate ? (
        <div className="mt-4 rounded-2xl bg-[#f5f6fe] p-5 dark:bg-slate-800/60">
          <p className="text-[15px] font-bold text-[#0b1026] dark:text-slate-50">Rebate for this toll</p>
          <div className="mt-3 flex items-center gap-3">
            <KindCircle kind="rebate" />
            <div>
              <p className="text-[15px] font-bold text-[#047857] dark:text-emerald-300" style={headingFont}>{jmdMinor(tx.rebate.amountMinor, '+')}</p>
              <p className="text-[13px] text-[#64748b] dark:text-slate-400">
                {dayLabel(jamaicaDay(tx.rebate.rebatedAt))} · {timeLabel(tx.rebate.rebatedAt)}{tx.rebate.plazaName ? ` · ${tx.rebate.plazaName}` : ''}
              </p>
            </div>
          </div>
        </div>
      ) : null}

      {tx.kind === 'rebate' && tx.toll ? (
        <div className="mt-4 rounded-2xl bg-[#f5f6fe] p-5 dark:bg-slate-800/60">
          <p className="text-[15px] font-bold text-[#0b1026] dark:text-slate-50">Toll it came from</p>
          <div className="mt-3 flex items-center gap-3">
            <KindCircle kind="toll" />
            <div>
              <p className="text-[15px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>{jmdMinor(tx.toll.amountMinor, '-')}</p>
              <p className="text-[13px] text-[#64748b] dark:text-slate-400">{timeLabel(tx.toll.occurredAt)} · {tx.toll.plazaName}</p>
            </div>
          </div>
        </div>
      ) : null}
    </>
  ) : null;

  const weekButton = onOpenWeek ? (
    <button type="button" className={cn(btn.secondary, phone && 'w-full')} onClick={() => { onOpenChange(false); onOpenWeek(weekKey, tx?.kind === 'toll' ? 'tolls' : 'tag_account'); }}>
      Open in week reconciliation
      <ArrowRight className="h-4 w-4" aria-hidden />
    </button>
  ) : null;

  if (phone) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="bottom"
          hideCloseButton
          className="max-h-[92dvh] gap-0 overflow-y-auto rounded-t-[28px] border-0 bg-white !px-6 !pb-[max(24px,env(safe-area-inset-bottom,0px))] !pt-3 dark:bg-slate-900"
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          <Grabber />
          {body}
          <div className="mt-6 flex flex-col gap-3">
            {weekButton}
            <button type="button" className={cn(btn.secondary, 'w-full')} onClick={() => onOpenChange(false)}>Close</button>
          </div>
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        hideCloseButton
        className="flex w-full flex-col gap-0 overflow-y-auto rounded-l-[28px] border-0 bg-white p-8 sm:max-w-[480px] dark:bg-slate-900"
      >
        <div className="flex-1">{body}</div>
        {weekButton ? (
          <div className="mt-8 flex items-center justify-between gap-4 border-t border-[#e9ecf5] pt-6 dark:border-slate-800">
            <span className="text-[15px] text-[#475569] dark:text-slate-300">Week</span>
            {weekButton}
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
