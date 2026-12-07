/**
 * Add tracker / Move tracker / Put on a car (Stitch "add_tracker_overlay" + "move_tracker_overlay").
 * One in-app overlay; the Car list only shows the company's cars without a tracker.
 */
import React, { useEffect, useState } from 'react';
import { ChevronDown, Cpu, Info, Smartphone, X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../../components/ui/dialog';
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
import { btnSecondary, PlateBox, StateChip } from './trackersUi';

export type TrackerFormMode = 'add' | 'move' | 'put';

const inputCls =
  'h-12 w-full rounded-xl border border-[#444749] bg-[#060e20] px-4 text-sm text-white placeholder:text-[#c4c7c9] focus:border-[#ffffff] focus:outline-none';
const labelCls = 'mb-1 block text-sm font-medium text-[#dae2fd]';
const helpCls = 'mt-1 text-xs text-[#c4c7c9]';
const carLabel = (v: FreeVehicle) => `${v.plate ?? v.vehicleId} · ${[v.make, v.model, v.year].filter(Boolean).join(' ')}`;

function Select({
  id,
  value,
  onChange,
  disabled,
  children,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="relative">
      <select
        id={id}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className={`${inputCls} appearance-none pr-10 disabled:opacity-50`}
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#c4c7c9]" />
    </div>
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
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        hideCloseButton
        className="max-h-[92vh] w-full max-w-[560px] overflow-y-auto rounded-xl border border-[#444749] bg-[#131b2e] p-6 text-[#dae2fd] shadow-[0_20px_50px_rgba(0,0,0,0.5)]"
        overlayClassName="bg-[#060e20]/80"
      >
        <div className="mb-6 flex items-center justify-between gap-4">
          <DialogTitle className="text-[22px] font-semibold tracking-[-0.015em] text-white">{title}</DialogTitle>
          <button type="button" className={`${btnSecondary} gap-2 text-sm`} onClick={onClose}>
            <X className="h-4 w-4" /> Close
          </button>
        </div>
        <DialogDescription className="sr-only">
          {mode === 'add' ? 'Add a tracker and put it on a car.' : 'Put this tracker on another car.'}
        </DialogDescription>

        <div className="space-y-5">
          {mode === 'add' ? (
            <>
              <div>
                <label className={labelCls} htmlFor="tracker-id">
                  Tracker ID
                </label>
                <input
                  id="tracker-id"
                  className={`${inputCls} tabular-nums`}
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
                      ['hardware', 'Hardware tracker', Cpu],
                      ['phone', 'Phone app', Smartphone],
                    ] as const
                  ).map(([k, label, Icon]) => (
                    <button
                      key={k}
                      type="button"
                      role="radio"
                      aria-checked={kind === k}
                      onClick={() => setKind(k)}
                      className={`flex min-h-14 items-center gap-2 rounded-xl p-4 text-left text-sm font-medium transition-colors ${
                        kind === k
                          ? 'border-2 border-[#ffffff] bg-[#171f33] text-white'
                          : 'border border-[#444749] bg-[#060e20] text-[#dae2fd] hover:border-[#8e9193]'
                      }`}
                    >
                      <Icon className="h-5 w-5" /> {label}
                    </button>
                  ))}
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
            <div className="rounded-xl border border-[#444749] bg-[#060e20] p-6">
              <div className="text-base font-semibold tabular-nums text-white">{row.trackerId}</div>
              <div className="mt-1 text-sm text-[#c4c7c9]">
                {row.kind === 'phone' ? 'Phone app' : 'Hardware tracker'}
                {row.name ? ` · ${row.name}` : ''}
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
                {row.vehicleId ? (
                  <>
                    <span className="text-[#c4c7c9]">Now on</span>
                    <PlateBox plate={row.plate ?? row.vehicleId} />
                    <span>
                      {row.car}
                      {row.company ? ` · ${row.company}` : ''}
                    </span>
                    <StateChip state={row.state} />
                  </>
                ) : (
                  <StateChip state="not_on_car" />
                )}
                <span className="text-[#c4c7c9]">{lastReportLabel(row.lastReportAt)}</span>
              </div>
            </div>
          ) : null}

          <div>
            <label className={labelCls} htmlFor="tracker-company">
              Company
            </label>
            <Select id="tracker-company" value={orgId} onChange={setOrgId} disabled={!companies.length}>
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
            <div className="flex items-start gap-2 rounded-xl border border-[#444749] bg-[#060e20] p-4">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#c4c7c9]" />
              <div className="space-y-1 text-xs text-[#c4c7c9]">
                <p className="text-sm font-semibold text-white">Set this inside the tracker</p>
                <p>
                  Server: <span className="text-white">track.roamfleet.co</span>
                </p>
                <p>
                  Port: <span className="text-white">5027</span> (hardware tracker) or <span className="text-white">5055</span> (phone app)
                </p>
              </div>
            </div>
          ) : mode === 'move' && row && chosen ? (
            <p className="text-sm text-[#c4c7c9]">
              {row.plate ?? row.vehicleId} keeps its past trips and pump checks. New trips go to {chosen.plate ?? chosen.vehicleId} from
              now on.
            </p>
          ) : null}

          {error ? (
            <p role="alert" className="rounded-xl border border-[#93000a] bg-[#5c0010] px-4 py-3 text-sm text-[#ffb4ab]">
              {error}
            </p>
          ) : null}

          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className={`${btnSecondary} text-sm`} onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              disabled={!canSave}
              onClick={() => void save()}
              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[#ffffff] px-6 text-sm font-medium text-[#2d3133] hover:bg-[#e0e3e5] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {saving ? 'Saving…' : action}
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
