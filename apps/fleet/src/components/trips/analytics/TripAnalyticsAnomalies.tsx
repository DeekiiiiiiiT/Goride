import { useState } from 'react';
import { api } from '../../../services/api';
import { Eye, MoreHorizontal, Settings, XCircle } from 'lucide-react';
import { usePermissions } from '../../../hooks/usePermissions';
import { formatJMD } from '../../../utils/formatJMD';
import { BarIcon, PhoneActions, usePhoneFrame } from '../../phone/PhoneFrame';
import { PhoneStats } from '../../phone/PhoneStats';
import { PhoneActionSheet } from '../../drivers/look/PhoneActionSheet';
import { MoneyPopup, btn, inputCls } from '../../money/moneyLook';
import { NumberRows, PhoneRows } from './phoneAnalytics';

const LABELS: Record<string, string> = {
  zero_fare: 'Zero fare',
  zero_km: 'Zero distance',
  long_distance: 'Very long',
  long_duration: 'Very long duration',
  speed: 'Too fast or too slow',
  fare_per_km: 'Fare per km too high',
  fare_outlier: 'Fare far above the usual',
  zero_distance: 'Zero distance',
  speed_high: 'Too fast',
  speed_low: 'Too slow',
  amount_floor: 'Fare above J$5,000',
  amount_p99: 'Fare above the platform’s usual high',
  missing_time: 'Time missing',
  missing_vehicle: 'Vehicle missing',
  gps_equal: 'Pickup and dropoff are the same pin',
  gps_vs_median: 'Distance far from the usual',
  duplicate: 'Possible duplicate',
};

type FeedRow = { tripId: string; rule: string; detail?: Record<string, unknown>; driverName?: string | null; date?: string | null; platform?: string | null; amount?: number | null; distanceKm?: number | null; durationMin?: number | null };

