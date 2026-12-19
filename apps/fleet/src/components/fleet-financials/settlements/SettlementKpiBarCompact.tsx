import { useState } from 'react';
import { SettlePopup, MoneyTile, btn } from './settlementsLook';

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
  tone: 'owes' | 'held' | 'fleet' | 'ink';
  sub?: string;
};

export type SettlementKpiBarCompactProps = {
  direction: 'collect' | 'pay' | 'reconciled';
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

/**
 * Phone money cards: three per lane in one sliding row, each wide enough for the whole amount.
 * The (i) opens a help sheet.
 */
export function SettlementKpiBarCompact(p: SettlementKpiBarCompactProps) {
  const [helpId, setHelpId] = useState<TileId | null>(null);
  const owes: CompactTile = { id: 'driverOwes', label: 'Driver owes', value: p.settledOwes, error: p.settledOwesError, tone: 'owes', sub: p.settledOwesSub };
  const held: CompactTile = { id: 'cashHeld', label: 'Cash held', value: p.cashHeld, error: p.cashHeldError, tone: 'held', sub: p.cashHeldSub };
  const fleet: CompactTile = { id: 'fleetOwes', label: 'Fleet owes', value: p.fleetOwes, error: p.fleetOwesError, tone: 'fleet', sub: p.fleetOwesSub };
  const awaiting: CompactTile = { id: 'awaiting', label: 'Awaiting clear', value: p.awaiting, error: p.awaitingError, tone: 'held', sub: p.awaitingSub };
  const cleared: CompactTile = { id: 'cleared', label: 'Cleared since Mon', value: p.cleared, error: p.clearedError, tone: 'ink', sub: p.clearedSub };
  const tiles = p.direction === 'collect' ? [owes, held, awaiting] : p.direction === 'pay' ? [fleet, awaiting, cleared] : [owes, held, fleet];

  return (
    <>
      <div
        className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        aria-live="polite"
        aria-busy={p.loading ? true : undefined}
        data-testid="kpi-row-phone"
      >
        {tiles.map((t) => (
          <div key={t.id} className="w-[176px] shrink-0 snap-start">
            <MoneyTile compact label={t.label} help={SETTLEMENT_KPI_HELP[t.id]} onHelp={() => setHelpId(t.id)} value={t.value} tone={t.tone} sub={t.sub} loading={p.loading} failed={t.error} />
          </div>
        ))}
      </div>
      <SettlePopup
        open={helpId != null}
        onOpenChange={(open) => !open && setHelpId(null)}
        title={helpId ? TITLES[helpId] : 'About this number'}
        footer={
          <button type="button" className={btn.secondary} onClick={() => setHelpId(null)}>
            Close
          </button>
        }
      >
        <p className="text-[15px] leading-[22px] text-[#475569] dark:text-slate-300">{helpId ? SETTLEMENT_KPI_HELP[helpId] : null}</p>
      </SettlePopup>
    </>
  );
}
