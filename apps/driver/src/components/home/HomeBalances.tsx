import { useFleetPlan } from '../../hooks/useFleetPlan';
import React, { useEffect, useState } from 'react';
import { AlertTriangle, Fuel, Signpost, type LucideIcon } from 'lucide-react';
import { useDriver } from '../../contexts/DriverContext';
import { useCurrentDriver } from '../../hooks/useCurrentDriver';
import { DAYS, useSavedBlock, useSavedBlockOrg } from '../../hooks/useSavedBlock';
import { api } from '../../services/api';
import type { DriverBalances, DriverGasCard, DriverTollTag } from '../../types/driverBalances';
import { ArcGauge } from '../cockpit/ArcGauge';
import { CockpitSheet } from '../cockpit/CockpitSheet';
import { InfoTip } from '../cockpit/InfoTip';
import { jmd } from '../cockpit/money';
import { LIMIT_NAME, cardReadout, longWhen, shortWhen } from './balanceWords';

const READ_AGAIN_MS = 10 * 60 * 1000;
type Tone = 'ok' | 'low' | 'empty';
const toneOf = (state: string): Tone => (state === 'low' ? 'low' : state === 'empty' || state === 'off' ? 'empty' : 'ok');
const TONE_TEXT: Record<Tone, string> = { ok: 'ck-text', low: 'ck-gold', empty: 'text-[var(--ck-danger)]' };
const WARNING: Record<string, string> = { low: 'Low', empty: 'Empty', off: 'Off' };

/**
 * Home, fleet drivers: what's left on the gas card and on the car's toll tag (Stitch home_with_balance_tiles).
 * The server picks the card and the tag. Works with no signal from the copy on the phone, with its own time on it.
 * A tile with no card or no tag is not drawn; with neither, nothing is.
 */