const ruleLabel = (rule: string) => LABELS[rule] || rule.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const dayLabel = (ymd?: string | null) => (ymd ? new Date(`${ymd.slice(0, 10)}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : '');

export function TripAnalyticsAnomalies({
  data,
  onOpen,
  onChanged,
  openingId,
}: {
  data?: {
    counts?: Record<string, number>;
    cards?: { rule: string; count: number }[];
    feed?: FeedRow[];
    thresholds?: Record<string, number>;
  };
  onOpen: (tripId: string) => void;
  onChanged: () => void;
  openingId?: string | null;
}) {
  const { can } = usePermissions();
  const canEdit = can('transactions.edit');
  const [reason, setReason] = useState('Checked, not a problem');
  const [error, setError] = useState('');
  const cards = data?.cards || Object.entries(data?.counts || {}).map(([rule, count]) => ({ rule, count: Number(count) }));
  const feed = data?.feed || [];

  async function review(tripId: string, rule: string, action: 'dismiss' | 'keep') {
    setError('');
    try {
      await api.reviewTripAnomaly({ tripId, rule, action, reason });
      onChanged();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the review');
      return false;
    }
  }

  const phone = usePhoneFrame() !== null;
  const [menuFor, setMenuFor] = useState<FeedRow | null>(null);
  const [dismissing, setDismissing] = useState<FeedRow | null>(null);
  const [limitsOpen, setLimitsOpen] = useState(false);
  const [reasonsOpen, setReasonsOpen] = useState(false);

  if (phone) {
    const most = [...cards].sort((a, b) => b.count - a.count);
    return (
      <>
        {canEdit ? (
          <PhoneActions order={4}>
            <BarIcon label="What counts as a problem" icon={Settings} onClick={() => setLimitsOpen(true)} />
          </PhoneActions>
        ) : null}
        {most.length ? (
          <PhoneStats
            items={[
              ...most.slice(0, 2).map((c) => ({ label: ruleLabel(c.rule), value: c.count.toLocaleString() })),
              ...(most.length > 2 ? [{ label: 'All reasons', value: String(most.length), tone: 'brand' as const, onClick: () => setReasonsOpen(true) }] : []),
            ]}
          />
        ) : null}
        <MoneyPopup open={reasonsOpen} onOpenChange={setReasonsOpen} title="All reasons">
          <NumberRows rows={most.map((c) => ({ label: ruleLabel(c.rule), value: c.count.toLocaleString() }))} />
        </MoneyPopup>
        <PhoneRows
          label="Trips to check"
          empty="Nothing to check."
          rows={feed.map((row) => ({
            id: `${row.tripId}-${row.rule}`,
            title: ruleLabel(row.rule),
            sub: [row.driverName, dayLabel(row.date), row.platform, row.distanceKm != null ? `${Number(row.distanceKm).toFixed(1)} km` : null, row.durationMin != null ? `${Math.round(Number(row.durationMin))} min` : null].filter(Boolean).join(' · '),
            value: openingId === row.tripId ? 'Opening…' : row.amount != null ? formatJMD(Number(row.amount), 2) : undefined,
            onOpen: () => onOpen(row.tripId),
            aside: canEdit ? (
              <button type="button" className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[#475569]" aria-label={`More actions for ${ruleLabel(row.rule)}`} onClick={() => setMenuFor(row)}>
                <MoreHorizontal className="h-5 w-5" aria-hidden />
              </button>
            ) : undefined,
          }))}
        />
        <PhoneActionSheet
          open={!!menuFor}
          onOpenChange={(open) => !open && setMenuFor(null)}
          title={menuFor ? ruleLabel(menuFor.rule) : 'Trip'}
          actions={
            menuFor
              ? [
                  { key: 'open', label: 'Open trip', icon: <Eye className="h-5 w-5" />, tint: 'bg-indigo-100 text-indigo-600', onSelect: () => onOpen(menuFor.tripId) },
                  { key: 'dismiss', label: 'Not a problem', icon: <XCircle className="h-5 w-5" />, onSelect: () => setDismissing(menuFor) },
                ]
              : []
          }
        />
        <MoneyPopup
          open={!!dismissing}
          onOpenChange={(open) => !open && setDismissing(null)}
          title="Not a problem?"
          footer={
            <>
              <button type="button" className={btn.secondary} onClick={() => setDismissing(null)}>Cancel</button>
              <button
                type="button"
                className={btn.primary}
                onClick={async () => {
                  if (dismissing && (await review(dismissing.tripId, dismissing.rule, 'dismiss'))) setDismissing(null);
                }}
              >
                Dismiss
              </button>
            </>
          }
        >
          <label className="block text-[15px] font-semibold text-slate-900">
            Reason
            <input className={`${inputCls} mt-1 w-full font-normal`} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          {error ? <p role="alert" className="mt-3 text-[15px] text-rose-700">{error}</p> : null}
        </MoneyPopup>
        <MoneyPopup open={limitsOpen} onOpenChange={setLimitsOpen} title="What counts as a problem">
          <AnomalySettings
            always
            thresholds={data?.thresholds}
            onSaved={() => {
              setLimitsOpen(false);
              onChanged();
            }}
          />
        </MoneyPopup>
      </>
    );
  }

  return (
    <section className="space-y-3">
      <h3 className="text-lg font-semibold text-slate-900">Anomalies</h3>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {cards.map((card) => (
          <div key={card.rule} className="rounded-xl border border-slate-200 bg-white p-3">
            <p className="text-sm text-slate-500">{LABELS[card.rule] || card.rule}</p>
            <p className="text-xl font-bold">{card.count}</p>
          </div>
        ))}
      </div>
      {error ? <p className="text-sm text-rose-700">{error}</p> : null}
      <div className="space-y-2">
        {feed.map((row) => (
          <div key={`${row.tripId}-${row.rule}`} className="rounded-xl border border-slate-200 bg-white p-3">
            <p className="font-medium">{LABELS[row.rule] || row.rule}</p>
            <p className="text-sm text-slate-500">{row.tripId}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className="min-h-11 rounded-lg bg-indigo-600 px-3 text-sm text-white" onClick={() => onOpen(row.tripId)} disabled={openingId === row.tripId}>
                {openingId === row.tripId ? 'Opening…' : 'Review'}
              </button>
              {canEdit ? (
                <button type="button" className="min-h-11 rounded-lg bg-slate-100 px-3 text-sm" onClick={() => review(row.tripId, row.rule, 'dismiss')}>Dismiss</button>
              ) : null}
            </div>
          </div>
        ))}
        {feed.length === 0 ? <p className="text-sm text-slate-500">No open anomalies for this filter.</p> : null}
      </div>
      {canEdit ? (
        <>
          <label className="block text-sm text-slate-600">
            Dismiss reason
            <input className="mt-1 min-h-11 w-full rounded-lg border px-3" value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <AnomalySettings thresholds={data?.thresholds} onSaved={onChanged} />
        </>
      ) : null}
    </section>
  );
}

function AnomalySettings({
  thresholds,
  onSaved,
  always = false,
}: {
  thresholds?: Record<string, number>;
  onSaved: () => void;
  /** Already in its own sheet: no button to open it. */
  always?: boolean;
}) {
  const [opened, setOpen] = useState(false);
  const open = always || opened;
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    fareFloor: thresholds?.fareFloor ?? 5000,
    farePerKmMax: thresholds?.farePerKmMax ?? 500,
    longDistanceKm: thresholds?.longDistanceKm ?? 100,
    longDurationMin: thresholds?.longDurationMin ?? 180,
    speedHigh: thresholds?.speedHigh ?? 120,
    speedLow: thresholds?.speedLow ?? 3,
  });

  async function save() {
    setError('');
    try {
      await api.saveTripAnalyticsSettings(form);
      setOpen(false);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save thresholds');
    }
  }

  return (
    <div>
      {always ? null : (
        <button type="button" className="min-h-11 text-sm text-indigo-700" onClick={() => setOpen((v) => !v)}>
          {open ? 'Hide thresholds' : 'Thresholds'}
        </button>
      )}
      {open ? (
        <div className={always ? 'grid grid-cols-2 gap-3' : 'mt-2 grid grid-cols-2 gap-2 rounded-xl border bg-white p-3 md:grid-cols-3'}>
          {([
            ['fareFloor', 'Fare floor (J$)'],
            ['farePerKmMax', 'Fare per km max'],
            ['longDistanceKm', 'Long trip (km)'],
            ['longDurationMin', 'Long trip (min)'],
            ['speedHigh', 'Too fast (km/h)'],
            ['speedLow', 'Too slow (km/h)'],
          ] as const).map(([key, label]) => (
            <label key={key} className={always ? 'text-[13px] font-semibold text-slate-700' : 'text-xs text-slate-600'}>
              {label}
              <input
                className={always ? `${inputCls} mt-1 w-full font-normal` : 'mt-1 min-h-11 w-full rounded-lg border px-2'}
                type="number"
                value={form[key]}
                onChange={(e) => setForm({ ...form, [key]: Number(e.target.value) })}
              />
            </label>
          ))}
          <button type="button" className={always ? `${btn.primary} col-span-2 w-full` : 'min-h-11 rounded-lg bg-slate-900 px-3 text-sm text-white'} onClick={save}>Save</button>
          {error ? <p className="col-span-2 text-sm text-rose-700">{error}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
