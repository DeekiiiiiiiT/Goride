/**
 * Fleet Admin › Gas cards › Providers.
 * Roam's own account with each gas card provider (JAA today): monthly statements,
 * JAA's card fee vs what Roam charges fleets, and the card price setting.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { ArrowLeft, Building2, CheckCircle2, AlertCircle, Loader2, RefreshCw } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@roam/ui';
import {
  fleetCustomerOpsApi,
  type JaaProgram,
  type JaaStatementMonth,
} from '../services/fleetCustomerOpsApi';

export const DEFAULT_CARD_FEE_TO_FLEET = 500;

export function jmd(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—';
  const s = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return n < 0 ? `−J$${s}` : `J$${s}`;
}

export function monthLabel(month: string): string {
  const d = new Date(`${month}-01T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return month;
  return d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

const btnPrimary =
  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-amber-500 px-4 text-sm font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50';
const btnSecondary =
  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50';

type Props = {
  programs: JaaProgram[];
  orgs: Array<{ id: string; name: string }>;
  /** The statement upload block (button, messages, upload history). */
  uploadSection: React.ReactNode;
  /** Bumped by the parent after an upload so the month table reloads. */
  refreshKey: number;
  onProgramSaved: () => void | Promise<void>;
};

export function GasCardsProvidersTab({ programs, orgs, uploadSection, refreshKey, onProgramSaved }: Props) {
  const [openProvider, setOpenProvider] = useState<'jaa' | null>(null);
  const roamPrograms = useMemo(() => programs.filter((p) => p.mode === 'roam_managed'), [programs]);

  if (!openProvider) {
    return (
      <div className="space-y-4 max-w-3xl">
        <p className="text-sm text-slate-600">
          The gas card companies Roam has an account with. Roam pays them, then gives the cards to fleets.
        </p>
        <ul className="space-y-3">
          <li>
            <button
              type="button"
              onClick={() => setOpenProvider('jaa')}
              className="flex w-full min-h-[64px] items-center justify-between gap-4 rounded-lg border border-slate-200 bg-white px-4 py-3 text-left hover:border-slate-400 hover:bg-slate-50"
              data-testid="provider-jaa"
            >
              <span className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-md bg-amber-100 text-amber-800">
                  <Building2 className="h-5 w-5" />
                </span>
                <span>
                  <span className="block font-semibold text-slate-900">JAA</span>
                  <span className="block text-xs text-slate-500">
                    {roamPrograms.length
                      ? `Roam account ${roamPrograms.map((p) => p.companyCode).join(', ')}`
                      : 'No Roam account registered yet'}
                  </span>
                </span>
              </span>
              <span className="rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-800">Open</span>
            </button>
          </li>
        </ul>
      </div>
    );
  }

  return (
    <JaaProviderPage
      roamPrograms={roamPrograms}
      orgs={orgs}
      uploadSection={uploadSection}
      refreshKey={refreshKey}
      onBack={() => setOpenProvider(null)}
      onProgramSaved={onProgramSaved}
    />
  );
}

