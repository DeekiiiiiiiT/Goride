/**
 * Owed to owner — Company paid fuel the owner paid with their own money.
 * Running total (last two years), tick fills, Mark paid back.
 * Paying back is not a new expense: the fuel was already counted.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Loader2, RefreshCw, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Checkbox } from '../ui/checkbox';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog';
import { formatMoney } from './money';
import {
  fetchOwedToOwner,
  markOwedToOwnerRepaid,
  pruneSelection,
  repaidMessage,
  selectedOwedTotal,
  type OwedToOwnerResponse,
} from './owedToOwner';

function formatDay(ymd: string): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return ymd || '—';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export function OwedToOwnerCard() {
  const [data, setData] = useState<OwedToOwnerResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchOwedToOwner();
      setData(res);
      setSelected((prev) => pruneSelection(res.rows, prev));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load what is owed to the owner');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const rows = data?.rows ?? [];
  const allTicked = rows.length > 0 && selected.size === rows.length;
  const pickedTotal = useMemo(() => selectedOwedTotal(rows, selected), [rows, selected]);

  const toggle = (id: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const toggleAll = (on: boolean) => setSelected(on ? new Set(rows.map((r) => r.id)) : new Set());

  const markPaidBack = async () => {
    const ids = [...selected];
    if (!ids.length) return;
    setSaving(true);
    try {
      const res = await markOwedToOwnerRepaid(ids);
      const msg = repaidMessage(res, formatMoney);
      if (res.refused.length) toast.warning(msg);
      else toast.success(msg);
      setSelected(new Set());
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not mark these fills paid back');
    } finally {
      setSaving(false);
      setConfirmOpen(false);
    }
  };

  return (
    <Card className="border-slate-200 dark:border-slate-800 rounded-md">
      <CardHeader className="border-b border-slate-100 dark:border-slate-800 py-3 flex flex-row items-center justify-between gap-2 space-y-0">
        <CardTitle className="text-sm font-semibold flex items-center gap-2">
          <Wallet className="h-4 w-4 text-slate-500" aria-hidden />
          Owed to owner
        </CardTitle>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="min-h-11 min-w-11"
          onClick={() => void load()}
          disabled={loading || saving}
          aria-label="Refresh owed to owner"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
        </Button>
      </CardHeader>
      <CardContent className="pt-4 space-y-4 text-sm">
        {loading && !data ? (
          <div className="flex items-center gap-2 text-slate-500 py-8 justify-center" role="status">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading…
          </div>
        ) : error ? (
          <div className="space-y-2 py-4">
            <div className="flex items-start gap-2 text-rose-700 dark:text-rose-400">
              <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => void load()}>
              Try again
            </Button>
          </div>
        ) : (
          <>
            <div className="flex items-end justify-between gap-4">
              <div>
                <div className="text-slate-500">Company owes the owner</div>
                <div className="text-2xl font-semibold tabular-nums">{formatMoney(data?.total ?? 0)}</div>
              </div>
              <div className="text-right text-slate-500">
                {data?.count ?? 0} fill{(data?.count ?? 0) === 1 ? '' : 's'}
              </div>
            </div>
            <p className="text-xs text-slate-500">
              Fuel paid with the owner&apos;s own money (Company paid → Owner&apos;s own money). Paying it back
              does not add a new expense — the fuel is already counted.
            </p>

            {rows.length === 0 ? (
              <div className="rounded-md border border-dashed border-slate-200 dark:border-slate-700 py-8 text-center text-slate-500">
                Nothing owed to the owner
              </div>
            ) : (
              <>
                <div className="rounded-md border border-slate-200 dark:border-slate-800 overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 dark:bg-slate-900 text-slate-500">
                      <tr>
                        <th className="w-12 px-2 py-2 text-left">
                          <label className="flex h-11 w-11 items-center justify-center cursor-pointer">
                            <Checkbox
                              checked={allTicked}
                              onCheckedChange={(v) => toggleAll(v === true)}
                              aria-label="Tick all fills"
                            />
                          </label>
                        </th>
                        <th className="px-2 py-2 text-left font-medium">Date</th>
                        <th className="px-2 py-2 text-left font-medium">Car</th>
                        <th className="px-2 py-2 text-left font-medium">Station</th>
                        <th className="px-2 py-2 text-right font-medium">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.id} className="border-t border-slate-100 dark:border-slate-800">
                          <td className="px-2 py-1">
                            <label className="flex h-11 w-11 items-center justify-center cursor-pointer">
                              <Checkbox
                                checked={selected.has(r.id)}
                                onCheckedChange={(v) => toggle(r.id, v === true)}
                                aria-label={`Tick fill on ${formatDay(r.date)}`}
                              />
                            </label>
                          </td>
                          <td className="px-2 py-1 whitespace-nowrap">{formatDay(r.date)}</td>
                          <td className="px-2 py-1 whitespace-nowrap">{r.plate || '—'}</td>
                          <td className="px-2 py-1">{r.location || '—'}</td>
                          <td className="px-2 py-1 text-right tabular-nums">{formatMoney(r.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {data?.truncated && (
                  <p className="text-xs text-amber-700">Showing the first 1,000 fills only.</p>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-slate-500">
                    {selected.size
                      ? `${selected.size} ticked · ${formatMoney(pickedTotal)}`
                      : 'Tick the fills you paid back'}
                  </span>
                  <Button
                    type="button"
                    className="min-h-11 bg-indigo-600 text-white hover:bg-indigo-700"
                    disabled={selected.size === 0 || saving}
                    onClick={() => setConfirmOpen(true)}
                  >
                    {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                    Mark paid back
                  </Button>
                </div>
              </>
            )}
          </>
        )}
      </CardContent>

      <AlertDialog open={confirmOpen} onOpenChange={(open) => !saving && setConfirmOpen(open)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Mark {formatMoney(pickedTotal)} paid back?</AlertDialogTitle>
            <AlertDialogDescription>
              {selected.size} fill{selected.size === 1 ? '' : 's'} will come off what the company owes the owner.
              This does not add a new expense.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11" disabled={saving}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              className="min-h-11 bg-indigo-600 text-white hover:bg-indigo-700"
              disabled={saving}
              onClick={(e) => {
                e.preventDefault();
                void markPaidBack();
              }}
            >
              {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Mark paid back
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
