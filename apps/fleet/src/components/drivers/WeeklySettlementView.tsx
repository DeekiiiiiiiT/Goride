import React, { useMemo, useState, useEffect } from 'react';
import { Trip, FinancialTransaction, DriverMetrics } from '../../types/data';
import { format } from "date-fns";
import { Info } from "lucide-react";
import { StateBox } from "./look/F";
import { cn } from "../ui/utils";
import {
  computeWeeklyCashSettlement,
  type CashWeekData,
} from '../../utils/cashSettlementCalc';
import { useFleetTimezone } from '../../utils/timezoneDisplay';
import { formatJMD } from '../../utils/formatJMD';
import { CashWalletWeekDetail } from './CashWalletWeekDetail';
import type { WalletCallOutstanding } from '../../utils/walletCallOutstanding';
import { PhoneMore } from '../phone/PhoneMore';
import { usePhoneFrame } from '../phone/PhoneFrame';
import { rowDates, PhoneRow } from './look/PhoneRows';

/**
 * Cash Wallet week cards — CASH owed to fleet / cash returned only.
 * Never show passenger−returned as “unlogged debt” (fuel/toll/share already on Settlement).
 */

interface WeeklySettlementViewProps {
    trips: Trip[];
    transactions: FinancialTransaction[];
    csvMetrics: DriverMetrics[];
    cashWeeks?: CashWeekData[];
    /** Monday yyyy-MM-dd → cash still owed (Settlement SSOT, display only). */
    callOutstandingByMonday?: Record<string, WalletCallOutstanding>;
    onLogPayment?: (periodStart: Date, periodEnd: Date, amountOwed: number) => void;
    /** Write off cash still owed for this Settlement Week (company loss). */
    onWriteOff?: (periodStart: Date, periodEnd: Date, maxAmount: number) => void;
    /** Record fleet→driver payout when company owes for this Settlement Week. */
    onPayDriver?: (periodStart: Date, periodEnd: Date, maxAmount: number) => void;
    onDeleteWriteOff?: (txId: string) => void;
    onWeeksComputed?: (weeks: Array<{ start: Date; end: Date; amountOwed: number; amountPaid: number; balance: number; status: string }>) => void;
    readOnly?: boolean;
}

function plainAmount(n: number) {
    return formatJMD(n, 2);
}

