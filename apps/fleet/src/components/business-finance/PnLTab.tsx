import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button } from '../ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible';
import { cn } from '../ui/utils';
import { formatMoney } from './money';
import type { BusinessFinancePnL, PnLFuelBreakdown, PnLTollBreakdown, PlatformSplitRow, ServiceLineSplitRow } from './types';

function TollBreakdownPanel({ breakdown }: { breakdown: PnLTollBreakdown }) {
  const rows: Array<{ label: string; hint: string; amount: number; emphasize?: boolean }> = [
    {
      label: 'Toll charges',
      hint: 'Tag & trip tolls this period',
      amount: breakdown.grossCharges,
    },
    {
      label: 'Already covered',
      hint: 'Matched rider refunds, cash-wash, personal — not a fleet loss',
      amount: breakdown.alreadyCovered,
    },
    {
      label: 'Charged to drivers',
      hint: 'Recovered via Charge Driver (wallet)',
      amount: breakdown.chargedToDrivers,
    },
    {
      label: 'Fleet loss',
      hint: 'Hits this P&L Tolls line',
      amount: breakdown.fleetLoss,
      emphasize: true,
    },
  ];

  return (
    <div className="mt-2 mb-1 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      {rows.map((row) => (
        <div
          key={row.label}
          className={cn(
            'rounded-md border px-3 py-2.5',
            row.emphasize
              ? 'border-rose-200 bg-rose-50/80 dark:border-rose-900 dark:bg-rose-950/40'
              : 'border-slate-100 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-900/50',
          )}
        >
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            {row.label}
          </p>
          <p
            className={cn(
              'mt-1 text-lg font-semibold tabular-nums',
              row.emphasize
                ? 'text-rose-700 dark:text-rose-400'
                : 'text-slate-900 dark:text-slate-100',
            )}
          >
            {formatMoney(row.amount)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 leading-snug">{row.hint}</p>
        </div>
      ))}
    </div>
  );
}

function FuelBreakdownPanel({ breakdown }: { breakdown: PnLFuelBreakdown }) {
  const rows: Array<{ label: string; hint: string; amount: number; emphasize?: boolean }> = [
    {
      label: 'Fuel spend',
      hint: 'All fills this period (gross)',
      amount: breakdown.grossSpend,
    },
    {
      label: 'Fleet card',
      hint: 'Company gas card at the pump',
      amount: breakdown.gasCardSpend,
    },
    {
      label: 'Driver cash at pump',
      hint: 'RideShare / personal cash — not the card',
      amount: breakdown.driverCashSpend,
    },
    {
      label: 'Company paid',
      hint: 'Petty cash or the owner\'s own money — drivers are not paid back',
      amount: breakdown.companyCashSpend ?? 0,
    },
    {
      label: 'Already covered',
      hint: 'Driver share after Finalize — not a fleet loss',
      amount: breakdown.alreadyCovered,
    },
    {
      label: 'Reimbursed to drivers',
      hint: 'Wallet fuel credits (memo only)',
      amount: breakdown.reimbursedToDrivers,
    },
    {
      label: 'Fleet loss',
      hint: 'Hits this P&L Fuel line',
      amount: breakdown.fleetLoss,
      emphasize: true,
    },
  ];

  return (
    <div className="mt-2 mb-1 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {rows.map((row) => (
        <div
          key={row.label}
          className={cn(
            'rounded-md border px-3 py-2.5',
            row.emphasize
              ? 'border-rose-200 bg-rose-50/80 dark:border-rose-900 dark:bg-rose-950/40'
              : 'border-slate-100 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-900/50',
          )}
        >
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            {row.label}
          </p>
          <p
            className={cn(
              'mt-1 text-lg font-semibold tabular-nums',
              row.emphasize
                ? 'text-rose-700 dark:text-rose-400'
                : 'text-slate-900 dark:text-slate-100',
            )}
          >
            {formatMoney(row.amount)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 leading-snug">{row.hint}</p>
        </div>
      ))}
    </div>
  );
}

