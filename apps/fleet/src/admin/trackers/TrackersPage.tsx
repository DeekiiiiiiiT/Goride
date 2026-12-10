/**
 * Roam Fleet Admin → Trackers (Stitch docs/stitch/fleet-admin-revamp/trackers).
 * Every tracker in every company: count tiles, search, filters, list; Add / Move / Put on a car / Take off / Connect.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
import { PlateBox, StateChip } from './trackersUi';
import {
  Button,
  CompanyAvatar,
  EmptyState,
  ErrorState,
  FilterPills,
  Icon,
  IconCircle,
  LoadingRows,
  PageHeader,
  SearchBox,
  StatTile,
  type Tone,
} from '../revamp/ui';

type Filter = 'all' | 'online' | 'last_seen' | 'offline' | 'not_on_car';

const TILES: Array<{ key: Exclude<Filter, 'all'>; label: string; tone: Tone; icon: string; count: (c: TrackersRead['counts']) => number }> = [
  { key: 'online', label: 'Online', tone: 'emerald', icon: 'sensors', count: (c) => c.online },
  { key: 'last_seen', label: 'Last seen', tone: 'amber', icon: 'schedule', count: (c) => c.lastSeen },
  { key: 'offline', label: 'Offline', tone: 'rose', icon: 'portable_wifi_off', count: (c) => c.offline },
  { key: 'not_on_car', label: 'Not on a car', tone: 'indigo', icon: 'inventory_2', count: (c) => c.notOnCar },
];
const CHIPS: Array<{ id: Filter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'online', label: 'Online' },
  { id: 'last_seen', label: 'Last seen' },
  { id: 'offline', label: 'Offline' },
  { id: 'not_on_car', label: 'Not on a car' },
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
        (!q || [r.trackerId, r.name, r.plate, r.company, r.car].some((v) => String(v ?? '').toLowerCase().includes(q))),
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

  const addButton = canEdit ? (
    <Button kind="primary" icon="add" disabled={loading || !serverUp} onClick={() => setForm({ mode: 'add' })}>
      Add tracker
    </Button>
  ) : null;

  return (
    <div>
      <PageHeader
        title="Trackers"
        subtitle="Every tracker in every company."
        actions={
          addButton ??
          (data ? <p className="text-[14px] text-[#475569]">Your role can look at trackers but not change them.</p> : null)
        }
      />

      {error ? (
        <ErrorState title={`Couldn’t load trackers: ${error}`} onRetry={() => void load()} />
      ) : loading && !data ? (
        <LoadingRows rows={4} />
      ) : data && data.rows.length === 0 ? (
        <EmptyState
          icon="satellite_alt"
          title="No trackers yet."
          body="Add the first one and it shows here as soon as it reports."
          action={addButton ?? undefined}
        />
      ) : data ? (
        <>
          <section className="mb-8 grid grid-cols-4 gap-6">
            {TILES.map((t) => (
              <StatTile
                key={t.key}
                value={t.count(data.counts)}
                label={t.label}
                tone={t.tone}
                icon={t.icon}
                active={filter === t.key}
                onClick={() => setFilter(filter === t.key ? 'all' : t.key)}
              />
            ))}
          </section>

          <section className="mb-6 flex flex-wrap items-center justify-between gap-4">
            <SearchBox value={query} onChange={setQuery} placeholder="Search tracker ID, plate or company" className="max-w-[360px]" />
            <FilterPills<Filter> value={filter} onChange={setFilter} options={CHIPS} />
          </section>

          {!serverUp ? (
            <p className="mb-6 flex items-center gap-3 rounded-[16px] border border-[#fde68a] bg-[#fffbeb] px-5 py-4 text-[15px] text-[#92400e]">
              <Icon name="cloud_off" />
              {notSetUp
                ? 'Tracking isn’t set up yet. Showing the cars Roam knows about; Add and Move are off until it is.'
                : 'Can’t reach the tracking server. Showing the cars Roam knows about; Add and Move are off until it answers.'}
            </p>
          ) : null}

          <section className="fa-card overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[13px] font-semibold text-[#64748b]">
                  <th className="px-5 py-3">Tracker</th>
                  <th className="px-3 py-3">Type</th>
                  <th className="px-3 py-3">Company</th>
                  <th className="px-3 py-3">Car</th>
                  <th className="px-3 py-3">State</th>
                  <th className="px-3 py-3">Last report</th>
                  <th className="px-5 py-3">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="text-[14px]">
                {rows.map((r) => {
                  const onCar = r.vehicleId != null;
                  const busy = busyId === r.trackerId;
                  return (
                    <tr key={r.trackerId} className="border-b border-[#f1f5f9] last:border-0">
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          <IconCircle tone="teal" icon={r.kind === 'phone' ? 'smartphone' : 'router'} size={32} />
                          <div className="min-w-0">
                            <div className="fa-nums font-semibold text-[#0f172a]">{r.trackerId}</div>
                            {r.name ? <div className="text-[13px] text-[#64748b]">{r.name}</div> : null}
                          </div>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-4 text-[#475569]">{r.kind === 'phone' ? 'Phone app' : 'Hardware tracker'}</td>
                      <td className="px-3 py-4">
                        {onCar ? (
                          r.company ? (
                            <span className="flex items-center gap-2 font-semibold text-[#0f172a]">
                              <CompanyAvatar id={r.orgId ?? r.company} name={r.company} size={24} />
                              {r.company}
                            </span>
                          ) : (
                            '—'
                          )
                        ) : (
                          <span className="text-[#64748b]">—</span>
                        )}
                      </td>
                      <td className="px-3 py-4">
                        {onCar ? (
                          <div>
                            <PlateBox plate={r.plate ?? r.vehicleId!} />
                            {r.car ? <div className="mt-1 text-[13px] text-[#64748b]">{r.car}</div> : null}
                          </div>
                        ) : (
                          <span className="text-[#64748b]">—</span>
                        )}
                      </td>
                      <td className="px-3 py-4">
                        <StateChip state={!onCar && r.state !== 'cant_reach' ? 'not_on_car' : r.state} />
                      </td>
                      <td className="fa-nums whitespace-nowrap px-3 py-4 text-[#475569]">{lastReportLabel(r.lastReportAt)}</td>
                      <td className="px-5 py-4 text-right">
                        {canEdit ? (
                          <div className="inline-flex flex-wrap justify-end gap-2">
                            {!onCar ? (
                              <Button size="sm" className="whitespace-nowrap" disabled={!serverUp} onClick={() => setForm({ mode: 'put', row: r })}>
                                Put on a car
                              </Button>
                            ) : r.state === 'not_connected' ? (
                              <Button size="sm" kind="primary" className="whitespace-nowrap" disabled={busy} onClick={() => void connect(r)}>
                                {busy ? 'Connecting…' : 'Connect'}
                              </Button>
                            ) : (
                              <Button size="sm" className="whitespace-nowrap" disabled={!serverUp} onClick={() => setForm({ mode: 'move', row: r })}>
                                Move to another car
                              </Button>
                            )}
                            {onCar ? (
                              <Button size="sm" kind="danger" className="whitespace-nowrap" onClick={() => setTakeOff(r)}>
                                Take off car
                              </Button>
                            ) : null}
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-6 py-12 text-center text-[15px] text-[#64748b]">
                      No trackers match.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </section>
          <p className="mt-4 text-[13px] text-[#64748b]">
            Trackers send to <span className="font-semibold text-[#0f172a]">track.roamfleet.co</span>. A tracker shows Online when it
            reported in the last 10 minutes.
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