export function HomeBalances() {
  const { isFleetDriver } = useDriver();
  const { driverRecord } = useCurrentDriver();
  const { data, updatedAt, refresh } = useSavedBlock<DriverBalances>({
    screen: 'home-balances',
    org: useSavedBlockOrg(),
    maxAgeMs: 7 * DAYS,
    enabled: isFleetDriver,
    readAgainOn: String(driverRecord?.vehicle ?? ''),
    fetcher: () => api.getDriverBalances(),
  });
  const [open, setOpen] = useState<'gas' | 'toll' | null>(null);
  const plan = useFleetPlan();

  // Home stays open for hours: read again when the driver comes back to the app.
  useEffect(() => {
    const on = () => {
      if (document.visibilityState === 'visible' && Date.now() - (updatedAt ?? 0) > READ_AGAIN_MS) void refresh();
    };
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, [refresh, updatedAt]);

  const gas = (plan.has('fuel') && data?.gasCard) || null;
  const toll = (plan.has('tolls') && data?.tollTag) || null;
  if (!gas && !toll) return null;

  return (
    <>
      <div className={`grid gap-3 ${gas && toll ? 'grid-cols-2' : 'grid-cols-1'}`} data-testid="home-balances">
        {gas ? (
          <Tile
            icon={Fuel}
            label="Gas card"
            readout={cardReadout(gas)}
            state={gas.state}
            when={shortWhen(gas.updatedAt)}
            share={gas.left != null && gas.limit ? gas.left / gas.limit : null}
            onOpen={() => setOpen('gas')}
          />
        ) : null}
        {toll ? (
          <Tile icon={Signpost} label="Toll tag" readout={jmd(toll.balance)} state={toll.state} when={shortWhen(toll.updatedAt)} share={null} onOpen={() => setOpen('toll')} />
        ) : null}
      </div>
      <CockpitSheet open={open === 'gas' && gas != null} onOpenChange={() => setOpen(null)} title="Gas card">
        {gas ? <GasCardDetails card={gas} /> : null}
      </CockpitSheet>
      <CockpitSheet open={open === 'toll' && toll != null} onOpenChange={() => setOpen(null)} title="Toll tag">
        {toll ? <TollTagDetails tag={toll} /> : null}
      </CockpitSheet>
    </>
  );
}

function Tile({ icon: Icon, label, readout, state, when, share, onOpen }: {
  icon: LucideIcon;
  label: string;
  readout: string;
  state: string;
  when: string;
  /** Part of the limit that is left (0–1); null = no bar. */
  share: number | null;
  onOpen: () => void;
}) {
  const tone = toneOf(state);
  const warning = WARNING[state];
  const iconTone = tone === 'ok' ? 'ck-accent' : TONE_TEXT[tone];
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={[label, readout, warning && warning !== readout ? warning : '', when].filter(Boolean).join(', ')}
      className="ck-glass relative flex min-h-16 min-w-0 items-center gap-2 overflow-hidden px-2.5 py-2.5 text-left transition-transform active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-[var(--ck-mint)]"
    >
      {/* On a narrow phone the icon sits beside the name instead, so the amount is never cut. */}
      <span className={`relative hidden h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--ck-raised)] min-[380px]:flex ${iconTone}`}>
        <Icon className="h-5 w-5" aria-hidden />
        {warning ? <AlertTriangle className="absolute -right-1 -top-1 h-4 w-4 fill-[var(--ck-canvas)]" aria-hidden /> : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center justify-between gap-1 whitespace-nowrap text-xs ck-muted">
          <span className="flex items-center gap-1">
            <Icon className={`h-3.5 w-3.5 min-[380px]:hidden ${iconTone}`} aria-hidden />
            {label}
          </span>
          <span className="text-[11px]">{when}</span>
        </span>
        <span className={`ck-num mt-0.5 flex items-center gap-1 whitespace-nowrap text-[17px] font-semibold leading-tight ${TONE_TEXT[tone]}`}>
          {readout}
          {warning ? <AlertTriangle className="h-3.5 w-3.5 shrink-0 min-[380px]:hidden" aria-hidden /> : null}
        </span>
      </span>
      {share != null ? (
        <span className="absolute inset-x-2.5 bottom-1 h-[3px] overflow-hidden rounded-full bg-[var(--ck-track)]" aria-hidden>
          <span
            className="block h-full rounded-full"
            style={{ width: `${Math.min(1, Math.max(0, share)) * 100}%`, background: tone === 'ok' ? 'var(--ck-mint)' : 'var(--ck-gold)' }}
          />
        </span>
      ) : null}
    </button>
  );
}

function Rows({ rows }: { rows: ([string, React.ReactNode] | null)[] }) {
  return (
    <dl className="ck-glass mt-5 divide-y divide-[var(--ck-glass-border)] px-4">
      {rows.filter((r) => r != null).map(([name, value]) => (
        <div key={name} className="flex min-h-[52px] items-center justify-between gap-3">
          <dt className="text-[15px] ck-muted">{name}</dt>
          <dd className="ck-num flex items-center text-right text-[15px] font-medium ck-text">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Updated({ at, tip }: { at: string | null; tip: string }) {
  return (
    <>
      {longWhen(at)}
      <InfoTip label="About this time" text={tip} className="-mr-3.5" />
    </>
  );
}

function WarningChip({ state }: { state: string }) {
  if (!WARNING[state]) return null;
  return (
    <span className={`mt-3 inline-flex items-center gap-1.5 rounded-full border border-current px-3 py-1 text-[13px] font-medium ${TONE_TEXT[toneOf(state)]}`}>
      <AlertTriangle className="h-4 w-4" aria-hidden />
      {WARNING[state]}
    </span>
  );
}

function GasCardDetails({ card }: { card: DriverGasCard }) {
  const readout = cardReadout(card);
  const known = card.left != null;
  return (
    <div className="flex flex-col items-center pb-2">
      <ArcGauge
        className="w-full max-w-[260px]"
        value={card.left != null && card.limit ? card.left / card.limit : null}
        label={known ? 'Left on this card' : 'Gas card'}
        readout={readout}
        low={card.state === 'low'}
        ariaLabel={known ? `${readout} left on this card` : `Gas card: ${readout === '—' ? 'not known yet' : readout}`}
      />
      <WarningChip state={card.state} />
      <div className="w-full">
        <Rows
          rows={[
            card.limit != null ? [card.every ? LIMIT_NAME[card.every] : 'Limit', jmd(card.limit)] : null,
            card.used != null ? ['Used', jmd(card.used)] : null,
            ['Updated', <Updated key="u" at={card.updatedAt} tip="This updates a few times a day. Your latest fill may not be in it yet." />],
          ]}
        />
      </div>
    </div>
  );
}

function TollTagDetails({ tag }: { tag: DriverTollTag }) {
  const tone = toneOf(tag.state);
  return (
    <div className="flex flex-col items-center pb-2">
      <span className={`mt-2 flex h-20 w-20 items-center justify-center rounded-full border border-current bg-[var(--ck-raised)] ${tone === 'ok' ? 'ck-accent' : TONE_TEXT[tone]}`}>
        <Signpost className="h-9 w-9" aria-hidden />
      </span>
      <p className="ck-num mt-4 text-[32px] font-bold leading-tight ck-text">{jmd(tag.balance)}</p>
      <WarningChip state={tag.state} />
      <div className="w-full">
        <Rows
          rows={[
            tag.ending ? ['Tag', `ending ${tag.ending}`] : null,
            ['Updated', <Updated key="u" at={tag.updatedAt} tip="This changes when your fleet updates its toll tags. Your latest tolls may not be in it yet." />],
          ]}
        />
      </div>
    </div>
  );
}