/** Platform fees by marketplace. */
function PlatformFeesBreakdownPanel({ rows }: { rows: PlatformSplitRow[] }) {
  const feeRows = [...rows]
    .filter((r) => r.fees > 0.005)
    .sort((a, b) => b.fees - a.fees);
  if (feeRows.length === 0) {
    return (
      <p className="mt-2 mb-1 text-xs text-slate-500">No platform fees recognized this period.</p>
    );
  }
  return (
    <div className="mt-2 mb-1 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {feeRows.map((r) => (
        <div
          key={r.platform}
          className="rounded-md border border-slate-100 bg-slate-50/80 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-900/50"
        >
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            {r.platform}
          </p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {formatMoney(r.fees)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 leading-snug">
            Commission on {formatMoney(r.gross)} gross
          </p>
        </div>
      ))}
    </div>
  );
}

/** Gross earnings by marketplace (replaces the old Platform split table). */
function PlatformGrossBreakdownPanel({ rows }: { rows: PlatformSplitRow[] }) {
  const grossRows = [...rows]
    .filter((r) => r.gross > 0.005)
    .sort((a, b) => b.gross - a.gross);
  if (grossRows.length === 0) {
    return (
      <p className="mt-2 mb-1 text-xs text-slate-500">No platform earnings this period.</p>
    );
  }
  return (
    <div className="mt-2 mb-1 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {grossRows.map((r) => (
        <div
          key={r.platform}
          className="rounded-md border border-slate-100 bg-slate-50/80 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-900/50"
        >
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            {r.platform}
          </p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {formatMoney(r.gross)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 leading-snug">
            Net after fees {formatMoney(r.net)}
          </p>
        </div>
      ))}
    </div>
  );
}

function ServiceLineSplitPanel({ rows }: { rows: ServiceLineSplitRow[] }) {
  if (!rows.length) return null;
  return (
    <div className="mt-2 grid gap-2 sm:grid-cols-2">
      {rows.map((row) => (
        <div
          key={row.serviceLine}
          className="rounded-md border border-slate-100 bg-slate-50/80 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-900/50"
        >
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">{row.label}</p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {formatMoney(row.net)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Gross {formatMoney(row.gross)} · Fees {formatMoney(row.fees)}
          </p>
        </div>
      ))}
    </div>
  );
}

