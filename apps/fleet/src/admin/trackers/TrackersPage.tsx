/**
 * Roam Fleet Admin → Trackers (Stitch "roam_fleet_admin_trackers", plan docs/roam-tracking-trackers-screen-plan.md).
 * Every tracker in every company: count tiles, search, filters, list; Add / Move / Put on a car / Take off / Connect.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Search, SatelliteDish } from 'lucide-react';
import { toast } from 'sonner';
import {
  connectTracker,
  fetchTrackers,
  lastReportLabel,
  takeOffTracker,
  type TrackerRow,
  type TrackersRead,
} from './trackersService';
import { TrackerFormDialog, type TrackerFormMode } from './TrackerFormDialog';
import { TakeOffDialog } from './TakeOffDialog';
import { btnSecondary, PlateBox, StateChip } from './trackersUi';

type Filter = 'all' | 'online' | 'last_seen' | 'offline' | 'not_on_car';

const btnPrimary =
  'inline-flex min-h-11 items-center justify-center gap-1 whitespace-nowrap rounded-xl bg-[#ffffff] px-4 text-sm font-medium text-[#2d3133] transition-colors hover:bg-[#e0e3e5] disabled:cursor-not-allowed disabled:opacity-40';
const TILES: Array<{ key: Exclude<Filter, 'all'>; label: string; bar: string; count: (c: TrackersRead['counts']) => number }> = [
  { key: 'online', label: 'Online', bar: 'bg-[#45dfa4]', count: (c) => c.online },
  { key: 'last_seen', label: 'Last seen', bar: 'bg-[#fbbf24]', count: (c) => c.lastSeen },
  { key: 'offline', label: 'Offline', bar: 'bg-[#ffb4ab]', count: (c) => c.offline },
  { key: 'not_on_car', label: 'Not on a car', bar: 'bg-[#c4c7c9]', count: (c) => c.notOnCar },
];
const CHIPS: Array<{ key: Filter; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'online', label: 'Online' },
  { key: 'last_seen', label: 'Last seen' },
  { key: 'offline', label: 'Offline' },
  { key: 'not_on_car', label: 'Not on a car' },
];

function matchesFilter(r: TrackerRow, f: Filter): boolean {
  if (f === 'all') return true;
  if (f === 'not_on_car') return r.vehicleId == null;
  return r.state === f;
}

export function TrackersPage({ accessToken }: { accessToken: string }) {
  const [data, setData] = useState<TrackersRead | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [form, setForm] = useState<{ mode: TrackerFormMode; row?: TrackerRow } | null>(null);
  const [takeOff, setTakeOff] = useState<TrackerRow | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await fetchTrackers(accessToken));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The server isn’t answering right now.');
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    void load();
  }, [load]);

  const serverUp = data?.trackingServerUp !== false;
  const notSetUp = data?.trackingNotSetUp === true;
  const canEdit = data?.canEdit !== false;
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.rows ?? []).filter(
      (r) =>
        matchesFilter(r, filter) &&
        (!q ||
          [r.trackerId, r.name, r.plate, r.company, r.car].some((v) => String(v ?? '').toLowerCase().includes(q))),
    );
  }, [data, filter, query]);

  const connect = async (r: TrackerRow) => {
    setBusyId(r.trackerId);
    try {
      await connectTracker(accessToken, r.trackerId, r.kind);
      toast.success(`Tracker ${r.trackerId} connected`);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not connect the tracker');
    } finally {
      setBusyId(null);
    }
  };

  const doTakeOff = async (r: TrackerRow) => {
    await takeOffTracker(accessToken, r.trackerId);
    toast.success(`Tracker ${r.trackerId} taken off ${r.plate ?? 'the car'}`);
    setTakeOff(null);
    await load();
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-8 text-[#dae2fd]">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-semibold leading-9 tracking-[-0.02em] text-white">Trackers</h1>
          <p className="mt-1 text-sm text-[#c4c7c9]">Every tracker in every company.</p>
        </div>
        {canEdit ? (
          <button type="button" className={btnPrimary} disabled={loading || !serverUp} onClick={() => setForm({ mode: 'add' })}>
            + Add tracker
          </button>
        ) : data ? (
          <p className="text-sm text-[#c4c7c9]">Your role can look at trackers but not change them.</p>
        ) : null}
      </header>

      {error ? (
        <section className="space-y-4 rounded-xl border border-[#444749] bg-[#131b2e] p-6">
          <p className="rounded-xl border border-[#93000a] bg-[#5c0010] px-4 py-3 text-sm text-[#ffb4ab]">
            Couldn’t load trackers: {error}
          </p>
          <button type="button" className={btnSecondary} onClick={() => void load()}>
            Try again
          </button>
        </section>
      ) : loading && !data ? (
        <section className="space-y-3 rounded-xl border border-[#444749] bg-[#131b2e] p-6" aria-busy>
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-14 animate-pulse rounded-lg bg-[#222a3d]" />
          ))}
          <p className="pt-2 text-xs text-[#c4c7c9]">Loading trackers…</p>
        </section>
      ) : data && data.rows.length === 0 ? (
        <section className="flex flex-col items-center gap-3 rounded-xl border border-[#444749] bg-[#131b2e] px-6 py-12 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#222a3d] text-[#c4c7c9]">
            <SatelliteDish className="h-5 w-5" />
          </span>
          <p className="text-lg font-semibold text-white">No trackers yet.</p>
          <p className="text-sm text-[#c4c7c9]">Add the first one and it shows here as soon as it reports.</p>
          {canEdit ? (
            <button type="button" className={btnPrimary} disabled={!serverUp} onClick={() => setForm({ mode: 'add' })}>
              + Add tracker
            </button>
          ) : null}
        </section>
      ) : data ? (
        <>
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {TILES.map((t) => (
              <button
                key={t.key}
                type="button"
                aria-pressed={filter === t.key}
                onClick={() => setFilter(filter === t.key ? 'all' : t.key)}
                className={`relative overflow-hidden rounded-xl border bg-[#131b2e] p-6 text-left transition-colors hover:bg-[#171f33] ${
                  filter === t.key ? 'border-[#c4c7c9]' : 'border-[#444749]'
                }`}
              >
                <span className={`absolute inset-y-0 left-0 w-1 ${t.bar}`} />
                <div className="text-[28px] font-semibold leading-9 tabular-nums text-white">{t.count(data.counts)}</div>
                <div className="mt-1 text-sm text-[#c4c7c9]">{t.label}</div>
              </button>
            ))}
          </section>

          <section className="overflow-hidden rounded-xl border border-[#444749] bg-[#131b2e]">
            <div className="flex flex-col justify-between gap-4 border-b border-[#444749] p-6 lg:flex-row lg:items-center">
              <label className="relative max-w-md flex-1">
                <span className="sr-only">Search trackers</span>
                <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#c4c7c9]" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search tracker ID, plate or company"
                  className="h-12 w-full rounded-xl border border-[#444749] bg-[#060e20] pl-11 pr-4 text-sm text-[#dae2fd] placeholder:text-[#c4c7c9] focus:border-[#ffffff] focus:outline-none"
                />
              </label>
              <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter trackers">
                {CHIPS.map((c) => (
                  <button
                    key={c.key}
                    type="button"
                    aria-pressed={filter === c.key}
                    onClick={() => setFilter(c.key)}
                    className={`min-h-11 rounded-full px-4 text-xs font-medium transition-colors ${
                      filter === c.key
                        ? 'bg-[#ffffff] text-[#2d3133]'
                        : 'border border-[#444749] text-[#c4c7c9] hover:text-white'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>

            {!serverUp ? (
              <p className="mx-6 mt-6 rounded-xl border border-[#444749] bg-[#2d3449] px-4 py-3 text-sm text-[#dae2fd]">
                {notSetUp
                  ? 'Tracking isn’t set up yet. Showing the cars Roam knows about; Add and Move are off until it is.'
                  : 'Can’t reach the tracking server. Showing the cars Roam knows about; Add and Move are off until it answers.'}
              </p>
            ) : null}

            <div className="overflow-x-auto">
              <table className="w-full min-w-[1120px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-[#444749] text-xs font-medium text-[#c4c7c9]">
                    <th className="px-6 py-2">Tracker</th>
                    <th className="px-4 py-2">Type</th>
                    <th className="px-4 py-2">Company</th>
                    <th className="px-4 py-2">Car</th>
                    <th className="px-4 py-2">State</th>
                    <th className="px-4 py-2">Last report</th>
                    <th className="px-6 py-2">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#444749] text-sm">
                  {rows.map((r) => {
                    const onCar = r.vehicleId != null;
                    const busy = busyId === r.trackerId;
                    return (
                      <tr key={r.trackerId} className="h-[72px] transition-colors hover:bg-[#171f33]">
                        <td className="px-6 py-2">
                          <div className="tabular-nums text-white">{r.trackerId}</div>
                          {r.name ? <div className="text-xs text-[#c4c7c9]">{r.name}</div> : null}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2">{r.kind === 'phone' ? 'Phone app' : 'Hardware tracker'}</td>
                        <td className={`px-4 py-2 ${onCar ? '' : 'text-[#c4c7c9]'}`}>{onCar ? r.company ?? '—' : 'Not on a car'}</td>
                        <td className="px-4 py-2">
                          {onCar ? (
                            <div className="flex items-center gap-2">
                              <PlateBox plate={r.plate ?? r.vehicleId!} />
                              <span className="text-[#c4c7c9]">{r.car}</span>
                            </div>
                          ) : (
                            <span className="text-[#c4c7c9]">—</span>
                          )}
                        </td>
                        <td className="px-4 py-2">
                          <StateChip state={!onCar && r.state !== 'cant_reach' ? 'not_on_car' : r.state} />
                        </td>
                        <td className="whitespace-nowrap px-4 py-2 tabular-nums text-[#c4c7c9]">{lastReportLabel(r.lastReportAt)}</td>
                        <td className="px-6 py-2 text-right">
                          {canEdit ? (
                          <div className="inline-flex items-center gap-2">
                            {!onCar ? (
                              <button type="button" className={btnSecondary} disabled={!serverUp} onClick={() => setForm({ mode: 'put', row: r })}>
                                Put on a car
                              </button>
                            ) : r.state === 'not_connected' ? (
                              <button type="button" className={btnSecondary} disabled={busy} onClick={() => void connect(r)}>
                                {busy ? 'Connecting…' : 'Connect'}
                              </button>
                            ) : (
                              <button type="button" className={btnSecondary} disabled={!serverUp} onClick={() => setForm({ mode: 'move', row: r })}>
                                Move to another car
                              </button>
                            )}
                            {onCar ? (
                              <button type="button" className={btnSecondary} onClick={() => setTakeOff(r)}>
                                Take off car
                              </button>
                            ) : null}
                          </div>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-6 py-10 text-center text-sm text-[#c4c7c9]">
                        No trackers match.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </section>
          <p className="text-xs text-[#c4c7c9]">
            Trackers send to track.roamfleet.co. A tracker shows Online when it reported in the last 10 minutes.
          </p>
        </>
      ) : null}

      {form ? (
        <TrackerFormDialog
          accessToken={accessToken}
          mode={form.mode}
          row={form.row}
          onClose={() => setForm(null)}
          onDone={async (msg) => {
            setForm(null);
            toast.success(msg);
            await load();
          }}
        />
      ) : null}
      {takeOff ? <TakeOffDialog row={takeOff} onCancel={() => setTakeOff(null)} onConfirm={() => doTakeOff(takeOff)} /> : null}
    </div>
  );
}
