import { PhoneHelp } from '../../phone/PhoneFrame';
import { PhoneStats, type PhoneStat } from '../../phone/PhoneStats';
import { jd } from './settlementsLook';

export const SETTLEMENT_KPI_HELP = {
  driverOwes:
    'How much drivers still need to pay the fleet for the weeks in view. This is the leftover balance after each driver’s share of earnings has already been counted (for example cash trips, fees, or adjustments that leave them owing you). Tap Collect on a row when you take that money in.',
  cashHeld:
    'Passenger cash drivers are still physically holding from the road — before anyone splits shares. Think of it as float sitting with the driver that has not been brought to the office yet. Collecting it brings the cash in so the week can settle cleanly.',
  fleetOwes:
    'How much the fleet still needs to pay drivers for the weeks in view. This is the net amount owed to them after their share is calculated and deductions are applied. Tap Pay when you are ready to send that money out.',
  awaiting:
    'Money you already logged as collected from or paid to a driver, but the bank has not confirmed it cleared yet. These sit under “Awaiting clear” until the deposit or transfer settles. Until then they are not finished business.',
  cleared:
    'How much has fully cleared the bank since this Monday. This number ignores the Period filter on purpose, so you always see this week’s cleared activity at a glance (collections when you are collecting, payouts when you are paying).',
} as const;

type TileId = keyof typeof SETTLEMENT_KPI_HELP;

const TITLES: Record<TileId, string> = {
  driverOwes: 'Driver owes',
  cashHeld: 'Cash held',
  fleetOwes: 'Fleet owes',
  awaiting: 'Awaiting bank clear',
  cleared: 'Cleared since Monday',
};

type CompactTile = {
  id: TileId;
  label: string;
  value: number | null | undefined;
  error?: boolean;
  tone?: PhoneStat['tone'];
  sub?: string;
};

export type SettlementKpiBarCompactProps = {
  direction: 'collect' | 'pay' | 'reconciled';
  /** Outstanding shows who owes what; Awaiting clear and Cash logged show what the bank has. */
  tab?: 'outstanding' | 'awaiting' | 'done';
  settledOwes: number | null | undefined;
  cashHeld: number | null | undefined;
  fleetOwes: number | null | undefined;
  awaiting: number | null | undefined;
  cleared: number | null | undefined;
  loading?: boolean;
  settledOwesError?: boolean;
  cashHeldError?: boolean;
  fleetOwesError?: boolean;
  awaitingError?: boolean;
  clearedError?: boolean;
  settledOwesSub?: string;
  cashHeldSub?: string;
  fleetOwesSub?: string;
  awaitingSub?: string;
  clearedSub?: string;
};

/** Phone: the numbers that belong to the open tab in one slim card. What each one means sits behind the screen's name. */
export function SettlementKpiBarCompact(p: SettlementKpiBarCompactProps) {

  const owes: CompactTile = { id: 'driverOwes', label: 'Driver owes', value: p.settledOwes, error: p.settledOwesError, tone: 'bad', sub: p.settledOwesSub };
  const held: CompactTile = { id: 'cashHeld', label: 'Cash held', value: p.cashHeld, error: p.cashHeldError, sub: p.cashHeldSub };
  const fleet: CompactTile = { id: 'fleetOwes', label: 'Fleet owes', value: p.fleetOwes, error: p.fleetOwesError, tone: 'brand', sub: p.fleetOwesSub };
  const awaiting: CompactTile = { id: 'awaiting', label: 'Awaiting clear', value: p.awaiting, error: p.awaitingError, sub: p.awaitingSub };
  const cleared: CompactTile = { id: 'cleared', label: 'Cleared since Mon', value: p.cleared, error: p.clearedError };
  const tiles =
    p.direction === 'reconciled'
      ? [owes, held, fleet, awaiting]
      : p.tab === 'awaiting' || p.tab === 'done'
        ? [awaiting, cleared]
        : p.direction === 'collect'
          ? [owes, held]
          : [fleet, awaiting];

  return (
    <>
      <PhoneStats
        items={tiles.map((t) => {
          const zero = t.value != null && Math.abs(Number(t.value)) < 0.005;
          return {
            label: t.sub && !p.loading && !t.error ? `${t.label} · ${t.sub}` : t.label,
            value: t.error ? "Couldn't load" : p.loading ? '…' : jd(t.value),
            tone: zero || t.error || p.loading ? undefined : t.tone,
          };
        })}
      />
      <PhoneHelp
        text={tiles.map((t) => (
          <span key={t.id} className="block">
            <b>{TITLES[t.id]}.</b> {SETTLEMENT_KPI_HELP[t.id]}
          </span>
        ))}
      />
    </>
  );
}
