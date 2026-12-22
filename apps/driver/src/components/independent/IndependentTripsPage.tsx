import React, { useMemo, useState } from 'react';
import { CalendarDays, Route, Search, X } from 'lucide-react';
import type { RideRequestRow } from '@roam/types/rides';
import { useSavedTrips } from '../../hooks/useIndependentTrips';
import { hasFigures, SavedCopyNote } from '../offline/SavedCopyNote';
import { useNeedsSignal } from '../offline/NeedsSignal';
import { useRideDispatchContext } from '../../contexts/RideDispatchContext';
import { useSignalStatus } from '../../services/offline/signal';
import { TripDetailsSheet } from '../trips/TripDetailsSheet';
import { TripHistoryCard } from '../trips/TripHistoryCard';
import { TripDateSheet, presetRange, rangeLabel, type TripRange } from '../trips/TripDateSheet';
import { tripWhen } from '../trips/tripDetailsUtils';
import { BarIcon, Screen } from '../frame/Screen';
import { CockpitEmpty, CockpitError, CockpitLoadingRows, CockpitLoadingWord, CockpitNoMatch } from '../cockpit/CockpitState';

const PAGE = 20;

/** Stitch section 02 screens 1–2: Trips route read-out, search + date dial, newest first. */
export function IndependentTripsPage() {
  const { resumeCashSettlement } = useRideDispatchContext();
  // Driver offline L2 (plan G2-05): the last 8 weeks (max 100) of trips are one saved block;
  // search and the date filter work on that list on the phone, signal or not.
  const block = useSavedTrips();
  const needsSignal = useNeedsSignal();
  const signal = useSignalStatus();
  const trips = useMemo(() => block.data?.trips ?? [], [block.data]);
  const total = block.data?.total ?? 0;
  const loading = block.state === 'loading';
  const hasList = hasFigures(block);
  const [searchTerm, setSearchTerm] = useState('');
  const [range, setRange] = useState<TripRange>(() => presetRange('last30'));
  const [dateOpen, setDateOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const [selectedTrip, setSelectedTrip] = useState<RideRequestRow | null>(null);

  const isDefaultRange = range?.preset === 'last30';
  const filtered = searchTerm.trim() !== '' || !isDefaultRange;

  const filteredTrips = useMemo(() => {
    let out = trips;
    // A preset ("Last 30 days") is worked out now, not when the page opened: a trip after midnight still shows.
    const r = range?.preset ? presetRange(range.preset) : range;
    if (r) {
      out = out.filter((t) => {
        const d = tripWhen(t);
        return d >= r.from && d <= r.to;
      });
    }
    const q = searchTerm.trim().toLowerCase();
    if (q) {
      out = out.filter(
        (t) =>
          (t.pickup_address ?? '').toLowerCase().includes(q) ||
          (t.dropoff_address ?? '').toLowerCase().includes(q) ||
          t.status.toLowerCase().replace(/_/g, ' ').includes(q),
      );
    }
    return out;
  }, [searchTerm, range, trips]);

  const clearFilters = () => {
    setSearchTerm('');
    setSearchOpen(false);
    setRange(presetRange('last30'));
    setShown(PAGE);
  };

  const failed = block.state === 'none' && block.refreshFailed && signal !== 'offline';

  return (
    <Screen
      title="Trips"
      actions={
        <>
          <BarIcon
            label={searchOpen ? 'Close search' : 'Search trips'}
            icon={Search}
            active={searchOpen}
            expanded={searchOpen}
            onClick={() => {
              if (searchOpen) {
                setSearchTerm('');
                setShown(PAGE);
              }
              setSearchOpen((o) => !o);
            }}
          />
          <BarIcon label="Filter by date" icon={CalendarDays} active={!isDefaultRange} onClick={() => setDateOpen(true)} />
        </>
      }
      fixed={
        <>
          {searchOpen ? (
            <label className="relative block">
              <span className="sr-only">Pickup or drop-off</span>
              <Search className="pointer-events-none absolute left-4 top-1/2 z-10 h-5 w-5 -translate-y-1/2 ck-muted" aria-hidden />
              <input
                type="search"
                autoFocus
                placeholder="Pickup or drop-off"
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setShown(PAGE);
                }}
                className="ck-glass h-12 w-full rounded-xl pl-12 pr-12 text-[16px] ck-text outline-none placeholder:text-[var(--ck-helper)] focus:border-[var(--ck-mint)] [&::-webkit-search-cancel-button]:hidden"
              />
              {searchTerm ? (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => {
                    setSearchTerm('');
                    setShown(PAGE);
                  }}
                  className="absolute right-0 top-0 flex h-12 w-12 items-center justify-center ck-muted"
                >
                  <X className="h-5 w-5" aria-hidden />
                </button>
              ) : null}
            </label>
          ) : null}
          <div className="flex min-h-5 items-center px-1">
            {loading ? <CockpitLoadingWord label="Loading your trips…" /> : <span className="text-[14px] ck-muted">{rangeLabel(range)}</span>}
          </div>
        </>
      }
    >
      {/* When the list failed to load, the page shows one message with one Try again. */}
      {failed ? null : <SavedCopyNote blocks={[block]} />}

      {loading ? (
        <CockpitLoadingRows rows={4} />
      ) : failed ? (
        <CockpitError title="Couldn't load your trips" onRetry={() => void block.refresh()} retrying={block.refreshing} />
      ) : !hasList ? null : trips.length === 0 ? (
        <CockpitEmpty title="No trips yet" icon={Route} />
      ) : filteredTrips.length === 0 ? (
        filtered ? (
          <CockpitNoMatch title="No trips match your search" onClear={clearFilters} />
        ) : (
          <CockpitEmpty
            title="No trips in the last 30 days"
            icon={Route}
            action={{ label: 'All saved trips', onClick: () => setRange(null) }}
          />
        )
      ) : (
        <>
          <div className="relative flex flex-col gap-3">
            <span className="absolute bottom-8 left-[11px] top-8 w-0.5 bg-[var(--ck-track)]" aria-hidden />
            {filteredTrips.slice(0, shown).map((trip) => (
              <TripHistoryCard
                key={trip.id}
                trip={trip}
                onClick={() => {
                  // Collecting cash needs signal; offline the trip opens read-only instead.
                  if (trip.status === 'awaiting_cash_settlement' && !needsSignal) {
                    void resumeCashSettlement(trip.id);
                    return;
                  }
                  setSelectedTrip(trip);
                }}
              />
            ))}
          </div>
          {filteredTrips.length > shown ? (
            <button type="button" className="ck-btn ck-btn-secondary w-full" onClick={() => setShown((n) => n + PAGE)}>
              Show more
            </button>
          ) : (
            <p className="py-4 text-center text-[13px] ck-helper">
              {total > trips.length ? 'Your phone keeps the last 8 weeks' : 'No older trips'}
            </p>
          )}
        </>
      )}

      <TripDateSheet
        open={dateOpen}
        onOpenChange={setDateOpen}
        value={range}
        onApply={(r) => {
          setRange(r);
          setShown(PAGE);
        }}
      />

      <TripDetailsSheet
        trip={selectedTrip}
        open={!!selectedTrip}
        onOpenChange={(open) => !open && setSelectedTrip(null)}
        onCollectCash={resumeCashSettlement}
        needsSignal={needsSignal}
      />
    </Screen>
  );
}