export function PnLTab({ pnl }: { pnl: BusinessFinancePnL }) {
  const [tollsOpen, setTollsOpen] = useState(false);
  const [fuelOpen, setFuelOpen] = useState(false);
  const [feesOpen, setFeesOpen] = useState(false);
  const [grossOpen, setGrossOpen] = useState(false);
  const tollBreakdown = pnl.tollBreakdown;
  const fuelBreakdown = pnl.fuelBreakdown;
  const splitRows = pnl.platformSplit;
  const hasFeeBreakdown = splitRows.some((r) => r.fees > 0.005);
  const hasGrossBreakdown = splitRows.some((r) => r.gross > 0.005);

  const exportCsv = () => {
    const lines = [
      'Line,Amount',
      ...pnl.lines.map((l) =>
        l.tracked === false || l.amount == null
          ? `"${l.label}",not_tracked`
          : `"${l.label}",${l.amount}`,
      ),
    ];
    if (fuelBreakdown) {
      lines.push(
        `"Fuel spend (gross)",${fuelBreakdown.grossSpend}`,
        `"Fleet card",${fuelBreakdown.gasCardSpend}`,
        `"Driver cash at pump",${fuelBreakdown.driverCashSpend}`,
        `"Company paid (petty cash / owner)",${fuelBreakdown.companyCashSpend ?? 0}`,
        `"Already covered (driver share)",${fuelBreakdown.alreadyCovered}`,
        `"Reimbursed to drivers",${fuelBreakdown.reimbursedToDrivers}`,
        `"Fleet fuel loss",${fuelBreakdown.fleetLoss}`,
      );
    }
    if (tollBreakdown) {
      lines.push(
        `"Toll charges (gross)",${tollBreakdown.grossCharges}`,
        `"Already covered (matched rider refunds / wash)",${tollBreakdown.alreadyCovered}`,
        `"Charged to drivers",${tollBreakdown.chargedToDrivers}`,
        `"Fleet toll loss",${tollBreakdown.fleetLoss}`,
      );
    }
    for (const r of splitRows.filter((x) => x.gross > 0.005)) {
      lines.push(`"Gross (${r.platform})",${r.gross}`);
    }
    for (const r of splitRows.filter((x) => x.fees > 0.005)) {
      lines.push(`"Platform fees (${r.platform})",${-r.fees}`);
    }
    lines.push(`Operating ratio %,${pnl.operatingRatio ?? ''}`);
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'business-finance-pnl.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
        Owner view — does not change driver settlement.
      </div>
      <div className="flex justify-end">
        <Button type="button" size="sm" variant="outline" onClick={exportCsv}>
          Export CSV
        </Button>
      </div>
      {pnl.coverageNote && (
        <p className="text-sm text-amber-800 dark:text-amber-300">{pnl.coverageNote}</p>
      )}
      <Card className="border-slate-200 dark:border-slate-800 rounded-md">
        <CardHeader className="border-b border-slate-100 dark:border-slate-800 py-3 flex flex-row items-center justify-between gap-2">
          <div>
            <CardTitle className="text-sm font-semibold">Profit &amp; Loss</CardTitle>
            {pnl.operatingRatio != null && (
              <p className="text-[11px] text-slate-500 mt-0.5 font-normal">
                Share of gross eaten by costs (not profit margin).
              </p>
            )}
          </div>
          {pnl.operatingRatio != null && (
            <span className="text-xs font-medium text-indigo-700 dark:text-indigo-300 shrink-0">
              Operating ratio {pnl.operatingRatio}%
            </span>
          )}
        </CardHeader>
        <CardContent className="pt-2 pb-3">
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {pnl.lines.map((line) => {
              if (line.kind === 'memo') {
                const amt = line.amount ?? 0;
                return (
                  <li
                    key={line.id}
                    className="py-2.5 text-sm flex items-center justify-between gap-2 text-slate-500"
                  >
                    <span>
                      {line.label}
                      <span className="ml-1.5 text-[10px] uppercase tracking-wide">cash movement</span>
                    </span>
                    <span className="tabular-nums">{formatMoney(amt)}</span>
                  </li>
                );
              }

              if (line.id === 'gross' && hasGrossBreakdown) {
                const amt = line.amount ?? 0;
                return (
                  <li key={line.id} className="py-2.5 text-sm">
                    <Collapsible open={grossOpen} onOpenChange={setGrossOpen}>
                      <CollapsibleTrigger className="group flex w-full items-center justify-between gap-2 text-left min-h-[44px]">
                        <span className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                          <ChevronDown
                            className={cn(
                              'h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200',
                              grossOpen && 'rotate-180',
                            )}
                            aria-hidden
                          />
                          {line.label}
                          <span className="text-[11px] font-normal text-slate-400">
                            {grossOpen ? 'Hide breakdown' : 'Show breakdown'}
                          </span>
                        </span>
                        <span className="tabular-nums text-slate-600">{formatMoney(amt)}</span>
                      </CollapsibleTrigger>
                      <CollapsibleContent>
                        <PlatformGrossBreakdownPanel rows={splitRows} />
                        {pnl.serviceLineSplit && pnl.serviceLineSplit.length > 1 ? (
                          <ServiceLineSplitPanel rows={pnl.serviceLineSplit} />
                        ) : null}
                      </CollapsibleContent>
                    </Collapsible>
                  </li>
                );
              }

              if (line.id === 'platform_fees' && hasFeeBreakdown) {
                const amt = line.amount ?? 0;
                return (
                  <li key={line.id} className="py-2.5 text-sm">
                    <Collapsible open={feesOpen} onOpenChange={setFeesOpen}>
                      <CollapsibleTrigger className="group flex w-full items-center justify-between gap-2 text-left min-h-[44px]">
                        <span className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                          <ChevronDown
                            className={cn(
                              'h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200',
                              feesOpen && 'rotate-180',
                            )}
                            aria-hidden
                          />
                          {line.label}
                          <span className="text-[11px] font-normal text-slate-400">
                            {feesOpen ? 'Hide breakdown' : 'Show breakdown'}
                          </span>
                        </span>
                        <span className="tabular-nums text-slate-600">{formatMoney(amt)}</span>
                      </CollapsibleTrigger>
                      <CollapsibleContent>
                        <PlatformFeesBreakdownPanel rows={splitRows} />
                      </CollapsibleContent>
                    </Collapsible>
                  </li>
                );
              }

              if (line.id === 'fuel' && fuelBreakdown) {
                const amt = line.amount ?? 0;
                return (
                  <li key={line.id} className="py-2.5 text-sm">
                    <Collapsible open={fuelOpen} onOpenChange={setFuelOpen}>
                      <CollapsibleTrigger className="group flex w-full items-center justify-between gap-2 text-left min-h-[44px]">
                        <span className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                          <ChevronDown
                            className={cn(
                              'h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200',
                              fuelOpen && 'rotate-180',
                            )}
                            aria-hidden
                          />
                          {line.label}
                          <span className="text-[11px] font-normal text-slate-400">
                            {fuelOpen ? 'Hide breakdown' : 'Show breakdown'}
                          </span>
                        </span>
                        <span className="tabular-nums text-slate-600">{formatMoney(amt)}</span>
                      </CollapsibleTrigger>
                      <CollapsibleContent>
                        <FuelBreakdownPanel breakdown={fuelBreakdown} />
                      </CollapsibleContent>
                    </Collapsible>
                  </li>
                );
              }

              if (line.id === 'tolls' && tollBreakdown) {
                const amt = line.amount ?? 0;
                return (
                  <li key={line.id} className="py-2.5 text-sm">
                    <Collapsible open={tollsOpen} onOpenChange={setTollsOpen}>
                      <CollapsibleTrigger className="group flex w-full items-center justify-between gap-2 text-left min-h-[44px]">
                        <span className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                          <ChevronDown
                            className={cn(
                              'h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200',
                              tollsOpen && 'rotate-180',
                            )}
                            aria-hidden
                          />
                          {line.label}
                          <span className="text-[11px] font-normal text-slate-400">
                            {tollsOpen ? 'Hide breakdown' : 'Show breakdown'}
                          </span>
                        </span>
                        <span className="tabular-nums text-slate-600">{formatMoney(amt)}</span>
                      </CollapsibleTrigger>
                      <CollapsibleContent>
                        <TollBreakdownPanel breakdown={tollBreakdown} />
                      </CollapsibleContent>
                    </Collapsible>
                  </li>
                );
              }

              const untracked = line.tracked === false || line.amount == null;
              const amt = line.amount ?? 0;
              return (
                <li
                  key={line.id}
                  className={cn(
                    'flex items-center justify-between py-2.5 text-sm',
                    line.kind === 'result' && 'font-semibold text-base pt-3',
                    line.kind === 'subtotal' && 'font-medium',
                  )}
                >
                  <span className="text-slate-700 dark:text-slate-300">
                    {line.label}
                    {line.hint && (
                      <span className="block text-[11px] font-normal text-slate-400">{line.hint}</span>
                    )}
                  </span>
                  <span
                    className={cn(
                      'tabular-nums',
                      untracked && 'text-slate-400 italic font-normal',
                      !untracked && amt < 0 && 'text-slate-600',
                      line.kind === 'result' &&
                        !untracked &&
                        (amt >= 0 ? 'text-emerald-700' : 'text-rose-700'),
                    )}
                  >
                    {untracked ? 'Not tracked yet' : formatMoney(amt)}
                  </span>
                </li>
              );
            })}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
