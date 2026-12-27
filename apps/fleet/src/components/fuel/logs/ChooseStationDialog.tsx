import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Fuel, Loader2, Search } from 'lucide-react';
import { toast } from 'sonner';
import type { FuelEntry } from '../../../types/fuel';
import type { StationProfile } from '../../../types/station';
import { fuelService } from '../../../services/fuelService';
import { cardStationName, findStations, stationChoice } from '../../../utils/chooseStation';
import { btn, inputCls, MoneyPopup } from '../../money/moneyLook';
import { Skeleton } from '../../ui/skeleton';
import { cn } from '../../ui/utils';

const SHOWN = 40;

/** Staff say which Roam station a gas card fill was at, when JAA's name for it isn't one Roam knows. */
export function ChooseStationDialog({ entry, onClose, onDone }: { entry: FuelEntry | null; onClose: () => void; onDone: () => void | Promise<void> }) {
  const [stations, setStations] = useState<StationProfile[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const entryId = entry?.id;

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const all = (await fuelService.getAllStations()) as StationProfile[];
      setStations((all || []).filter((s) => !s.status || s.status === 'verified'));
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    if (!entryId) return;
    setQuery('');
    setError(null);
    setPicked(String(entry?.matchedStationId || (entry?.metadata as { matchedStationId?: string } | undefined)?.matchedStationId || ''));
    void load();
    // Only when another fill opens: a refresh behind the window keeps what was picked.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entryId, load]);

  const cardName = entry ? cardStationName(entry) : '';
  const before = String(entry?.matchedStationId || (entry?.metadata as { matchedStationId?: string } | undefined)?.matchedStationId || '');
  const found = useMemo(() => findStations(stations || [], query, cardName), [stations, query, cardName]);
  const chosen = stations?.find((s) => s.id === picked);

  const save = async () => {
    if (!entry || !chosen) return;
    setSaving(true);
    setError(null);
    try {
      const { remembered } = await fuelService.chooseFillStation({ entryId: entry.id, stationId: chosen.id });
      toast.success(remembered ? 'Station saved. Roam will know this name next time.' : 'Station saved.');
      onClose();
      await onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The station didn't save. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <MoneyPopup
      open={!!entry}
      onOpenChange={(open) => { if (!open && !saving) onClose(); }}
      title={entry && stationChoice(entry) === 'change' ? 'Change station' : 'Choose station'}
      description={cardName ? `On the card: ${cardName}` : undefined}
      footer={
        <button type="button" className={cn(btn.primary, 'w-full')} disabled={!chosen || saving || chosen.id === before} onClick={() => void save()} data-testid="choose-station-save">
          {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
          {saving ? 'Saving…' : 'Save station'}
        </button>
      }
    >
      <div className="space-y-3" data-testid="choose-station">
        <label className="relative block">
          <span className="sr-only">Search stations</span>
          <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#64748b]" aria-hidden />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, street or parish" className={cn(inputCls, 'pl-12 max-md:text-[16px]')} data-testid="choose-station-search" />
        </label>
        {error ? <p role="alert" className="rounded-[14px] bg-[#fff1f2] p-3 text-[14px] font-medium text-[#be123c]">{error}</p> : null}
        {failed && !stations ? (
          <div className="py-6 text-center">
            <p className="mb-3 text-[15px] text-[#475569] dark:text-slate-300">The stations didn’t load.</p>
            <button type="button" className={btn.secondary} onClick={() => void load()}>Try again</button>
          </div>
        ) : !stations ? (
          <div className="space-y-2" aria-busy="true">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-16 w-full rounded-[14px]" />)}</div>
        ) : found.length === 0 ? (
          <p className="py-6 text-center text-[15px] text-[#475569] dark:text-slate-300">No station found. If it’s new, add it in Dominion first.</p>
        ) : (
          <div role="radiogroup" aria-label="Stations" className="max-h-[46dvh] space-y-2 overflow-y-auto p-1">
            {found.slice(0, SHOWN).map((s) => {
              const on = s.id === picked;
              return (
                <button
                  key={s.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setPicked(s.id)}
                  className={cn('flex min-h-[60px] w-full items-center gap-3 rounded-[14px] px-3 py-2 text-left ring-1 dark:ring-slate-700', on ? 'bg-[#eef2ff] ring-2 ring-[#4f46e5] dark:bg-indigo-950/50 dark:ring-indigo-400' : 'bg-white ring-[#e9ecf5] hover:bg-[#f8f9ff] dark:bg-slate-900')}
                >
                  <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-full', on ? 'bg-gradient-to-br from-indigo-600 to-sky-500 text-white' : 'bg-indigo-50 text-indigo-600 dark:bg-slate-800 dark:text-indigo-300')}>
                    {on ? <Check className="h-5 w-5" aria-hidden /> : <Fuel className="h-5 w-5" aria-hidden />}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[15px] font-semibold text-[#0b1026] dark:text-slate-50">{s.name}</span>
                    <span className="block text-[13px] text-[#475569] dark:text-slate-300">{[s.address, s.parish].filter(Boolean).join(', ') || 'No address'}</span>
                  </span>
                </button>
              );
            })}
            {found.length > SHOWN ? <p className="py-2 text-center text-[13px] text-[#475569] dark:text-slate-300">{found.length - SHOWN} more. Search to find them.</p> : null}
          </div>
        )}
      </div>
    </MoneyPopup>
  );
}