export function WeeklySettlementView({
    trips = [],
    transactions = [],
    csvMetrics = [],
    cashWeeks: cashWeeksProp,
    callOutstandingByMonday = {},
    onLogPayment,
    onWriteOff,
    onPayDriver,
    onDeleteWriteOff,
    onWeeksComputed,
    readOnly = false,
}: WeeklySettlementViewProps) {
    const phone = usePhoneFrame() !== null;
    const fleetTz = useFleetTimezone();
    const weeks = useMemo(() => {
        if (cashWeeksProp && cashWeeksProp.length > 0) return cashWeeksProp;
        return computeWeeklyCashSettlement({ trips, transactions, csvMetrics, timezone: fleetTz });
    }, [cashWeeksProp, trips, transactions, csvMetrics, fleetTz]);

    const [selectedWalletWeek, setSelectedWalletWeek] = useState<CashWeekData | null>(null);

    /** Same Log cash prefill the week card uses (cash still owed, never the fleet-owes amount). */
    const logPrefillFor = (week: CashWeekData) => {
        const call = callOutstandingByMonday[format(week.start, 'yyyy-MM-dd')];
        return call ? (call.callDirection === 'fleet_owes' ? 0 : call.callAmount) : Math.max(0, week.balance);
    };

    useEffect(() => {
        if (onWeeksComputed && weeks.length > 0) {
            onWeeksComputed(weeks.map(week => ({
                start: week.start,
                end: week.end,
                amountOwed: week.amountOwed,
                amountPaid: week.amountPaid,
                balance: week.balance,
                status: week.status,
            })));
        }
    }, [weeks, onWeeksComputed]);

    return (
        <div className="space-y-4">
            <PhoneMore rows={weeks} step={8}>{(rows) => (
            <div className="grid grid-cols-1 gap-4 max-md:gap-2.5" role={phone ? 'list' : undefined}>
                {rows.map((week, idx) => {
                    const weekKey = format(week.start, 'yyyy-MM-dd');
                    const call = callOutstandingByMonday[weekKey];
                    // Collection residual only (never treat fleet_owes as $0 collectable).
                    const cashOwed =
                        call && call.callDirection === 'driver_owes'
                            ? call.callAmount
                            : call && call.callDirection === 'cash_with_driver'
                              ? call.callAmount
                              : 0;
                    const fleetOwes =
                        call?.callDirection === 'fleet_owes' ? call.callAmount : 0;
                    const outstandingCall =
                        call?.callDirection === 'fleet_owes'
                            ? fleetOwes
                            : cashOwed;
                    const isSettled =
                        call?.callDirection === 'settled' ||
                        (!!call?.finalized && outstandingCall < 0.005);
                    // Week still open, but returns + write-offs left nothing with the driver.
                    const cashCleared =
                        !isSettled &&
                        call?.callDirection === 'cash_with_driver' &&
                        cashOwed < 0.005 &&
                        week.amountOwed > 0.005;
                    const logPrefill = call
                        ? (call.callDirection === 'fleet_owes' ? 0 : call.callAmount)
                        : Math.max(0, week.balance);
                    // Progress = collection desk only (passenger cash vs still collecting).
                    const clearedPct =
                        week.amountOwed > 0.005
                            ? Math.max(0, Math.min(100, (1 - cashOwed / week.amountOwed) * 100))
                            : isSettled
                              ? 100
                              : 0;
                    const showLog =
                        !readOnly &&
                        week.amountOwed > 0.005 &&
                        onLogPayment &&
                        (cashOwed > 0.005 || (week.status !== 'Paid' && week.status !== 'Over-collected'));
                    const showWriteOff =
                        !readOnly &&
                        cashOwed > 0.005 &&
                        !!onWriteOff;
                    const showPayDriver =
                        !readOnly &&
                        call?.callDirection === 'fleet_owes' &&
                        fleetOwes > 0.005 &&
                        !!onPayDriver;

                    const weekLabel = `${format(week.start, "MMM d")} – ${format(week.end, "MMM d, yyyy")}`;
                    const chip = isSettled
                        ? <span className="rfd-chip rfd-chip-dot rfd-chip-good">Settled</span>
                        : call?.callDirection === 'fleet_owes'
                            ? <span className="rfd-chip rfd-chip-dot rfd-chip-info">Fleet owes</span>
                            : call?.callDirection === 'driver_owes'
                                ? <span className="rfd-chip rfd-chip-dot rfd-chip-bad">Driver owes</span>
                                : cashCleared
                                    ? <span className="rfd-chip rfd-chip-dot rfd-chip-good">Cash cleared</span>
                                    : !call && week.amountOwed <= 0.005 && week.amountPaid <= 0.005
                                        ? <span className="rfd-chip rfd-chip-dot rfd-chip-neutral">No cash yet</span>
                                    : <span className="rfd-chip rfd-chip-dot rfd-chip-warn">Cash with driver</span>;
                    const owedPanelTone =
                        call?.callDirection === 'fleet_owes'
                            ? 'bg-[#eef0ff] dark:bg-indigo-500/15'
                            : cashOwed > 0.005
                                ? 'bg-rose-50 dark:bg-rose-500/10'
                                : 'bg-[var(--rfd-panel)]';

                    if (phone) {
                        const owedNow = call?.callDirection === 'fleet_owes' ? fleetOwes : call ? cashOwed : Math.max(0, week.balance);
                        const quiet = isSettled || (!call && week.amountOwed <= 0.005 && week.amountPaid <= 0.005);
                        return (
                            <PhoneRow
                                key={idx}
                                label={`Open cash detail for week ${format(week.start, "MMM d")} to ${format(week.end, "MMM d, yyyy")}`}
                                title={rowDates(weekLabel)}
                                sub={`${plainAmount(week.amountOwed)} cash from trips`}
                                value={quiet ? undefined : plainAmount(owedNow)}
                                valueTone={call?.callDirection === 'fleet_owes' ? 'brand' : call?.callDirection === 'driver_owes' ? 'bad' : cashOwed > 0.005 ? 'warn' : undefined}
                                chip={chip}
                                onClick={() => setSelectedWalletWeek(week)}
                            />
                        );
                    }

                    return (
                    <section
                      key={idx}
                      className="rff-card space-y-5"
                      role="region"
                      aria-label={`Cash wallet week ${format(week.start, "MMM d")} to ${format(week.end, "MMM d, yyyy")}: ${
                        isSettled
                          ? 'settled'
                          : cashOwed > 0.005
                            ? `driver owes ${plainAmount(cashOwed)}`
                            : fleetOwes > 0.005
                              ? `fleet owes ${plainAmount(fleetOwes)}`
                              : 'no outstanding cash'
                      }`}
                    >
                        {/* Week + status */}
                        <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                                <h3 className="rfd-h3">{weekLabel}</h3>
                                {chip}
                            </div>
                            <p className="rff-sub">
                                {week.isFromCsv ? (
                                    <span className="inline-flex items-center gap-1">
                                        <Info className="h-3.5 w-3.5" aria-hidden="true" />
                                        From an imported file ({week.tripCount} trips linked)
                                    </span>
                                ) : (
                                    <span>
                                        {/* Some weeks come without trip counts; never show a made-up 0. */}
                                        {[
                                            week.cashTripCount > 0 ? `${week.cashTripCount} cash trips` : null,
                                            week.tripCount > 0 ? `${week.tripCount} trips` : null,
                                        ]
                                            .filter(Boolean)
                                            .join(' · ')}
                                    </span>
                                )}
                            </p>
                        </div>

                        {/* What is owed this week */}
                        {isSettled || (!call && week.amountOwed <= 0.005 && week.amountPaid <= 0.005) ? (
                            // A week with no saved pay-week yet has no call figure; it was stuck on "Loading cash position…".
                            <div className="rounded-2xl bg-[var(--rfd-panel)] px-4 py-3 text-[14px] text-[var(--rfd-body)]">
                                {isSettled ? 'Nothing left to collect or pay' : 'Nothing to collect yet'}
                            </div>
                        ) : (
                            <div className={cn("flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-4", owedPanelTone)}>
                                <div className="min-w-0">
                                    <p className={cn(
                                        "text-[14px] font-semibold",
                                        call?.callDirection === 'fleet_owes' ? 'rff-info' : cashOwed > 0.005 ? 'rff-bad' : 'text-[var(--rfd-ink)]',
                                    )}>
                                        {call?.callDirection === 'fleet_owes' ? 'Fleet owes' : 'Cash still owed'}
                                    </p>
                                    <p className="text-[13px] text-[var(--rfd-body)]">
                                        {!call
                                            ? 'Cash still with driver'
                                            : call.callDirection === 'fleet_owes'
                                                ? call.callLabel || 'Money to pay the driver'
                                                : call.callDirection === 'driver_owes'
                                                    ? "Fleet's share of cash still due"
                                                    : 'Cash still with driver'}
                                    </p>
                                </div>
                                {call ? (
                                    <p className={cn(
                                        "rff-stat-value !text-[22px]",
                                        call.callDirection === 'fleet_owes' && "rff-info",
                                        call.callDirection === 'driver_owes' && "rff-bad",
                                        call.callDirection === 'cash_with_driver' && cashOwed > 0.005 && "rff-warn",
                                    )}>
                                        {call.callDirection === 'fleet_owes' ? plainAmount(fleetOwes) : plainAmount(cashOwed)}
                                    </p>
                                ) : (
                                    <p className="rff-stat-value !text-[22px]">{plainAmount(Math.max(0, week.balance))}</p>
                                )}
                            </div>
                        )}

                        {/* Cash this week */}
                        <div>
                            <p className="mb-1 text-[13px] font-semibold text-[var(--rfd-muted)]">Cash this week</p>
                            <div className="rff-kv"><span>Cash from trips</span><span>{plainAmount(week.amountOwed)}</span></div>
                            <div className="rff-kv"><span>Cash returned</span><span>−{plainAmount(week.amountPaid)}</span></div>
                            {(call?.breakdown.cashWrittenOff || 0) > 0.005 && (
                                <div className="rff-kv"><span>Written off</span><span>−{plainAmount(call!.breakdown.cashWrittenOff)}</span></div>
                            )}
                            <div className="rff-kv"><span>Paid to driver</span><span>−{plainAmount(call?.breakdown.settlementPaid || 0)}</span></div>
                        </div>

                        {!isSettled && (week.amountOwed > 0.005 || cashOwed > 0.005 || fleetOwes > 0.005) && (
                            <div>
                                <div className="mb-2 flex flex-wrap justify-between gap-2 text-[13px]">
                                    <span className="font-medium text-[var(--rfd-body)]">
                                        {call?.callDirection === 'fleet_owes' ? 'Payout progress' : 'Cash cleared'}
                                    </span>
                                    <span className="text-[var(--rfd-ink)]">
                                        {call?.callDirection === 'fleet_owes'
                                            ? `${plainAmount(fleetOwes)} still to pay`
                                            : `${Math.round(clearedPct)}% · ${plainAmount(cashOwed)} still to collect`}
                                    </span>
                                </div>
                                {call?.callDirection !== 'fleet_owes' && (
                                    <div
                                        className="rff-bar"
                                        data-tone={cashOwed > 0.005 && call?.callDirection === 'driver_owes' ? 'bad' : 'good'}
                                        role="progressbar"
                                        aria-valuemin={0}
                                        aria-valuemax={100}
                                        aria-valuenow={Math.round(clearedPct)}
                                        aria-label="Cash cleared"
                                    >
                                        <span style={{ width: `${clearedPct}%` }} />
                                    </div>
                                )}
                            </div>
                        )}

                        {/* Actions. Phone (Stitch): the main action full width on top, the others two to a row. */}
                        <div className="grid grid-cols-2 gap-2 md:flex md:flex-wrap md:items-center">
                            <button
                                type="button"
                                className={cn("rfd-btn rfd-btn-secondary rfd-btn-sm w-full md:w-auto", !showPayDriver && !showLog && !showWriteOff && "col-span-2")}
                                onClick={(e) => { e.stopPropagation(); setSelectedWalletWeek(week); }}
                                aria-label={`Open cash detail for week ${format(week.start, "MMM d")} to ${format(week.end, "MMM d, yyyy")}`}
                            >
                                Details
                            </button>
                            {showPayDriver && (
                                <button
                                    type="button"
                                    className="rfd-btn rfd-btn-primary rfd-btn-sm order-first col-span-2 w-full md:order-last md:ml-auto xl:order-none xl:ml-0 md:w-auto"
                                    onClick={() => { onPayDriver!(week.start, week.end, call!.callAmount); }}
                                >
                                    Pay driver
                                </button>
                            )}
                            {showLog && (
                                <button
                                    type="button"
                                    className={cn("rfd-btn rfd-btn-sm w-full md:w-auto", showPayDriver ? "rfd-btn-secondary" : "rfd-btn-primary order-first col-span-2 md:order-last md:ml-auto xl:order-none xl:ml-0")}
                                    onClick={() => { onLogPayment!(week.start, week.end, logPrefill); }}
                                >
                                    Log cash
                                </button>
                            )}
                            {showWriteOff && (
                                <button
                                    type="button"
                                    className="rfd-btn rfd-btn-sm rff-btn-danger w-full md:w-auto"
                                    onClick={() => { onWriteOff!(week.start, week.end, cashOwed); }}
                                >
                                    Write off cash
                                </button>
                            )}
                        </div>
                    </section>
                    );
                })}

                {weeks.length === 0 && (
                    <div className="rff-card">
                        <StateBox kind="empty" text="No cash activity in this period." testId="wallet-weeks-empty" />
                    </div>
                )}
            </div>
            )}</PhoneMore>

            <CashWalletWeekDetail
                week={selectedWalletWeek}
                transactions={transactions}
                callOutstanding={
                    selectedWalletWeek
                        ? callOutstandingByMonday[format(selectedWalletWeek.start, 'yyyy-MM-dd')]
                        : undefined
                }
                open={!!selectedWalletWeek}
                onOpenChange={(open) => { if (!open) setSelectedWalletWeek(null); }}
                onWriteOff={
                    !readOnly && onWriteOff
                        ? (start, end, maxAmount) => {
                            setSelectedWalletWeek(null);
                            onWriteOff(start, end, maxAmount);
                          }
                        : undefined
                }
                onPayDriver={
                    !readOnly && onPayDriver
                        ? (start, end, maxAmount) => {
                            setSelectedWalletWeek(null);
                            onPayDriver(start, end, maxAmount);
                          }
                        : undefined
                }
                onLogCash={
                    !readOnly && onLogPayment
                        ? (start, end) => {
                            const w = selectedWalletWeek;
                            setSelectedWalletWeek(null);
                            onLogPayment(start, end, w ? logPrefillFor(w) : 0);
                          }
                        : undefined
                }
                onDeleteWriteOff={
                    !readOnly && onDeleteWriteOff
                        ? (txId) => onDeleteWriteOff(txId)
                        : undefined
                }
                onDeletePayout={
                    !readOnly && onDeleteWriteOff
                        ? (txId) => onDeleteWriteOff(txId)
                        : undefined
                }
            />
        </div>
    );
}