function JaaProviderPage({
  roamPrograms,
  orgs,
  uploadSection,
  refreshKey,
  onBack,
  onProgramSaved,
}: {
  roamPrograms: JaaProgram[];
  orgs: Array<{ id: string; name: string }>;
  uploadSection: React.ReactNode;
  refreshKey: number;
  onBack: () => void;
  onProgramSaved: () => void | Promise<void>;
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [months, setMonths] = useState<JaaStatementMonth[]>([]);
  const [cardFeeToFleet, setCardFeeToFleet] = useState<Record<string, number>>({});
  const [selectedMonthId, setSelectedMonthId] = useState('');
  const [priceDraft, setPriceDraft] = useState<Record<string, string>>({});
  const [savingPrice, setSavingPrice] = useState<string | null>(null);
  const [confirmMove, setConfirmMove] = useState(false);
  const [moving, setMoving] = useState(false);

  const orgName = useCallback(
    (id: string | null) => (id ? orgs.find((o) => o.id === id)?.name || 'Unknown fleet' : 'No fleet'),
    [orgs],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fleetCustomerOpsApi.getJaaStatements();
      setMonths(res.months || []);
      setCardFeeToFleet(res.cardFeeToFleet || {});
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load JAA statements');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const selected = months.find((m) => m.id === selectedMonthId) || months[0] || null;
  const priceFor = (code: string) =>
    cardFeeToFleet[code] ??
    roamPrograms.find((p) => p.companyCode === code)?.cardFeeToFleet ??
    DEFAULT_CARD_FEE_TO_FLEET;

  const savePrice = async (p: JaaProgram) => {
    const raw = priceDraft[p.companyCode];
    const value = Number(raw);
    if (!raw || !Number.isFinite(value) || value < 0) {
      toast.error('Type the price per card, for example 500');
      return;
    }
    setSavingPrice(p.companyCode);
    try {
      await fleetCustomerOpsApi.saveJaaProgram({
        companyCode: p.companyCode,
        displayName: p.displayName,
        mode: p.mode,
        organizationId: p.organizationId ?? null,
        cardFeeToFleet: value,
      });
      toast.success(`Fleets will be charged ${jmd(value)} per card per month`);
      setPriceDraft((d) => ({ ...d, [p.companyCode]: '' }));
      await onProgramSaved();
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save the price');
    } finally {
      setSavingPrice(null);
    }
  };

  const moveFees = async () => {
    setMoving(true);
    try {
      const moved = await fleetCustomerOpsApi.moveJaaFeesToRoam();
      toast.success(moved ? `Moved ${moved} card fee(s) off fleets onto Roam's JAA account.` : 'No card fees were sitting under fleets.');
      setConfirmMove(false);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not move card fees');
    } finally {
      setMoving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button type="button" onClick={onBack} className={btnSecondary}>
            <ArrowLeft className="h-4 w-4" /> Providers
          </button>
          <div>
            <h2 className="text-lg font-semibold text-slate-900">JAA</h2>
            <p className="text-xs text-slate-500">Roam's own account. JAA bills Roam; Roam charges fleets.</p>
          </div>
        </div>
        <button type="button" onClick={() => void load()} disabled={loading} className={btnSecondary}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Refresh
        </button>
      </div>

      {/* Card price */}
      <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
        <h3 className="text-sm font-semibold text-slate-900">What Roam charges fleets for each card</h3>
        {!roamPrograms.length && (
          <p className="text-sm text-slate-500">No Roam JAA account yet. Add it in Dominion › JAA card catalogue.</p>
        )}
        {roamPrograms.map((p) => (
          <div key={p.id || p.companyCode} className="flex flex-wrap items-end gap-3">
            <div className="min-w-[200px]">
              <p className="text-sm font-medium text-slate-800">{p.displayName || 'Roam JAA'}</p>
              <p className="text-xs text-slate-500">
                Account {p.companyCode} · now {jmd(priceFor(p.companyCode))} per card per month
              </p>
            </div>
            <label className="text-xs text-slate-600">
              New price (J$)
              <input
                type="number"
                min={0}
                step="0.01"
                inputMode="decimal"
                value={priceDraft[p.companyCode] ?? ''}
                placeholder={String(priceFor(p.companyCode))}
                onChange={(e) => setPriceDraft((d) => ({ ...d, [p.companyCode]: e.target.value }))}
                className="mt-1 block min-h-[44px] w-36 rounded-md border border-slate-300 px-3 text-sm"
              />
            </label>
            <button
              type="button"
              disabled={savingPrice === p.companyCode || !priceDraft[p.companyCode]}
              onClick={() => void savePrice(p)}
              className={btnPrimary}
            >
              {savingPrice === p.companyCode && <Loader2 className="h-4 w-4 animate-spin" />} Save price
            </button>
          </div>
        ))}
      </section>

      {/* Upload */}
      <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
        <h3 className="text-sm font-semibold text-slate-900">Monthly statement</h3>
        <p className="text-sm text-slate-600">
          From JAA's monthly email: <strong>StatementDetails.xls</strong> every month (fills go to the fleet holding
          each card; card fees stay on Roam's account). <strong>StatementSummary.xls</strong> is optional and adds the
          opening and closing balance. The weekly JAA Raw CSV still works too.
        </p>
        {uploadSection}
      </section>

      {/* Months */}
      <section className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-100 bg-slate-50 px-4 py-3">
          <h3 className="text-sm font-semibold text-slate-900">Statements by month</h3>
          <p className="text-xs text-slate-500">Click a month to see its cards.</p>
        </div>
        {loading && !months.length ? (
          <p className="flex items-center gap-2 p-4 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading statements…
          </p>
        ) : error ? (
          <div className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm text-rose-800 bg-rose-50">
            <span>Statements didn't load: {error}</span>
            <button type="button" onClick={() => void load()} className={btnSecondary}>
              Retry
            </button>
          </div>
        ) : !months.length ? (
          <p className="p-4 text-sm text-slate-500">No monthly statement uploaded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-slate-500">
                <tr>
                  <th className="px-3 py-2">Month</th>
                  <th className="px-3 py-2">Invoice</th>
                  <th className="px-3 py-2 text-right">Fuel</th>
                  <th className="px-3 py-2 text-right">JAA fees + GCT</th>
                  <th className="px-3 py-2 text-right">Roam paid JAA</th>
                  <th className="px-3 py-2 text-right">Opening → closing</th>
                  <th className="px-3 py-2 text-right">Interest</th>
                  <th className="px-3 py-2">Check</th>
                </tr>
              </thead>
              <tbody>
                {months.map((m) => {
                  const isSel = selected?.id === m.id;
                  const fees =
                    m.details?.feesTotal ??
                    (m.summary ? (m.summary.fees ?? 0) + (m.summary.gct ?? 0) : null);
                  return (
                    <tr
                      key={m.id}
                      onClick={() => setSelectedMonthId(m.id)}
                      className={`cursor-pointer border-t border-slate-100 ${isSel ? 'bg-amber-50' : 'hover:bg-slate-50'}`}
                    >
                      <td className="px-3 py-3 font-medium whitespace-nowrap">{monthLabel(m.month)}</td>
                      <td className="px-3 py-3 font-mono text-xs">{m.invoiceNo || '—'}</td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {jmd(m.details?.fuelTotal ?? m.summary?.vendorCharges ?? null)}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">{jmd(fees)}</td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {jmd(m.details ? m.details.paymentsTotal : m.summary?.payments != null ? Math.abs(m.summary.payments) : null)}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums whitespace-nowrap">
                        {m.summary ? `${jmd(m.summary.previousBalance)} → ${jmd(m.summary.closingBalance)}` : 'Add Summary'}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">{m.summary ? jmd(m.summary.appliedInterest ?? 0) : '—'}</td>
                      <td className="px-3 py-3 text-xs">
                        {m.agrees === true ? (
                          <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                            <CheckCircle2 className="h-4 w-4" /> Agrees
                          </span>
                        ) : m.agrees === false ? (
                          <span className="inline-flex items-center gap-1 font-medium text-rose-700">
                            <AlertCircle className="h-4 w-4" /> Doesn't add up
                          </span>
                        ) : (
                          <span className="text-slate-500">{m.details ? 'No Summary' : 'No Details'}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Card fees for the month */}
      {selected && (
        <section className="rounded-lg border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-100 bg-slate-50 px-4 py-3">
            <h3 className="text-sm font-semibold text-slate-900">Cards in {monthLabel(selected.month)}</h3>
            <p className="text-xs text-slate-500">JAA's card fee to Roam vs what Roam charges the fleet.</p>
          </div>
          {!selected.details?.cards.length ? (
            <p className="p-4 text-sm text-slate-500">Upload Statement Details for this month to see its cards.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Card</th>
                    <th className="px-3 py-2">Fleet</th>
                    <th className="px-3 py-2 text-right">Fuel</th>
                    <th className="px-3 py-2 text-right">Fills</th>
                    <th className="px-3 py-2 text-right">JAA fee</th>
                    <th className="px-3 py-2 text-right">Fleet charged</th>
                    <th className="px-3 py-2 text-right">Difference</th>
                  </tr>
                </thead>
                <tbody>
                  {selected.details.cards.map((c) => {
                    const charge = c.organizationId ? priceFor(selected.companyCode) : 0;
                    const diff = charge - c.jaaFee;
                    return (
                      <tr key={c.cardCode} className="border-t border-slate-100">
                        <td className="px-3 py-3">
                          <span className="font-medium">{c.reg || c.cardCode}</span>
                          <span className="block font-mono text-[11px] text-slate-500">{c.cardCode}</span>
                        </td>
                        <td className="px-3 py-3">{orgName(c.organizationId)}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{jmd(c.fuelAmount)}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{c.fills}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{jmd(c.jaaFee)}</td>
                        <td className="px-3 py-3 text-right tabular-nums">{c.organizationId ? jmd(charge) : '—'}</td>
                        <td className={`px-3 py-3 text-right tabular-nums ${diff < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                          {jmd(diff)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* One-time clean-up */}
      <section className="rounded-lg border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="max-w-xl">
          <h3 className="text-sm font-semibold text-slate-900">Card fees saved under fleets</h3>
          <p className="text-xs text-slate-500">
            Older uploads saved JAA's card fee as a fleet transaction. Move them onto Roam's JAA account. Safe to press
            more than once.
          </p>
        </div>
        <button type="button" onClick={() => setConfirmMove(true)} disabled={moving} className={btnSecondary}>
          {moving && <Loader2 className="h-4 w-4 animate-spin" />} Move card fees off fleets
        </button>
      </section>

      <AlertDialog open={confirmMove} onOpenChange={(o) => !moving && setConfirmMove(o)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Move card fees off fleets?</AlertDialogTitle>
            <AlertDialogDescription>
              Every JAA card fee saved as a fleet transaction is copied onto Roam's JAA account, then removed from the
              fleet. Fuel fills are not touched.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={moving}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={moving}
              onClick={(e) => {
                e.preventDefault();
                void moveFees();
              }}
            >
              {moving ? 'Moving…' : 'Move them'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
