/**
 * Fleet Admin › Gas cards › Fleets.
 * Each fleet's prepaid fuel money: top-ups in − fuel on its Roam cards − card charges.
 * Fuel and card charges come from the monthly JAA statement (worked out on the server).
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { ArrowLeft, Loader2, Plus, RefreshCw, Undo2 } from 'lucide-react';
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
  type FleetFuelBalance,
  type FleetFuelTopup,
} from '../services/fleetCustomerOpsApi';
import { jmd, monthLabel } from './GasCardsProvidersTab';

const btnPrimary =
  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-amber-500 px-4 text-sm font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50';
const btnSecondary =
  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50';
const input = 'mt-1 block min-h-[44px] w-full rounded-md border border-slate-300 px-3 text-sm';

const METHODS = ['Bank transfer', 'Cash', 'Cheque', 'Card', 'Other'];

type Org = { id: string; name: string };

function BalanceText({ value }: { value: number }) {
  if (value < 0) {
    return (
      <span className="font-semibold text-rose-700">
        {jmd(Math.abs(value))} <span className="text-xs font-medium">owes Roam</span>
      </span>
    );
  }
  return <span className="font-semibold text-emerald-700">{jmd(value)}</span>;
}

export function GasCardsFleetsTab({ orgs }: { orgs: Org[] }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [fleets, setFleets] = useState<FleetFuelBalance[]>([]);
  const [openOrgId, setOpenOrgId] = useState<string | null>(null);
  const [topupFor, setTopupFor] = useState<string | null>(null);
  const [reverseTarget, setReverseTarget] = useState<FleetFuelTopup | null>(null);

  const orgName = useCallback((id: string) => orgs.find((o) => o.id === id)?.name || 'Unknown fleet', [orgs]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setFleets(await fleetCustomerOpsApi.getJaaFleetBalances());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load fleet balances');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const sorted = useMemo(
    () => [...fleets].sort((a, b) => orgName(a.organizationId).localeCompare(orgName(b.organizationId))),
    [fleets, orgName],
  );
  const open = openOrgId ? fleets.find((f) => f.organizationId === openOrgId) || null : null;

  const dialogs = (
    <>
      <TopupDialog
        orgId={topupFor}
        orgs={orgs}
        onClose={() => setTopupFor(null)}
        onSaved={async () => {
          setTopupFor(null);
          await load();
        }}
      />
      <ReverseDialog
        topup={reverseTarget}
        onClose={() => setReverseTarget(null)}
        onSaved={async () => {
          setReverseTarget(null);
          await load();
        }}
      />
    </>
  );

  if (openOrgId) {
    return (
      <div className="space-y-6 max-w-5xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => setOpenOrgId(null)} className={btnSecondary}>
              <ArrowLeft className="h-4 w-4" /> All fleets
            </button>
            <h2 className="text-lg font-semibold text-slate-900">{orgName(openOrgId)}</h2>
          </div>
          <button type="button" onClick={() => setTopupFor(openOrgId)} className={btnPrimary}>
            <Plus className="h-4 w-4" /> Record a top-up
          </button>
        </div>

        {!open ? (
          <p className="text-sm text-slate-500">Nothing recorded for this fleet yet.</p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {[
                ['Prepaid', jmd(open.prepaid)],
                ['Fuel used', jmd(open.fuel)],
                ['Card charges', jmd(open.cardCharges)],
              ].map(([label, value]) => (
                <div key={label} className="rounded-lg border border-slate-200 bg-white p-4">
                  <p className="text-xs text-slate-500">{label}</p>
                  <p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">{value}</p>
                </div>
              ))}
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">Balance left</p>
                <p className="mt-1 text-lg tabular-nums">
                  <BalanceText value={open.balance} />
                </p>
              </div>
            </div>

            <section className="rounded-lg border border-slate-200 bg-white overflow-hidden">
              <div className="border-b border-slate-100 bg-slate-50 px-4 py-3">
                <h3 className="text-sm font-semibold text-slate-900">Top-ups</h3>
              </div>
              {!open.topups.length ? (
                <p className="p-4 text-sm text-slate-500">No top-ups recorded yet.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2 text-right">Amount</th>
                      <th className="px-3 py-2">How</th>
                      <th className="px-3 py-2">Reference</th>
                      <th className="px-3 py-2">Recorded by</th>
                      <th className="px-3 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {open.topups.map((t) => (
                      <tr key={t.id} className={`border-t border-slate-100 ${t.reversed ? 'text-slate-400' : ''}`}>
                        <td className="px-3 py-3 whitespace-nowrap">{t.date}</td>
                        <td className={`px-3 py-3 text-right tabular-nums ${t.reversed ? 'line-through' : ''}`}>{jmd(t.amount)}</td>
                        <td className="px-3 py-3">{t.method}</td>
                        <td className="px-3 py-3">
                          {t.reference || '—'}
                          {t.note && <span className="block text-xs text-slate-500">{t.note}</span>}
                          {t.reversed && (
                            <span className="block text-xs text-rose-700">
                              Reversed by {t.reversed.by}: {t.reversed.reason}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-xs">{t.recordedBy}</td>
                        <td className="px-3 py-3 text-right">
                          {!t.reversed && (
                            <button type="button" onClick={() => setReverseTarget(t)} className={btnSecondary}>
                              <Undo2 className="h-4 w-4" /> Reverse
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="rounded-lg border border-slate-200 bg-white overflow-hidden">
              <div className="border-b border-slate-100 bg-slate-50 px-4 py-3">
                <h3 className="text-sm font-semibold text-slate-900">Cards by month</h3>
                <p className="text-xs text-slate-500">From Roam's monthly JAA statement.</p>
              </div>
              {!open.cards.length ? (
                <p className="p-4 text-sm text-slate-500">No card use on a monthly statement yet.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Card</th>
                      <th className="px-3 py-2">Month</th>
                      <th className="px-3 py-2 text-right">Fills</th>
                      <th className="px-3 py-2 text-right">Litres</th>
                      <th className="px-3 py-2 text-right">Fuel</th>
                      <th className="px-3 py-2 text-right">Card charge</th>
                    </tr>
                  </thead>
                  <tbody>
                    {open.cards.flatMap((c) =>
                      [...c.months]
                        .sort((a, b) => b.month.localeCompare(a.month))
                        .map((m) => (
                          <tr key={`${c.cardCode}-${m.month}`} className="border-t border-slate-100">
                            <td className="px-3 py-3">
                              <span className="font-medium">{c.reg || c.cardCode}</span>
                              <span className="block font-mono text-[11px] text-slate-500">{c.cardCode}</span>
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap">{monthLabel(m.month)}</td>
                            <td className="px-3 py-3 text-right tabular-nums">{m.fills}</td>
                            <td className="px-3 py-3 text-right tabular-nums">{m.litres.toFixed(2)}</td>
                            <td className="px-3 py-3 text-right tabular-nums">{jmd(m.fuel)}</td>
                            <td className="px-3 py-3 text-right tabular-nums">{jmd(m.cardCharge)}</td>
                          </tr>
                        )),
                    )}
                  </tbody>
                </table>
              )}
            </section>
          </>
        )}
        {dialogs}
      </div>
    );
  }

  return (
    <div className="space-y-4 max-w-5xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600 max-w-2xl">
          Money each fleet prepaid Roam for fuel, minus fuel on its Roam cards and the monthly card charge.
        </p>
        <div className="flex gap-2">
          <button type="button" onClick={() => void load()} disabled={loading} className={btnSecondary}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Refresh
          </button>
          <button type="button" onClick={() => setTopupFor('')} className={btnPrimary}>
            <Plus className="h-4 w-4" /> Record a top-up
          </button>
        </div>
      </div>

      <section className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        {loading && !fleets.length ? (
          <p className="flex items-center gap-2 p-4 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading fleets…
          </p>
        ) : error ? (
          <div className="flex flex-wrap items-center justify-between gap-3 bg-rose-50 p-4 text-sm text-rose-800">
            <span>Fleet balances didn't load: {error}</span>
            <button type="button" onClick={() => void load()} className={btnSecondary}>
              Retry
            </button>
          </div>
        ) : !sorted.length ? (
          <p className="p-4 text-sm text-slate-500">
            No fleet has a top-up or card use on a monthly statement yet.
          </p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-slate-500">
              <tr>
                <th className="px-3 py-2">Fleet</th>
                <th className="px-3 py-2 text-right">Cards</th>
                <th className="px-3 py-2 text-right">Prepaid</th>
                <th className="px-3 py-2 text-right">Fuel used</th>
                <th className="px-3 py-2 text-right">Card charges</th>
                <th className="px-3 py-2 text-right">Balance left</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {sorted.map((f) => (
                <tr key={f.organizationId} className="border-t border-slate-100">
                  <td className="px-3 py-3 font-medium">{orgName(f.organizationId)}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{f.cards.length}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{jmd(f.prepaid)}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{jmd(f.fuel)}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{jmd(f.cardCharges)}</td>
                  <td className="px-3 py-3 text-right tabular-nums">
                    <BalanceText value={f.balance} />
                  </td>
                  <td className="px-3 py-3 text-right">
                    <button type="button" onClick={() => setOpenOrgId(f.organizationId)} className={btnSecondary}>
                      Open
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {dialogs}
    </div>
  );
}

/** orgId null = closed; '' = open with a fleet picker. */
function TopupDialog({
  orgId,
  orgs,
  onClose,
  onSaved,
}: {
  orgId: string | null;
  orgs: Org[];
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const [fleet, setFleet] = useState('');
  const [date, setDate] = useState(today);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState(METHODS[0]);
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (orgId === null) return;
    setFleet(orgId);
    setDate(new Date().toISOString().slice(0, 10));
    setAmount('');
    setMethod(METHODS[0]);
    setReference('');
    setNote('');
  }, [orgId]);

  const value = Number(amount);
  const canSave = !!fleet && /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(value) && value > 0 && !saving;

  const save = async () => {
    setSaving(true);
    try {
      const saved = await fleetCustomerOpsApi.recordFleetTopup({ organizationId: fleet, date, amount: value, method, reference, note });
      toast.success(
        saved.linked
          ? `This top-up was already saved on ${saved.date}, so it was not added again.`
          : `Top-up of ${jmd(value)} recorded`,
      );
      await onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not record the top-up');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AlertDialog open={orgId !== null} onOpenChange={(o) => !o && !saving && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Record a top-up</AlertDialogTitle>
          <AlertDialogDescription>Money a fleet paid Roam ahead for fuel.</AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-3">
          <label className="block text-xs text-slate-600">
            Fleet
            <select value={fleet} onChange={(e) => setFleet(e.target.value)} className={input} disabled={!!orgId}>
              <option value="">Pick a fleet</option>
              {orgs.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs text-slate-600">
              Date paid
              <input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} className={input} />
            </label>
            <label className="block text-xs text-slate-600">
              Amount (J$)
              <input
                type="number"
                min={0}
                step="0.01"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className={input}
              />
            </label>
          </div>
          <label className="block text-xs text-slate-600">
            How they paid
            <select value={method} onChange={(e) => setMethod(e.target.value)} className={input}>
              {METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs text-slate-600">
            Reference (optional)
            <input value={reference} onChange={(e) => setReference(e.target.value)} className={input} maxLength={120} />
          </label>
          <label className="block text-xs text-slate-600">
            Note (optional)
            <input value={note} onChange={(e) => setNote(e.target.value)} className={input} maxLength={500} />
          </label>
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={saving}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={!canSave}
            onClick={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            {saving ? 'Saving…' : 'Record top-up'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function ReverseDialog({
  topup,
  onClose,
  onSaved,
}: {
  topup: FleetFuelTopup | null;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setReason('');
  }, [topup?.id]);

  const save = async () => {
    if (!topup) return;
    setSaving(true);
    try {
      await fleetCustomerOpsApi.reverseFleetTopup(topup.id, reason.trim());
      toast.success('Top-up reversed');
      await onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not reverse the top-up');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AlertDialog open={!!topup} onOpenChange={(o) => !o && !saving && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Reverse this top-up?</AlertDialogTitle>
          <AlertDialogDescription>
            {topup ? `${jmd(topup.amount)} on ${topup.date}.` : ''} It stays on the list, crossed out, and no longer counts
            toward the balance.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <label className="block text-xs text-slate-600">
          Why?
          <input value={reason} onChange={(e) => setReason(e.target.value)} className={input} maxLength={500} />
        </label>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={saving}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={!reason.trim() || saving}
            onClick={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            {saving ? 'Reversing…' : 'Reverse top-up'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
