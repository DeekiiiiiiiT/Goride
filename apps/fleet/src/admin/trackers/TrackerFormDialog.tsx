/**
 * Add tracker / Move tracker / Put on a car
 * (Stitch docs/stitch/fleet-admin-revamp/add_tracker_overlay + move_tracker_overlay).
 * One in-app overlay; the Car list only shows the company's cars without a tracker.
 */
import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  addTracker,
  fetchFreeVehicles,
  fetchTrackerCompanies,
  lastReportLabel,
  moveTracker,
  type FreeVehicle,
  type TrackerCompany,
  type TrackerKind,
  type TrackerRow,
} from './trackersService';
import { PlateBox, StateChip } from './trackersUi';
import { Button, CompanyAvatar, cx, Icon, inputCls, Overlay } from '../revamp/ui';

export type TrackerFormMode = 'add' | 'move' | 'put';

const labelCls = 'mb-2 block text-[14px] font-semibold text-[#0f172a]';
const helpCls = 'mt-2 text-[13px] text-[#64748b]';
const carLabel = (v: FreeVehicle) => `${v.plate ?? v.vehicleId} · ${[v.make, v.model, v.year].filter(Boolean).join(' ')}`;

function Select({
  id,
  value,
  onChange,
  disabled,
  lead,
  children,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  lead?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="relative">
      {lead ? <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2">{lead}</span> : null}
      <select
        id={id}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className={cx(inputCls, 'h-12 appearance-none py-0 pr-10 disabled:opacity-50', lead ? 'pl-12' : undefined)}
      >
        {children}
      </select>
      <Icon name="expand_more" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[20px] text-[#64748b]" />
    </div>
  );
}

function CopyValue({ value }: { value: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span className="font-semibold text-[#0f172a]">{value}</span>
      <button
        type="button"
        onClick={() =>
          void navigator.clipboard
            ?.writeText(value)
            .then(() => toast.success(`Copied ${value}`))
            .catch(() => toast.error('Could not copy'))
        }
        className="inline-flex min-h-[32px] items-center gap-1 rounded-[10px] border border-[#cbd5e1] bg-white px-2.5 text-[12px] font-semibold text-[#0f172a] hover:bg-[#f8fafc]"
        aria-label={`Copy ${value}`}
      >
        <Icon name="content_copy" className="text-[14px]" />
        Copy
      </button>
    </span>
  );
}

export function TrackerFormDialog({
  accessToken,
  mode,
  row,
  onClose,
  onDone,
}: {
  accessToken: string;
  mode: TrackerFormMode;
  row?: TrackerRow;
  onClose: () => void;
  onDone: (message: string) => void | Promise<void>;
}) {
  const [trackerId, setTrackerId] = useState('');
  const [kind, setKind] = useState<TrackerKind>('hardware');
  const [name, setName] = useState('');
  const [companies, setCompanies] = useState<TrackerCompany[]>([]);
  const [orgId, setOrgId] = useState(mode === 'move' ? row?.orgId ?? '' : '');
  const [cars, setCars] = useState<FreeVehicle[] | null>(null);
  const [vehicleId, setVehicleId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    fetchTrackerCompanies(accessToken)
      .then((list) => {
        if (!live) return;
        setCompanies(list);
        setOrgId((cur) => cur || list[0]?.id || '');
      })
      .catch((e) => live && setError(e instanceof Error ? e.message : 'Could not load the companies'));
    return () => {
      live = false;
    };
  }, [accessToken]);

  useEffect(() => {
    if (!orgId) return;
    let live = true;
    setCars(null);
    setVehicleId('');
    fetchFreeVehicles(accessToken, orgId)
      .then((list) => {
        if (!live) return;
        setCars(list);
        setVehicleId(list[0]?.vehicleId ?? '');
      })
      .catch((e) => live && setError(e instanceof Error ? e.message : 'Could not load the cars'));
    return () => {
      live = false;
    };
  }, [accessToken, orgId]);

  const title = mode === 'add' ? 'Add tracker' : mode === 'move' ? 'Move tracker' : 'Put tracker on a car';
  const action = mode === 'add' ? 'Add tracker' : mode === 'move' ? 'Move tracker' : 'Put on car';
  const chosen = cars?.find((c) => c.vehicleId === vehicleId);
  const company = companies.find((c) => c.id === orgId);
  const canSave = !saving && !!vehicleId && (mode !== 'add' || trackerId.trim().length > 0);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      if (mode === 'add') {
        await addTracker(accessToken, { trackerId: trackerId.trim(), name: name.trim() || chosen?.plate || '', kind, vehicleId });
        await onDone(`Tracker ${trackerId.trim()} added to ${chosen?.plate ?? 'the car'}`);
      } else if (row) {
        await moveTracker(accessToken, row.trackerId, vehicleId);
        await onDone(`Tracker ${row.trackerId} is now on ${chosen?.plate ?? 'the car'}`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save. Try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Overlay
      title={title}
      icon={mode === 'add' ? 'add_location_alt' : 'swap_horiz'}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button kind="primary" disabled={!canSave} onClick={() => void save()}>
            {saving ? 'Saving…' : action}
          </Button>
        </>
      }
    >
      {mode === 'add' ? (
        <>
          <div>
            <label className={labelCls} htmlFor="tracker-id">
              Tracker ID
            </label>
            <input
              id="tracker-id"
              className={cx(inputCls, 'fa-nums')}
              value={trackerId}
              onChange={(e) => setTrackerId(e.target.value)}
              autoComplete="off"
              inputMode="text"
            />
            <p className={helpCls}>The 15-digit number printed on the tracker, or the ID shown in the phone app.</p>
          </div>
          <div>
            <span className={labelCls}>Type</span>
            <div className="grid grid-cols-2 gap-4" role="radiogroup" aria-label="Type">
              {(
                [
                  ['hardware', 'Hardware tracker', 'router'],
                  ['phone', 'Phone app', 'smartphone'],
                ] as const
              ).map(([k, label, icon]) => {
                const on = kind === k;
                return (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => setKind(k)}
                    className={cx(
                      'relative flex min-h-[56px] items-center gap-3 rounded-[16px] p-4 text-left text-[15px] font-semibold transition-colors',
                      on ? 'border-2 border-[#0d9488] bg-[#f0fdfa] text-[#0f172a]' : 'border border-[#e2e8f0] bg-white text-[#0f172a] hover:bg-[#f8fafc]',
                    )}
                  >
                    <Icon name={icon} className={cx('text-[22px]', on ? 'text-[#0d9488]' : 'text-[#64748b]')} />
                    {label}
                    {on ? <Icon name="check_circle" fill className="ml-auto text-[20px] text-[#0d9488]" /> : null}
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <label className={labelCls} htmlFor="tracker-name">
              Name (optional)
            </label>
            <input
              id="tracker-name"
              className={inputCls}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Uses the plate if left empty"
              maxLength={60}
            />
          </div>
        </>
      ) : row ? (
        <div>
          <div className="rounded-[16px] border border-[#e2e8f0] bg-[#f8fafc] p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="fa-nums text-[16px] font-bold text-[#0f172a]">{row.trackerId}</div>
                <div className="mt-0.5 text-[13px] text-[#64748b]">
                  {row.kind === 'phone' ? 'Phone app' : 'Hardware tracker'}
                  {row.name ? ` · ${row.name}` : ''}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <StateChip state={row.vehicleId ? row.state : 'not_on_car'} />
                <span className="text-[13px] text-[#64748b]">{lastReportLabel(row.lastReportAt)}</span>
              </div>
            </div>
            {row.vehicleId ? (
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#e2e8f0] pt-4 text-[14px]">
                <span className="text-[#64748b]">Now on</span>
                <PlateBox plate={row.plate ?? row.vehicleId} />
                <span className="text-[#0f172a]">
                  {row.car}
                  {row.company ? ` · ${row.company}` : ''}
                </span>
              </div>
            ) : null}
          </div>
          <div className="flex justify-center py-1 text-[#94a3b8]">
            <Icon name="arrow_downward" />
          </div>
        </div>
      ) : null}

      <div>
        <label className={labelCls} htmlFor="tracker-company">
          Company
        </label>
        <Select
          id="tracker-company"
          value={orgId}
          onChange={setOrgId}
          disabled={!companies.length}
          lead={company ? <CompanyAvatar id={company.id} name={company.name} size={24} /> : undefined}
        >
          {!companies.length ? <option value="">Loading…</option> : null}
          {companies.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </div>
      <div>
        <label className={labelCls} htmlFor="tracker-car">
          {mode === 'move' ? 'New car' : 'Car'}
        </label>
        <Select id="tracker-car" value={vehicleId} onChange={setVehicleId} disabled={!cars?.length}>
          {cars == null ? <option value="">Loading…</option> : null}
          {cars?.length === 0 ? <option value="">No cars without a tracker</option> : null}
          {cars?.map((v) => (
            <option key={v.vehicleId} value={v.vehicleId}>
              {carLabel(v)}
            </option>
          ))}
        </Select>
        <p className={helpCls}>Only cars without a tracker are listed.</p>
      </div>

      {mode === 'add' ? (
        <div className="flex items-start gap-3 rounded-[16px] border border-[#bae6fd] bg-[#f0f9ff] p-4">
          <Icon name="info" className="mt-0.5 text-[20px] text-[#0369a1]" />
          <div className="space-y-2 text-[14px] text-[#475569]">
            <p className="text-[15px] font-semibold text-[#0f172a]">Set this inside the tracker</p>
            <p className="flex flex-wrap items-center gap-2">
              Server: <CopyValue value="track.roamfleet.co" />
            </p>
            <p className="flex flex-wrap items-center gap-2">
              Port: <CopyValue value="5027" /> (hardware tracker) or <CopyValue value="5055" /> (phone app)
            </p>
          </div>
        </div>
      ) : mode === 'move' && row && chosen ? (
        <p className="text-[14px] text-[#475569]">
          {row.plate ?? row.vehicleId} keeps its past trips and pump checks. New trips go to {chosen.plate ?? chosen.vehicleId} from now on.
        </p>
      ) : null}

      {error ? (
        <p role="alert" className="rounded-[14px] border border-[#fecdd3] bg-[#fff1f2] px-4 py-3 text-[14px] text-[#be123c]">
          {error}
        </p>
      ) : null}
    </Overlay>
  );
}
