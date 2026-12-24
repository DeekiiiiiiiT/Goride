import React, { useEffect, useMemo, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../ui/dialog';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { Textarea } from '../../ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../ui/select';
import type { FuelEntry } from '../../../types/fuel';
import type { StationProfile } from '../../../types/station';
import { fuelService } from '../../../services/fuelService';
import { toast } from 'sonner';
import { isJaaStatementLedgerRow } from '../../../utils/jaaFuelStatementMatcher';
import { resolveVerifiedStationForFuelEntry } from '../../../utils/jaaStationDisplay';
import { formatFuelMoney } from '../../../utils/formatFuelMoney';

export type UnlinkedChargeAction = 'adopt' | 'link' | 'dismiss' | 'request_driver';

type StationMode = 'jaa_text' | 'verified';

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  action: UnlinkedChargeAction | null;
  statement: FuelEntry | null;
  /** Candidate ops logs for Link action (same week, gas card, unmatched). */
  linkCandidates: FuelEntry[];
  drivers: { id: string; name: string }[];
  /** Verified Dominion stations for Confirm station pick. */
  verifiedStations?: StationProfile[];
  /** Other logs used only to suggest a station. The user still confirms the pick. */
  logEntries?: FuelEntry[];
  onDone: () => void | Promise<void>;
};

const DEFAULT_CONFIRM_REASON = 'Confirmed odometer and station for unmatched card charge';

function stmtMeta(statement: FuelEntry | null): Record<string, unknown> {
  return (statement?.metadata || {}) as Record<string, unknown>;
}

function suggestedMileage(statement: FuelEntry | null): number | null {
  const n = Number(stmtMeta(statement).jaaMileage);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function merchantLabel(statement: FuelEntry | null): string {
  const m = stmtMeta(statement);
  return String(m.jaaStation || statement?.location || m.jaaVendorRaw || '').trim() || '—';
}

function stationHintLabel(station: StationProfile | null): string {
  if (!station) return '';
  const name = String(station.name || '').trim();
  const address = String(station.address || '').trim();
  if (name && address) return `${name} · ${address}`;
  return name || address;
}

export function UnlinkedCardChargeActionDialog({
  open,
  onOpenChange,
  action,
  statement,
  linkCandidates,
  drivers,
  verifiedStations = [],
  logEntries = [],
  onDone,
}: Props) {
  const [reason, setReason] = useState('');
  const [odometer, setOdometer] = useState('');
  const [driverId, setDriverId] = useState('');
  const [linkEntryId, setLinkEntryId] = useState('');
  const [stationMode, setStationMode] = useState<StationMode>('jaa_text');
  const [selectedBrand, setSelectedBrand] = useState('');
  const [selectedStationId, setSelectedStationId] = useState('');
  const [busy, setBusy] = useState(false);

  const jaaMileage = suggestedMileage(statement);
  const merchant = merchantLabel(statement);

  const uniqueBrands = useMemo(() => {
    const brands = new Set<string>();
    for (const s of verifiedStations) {
      if (s.status && s.status !== 'verified') continue;
      if (s.brand) brands.add(s.brand);
    }
    return Array.from(brands).sort();
  }, [verifiedStations]);

  const stationsForBrand = useMemo(() => {
    if (!selectedBrand) return [];
    return verifiedStations.filter(
      (s) => s.brand === selectedBrand && (!s.status || s.status === 'verified'),
    );
  }, [verifiedStations, selectedBrand]);

  const selectedStation = useMemo(
    () => verifiedStations.find((s) => s.id === selectedStationId) ?? null,
    [verifiedStations, selectedStationId],
  );

  // Prefill when opening Confirm (adopt). A nearby driver pin is only a suggestion.
  useEffect(() => {
    if (!open || action !== 'adopt' || !statement) return;
    const suggested = suggestedMileage(statement);
    setOdometer(suggested != null ? String(suggested) : '');
    setReason(DEFAULT_CONFIRM_REASON);
    setDriverId(statement.driverId || '');
    setStationMode('jaa_text');
    setSelectedBrand('');
    setSelectedStationId('');

    const hint = resolveVerifiedStationForFuelEntry(statement, verifiedStations, logEntries);
    if (hint) {
      setStationMode('verified');
      setSelectedBrand(hint.brand || '');
      setSelectedStationId(hint.id);
    }
  }, [open, action, statement, verifiedStations, logEntries]);

  const title = useMemo(() => {
    switch (action) {
      case 'adopt':
        return 'Accept this card charge as a fill';
      case 'link':
        return 'Link this card charge to a fill';
      case 'dismiss':
        return 'Dismiss this card charge';
      case 'request_driver':
        return 'Ask the driver to log it';
      default:
        return 'Card charge with no fill';
    }
  }, [action]);

  const reset = () => {
    setReason('');
    setOdometer('');
    setDriverId('');
    setLinkEntryId('');
    setStationMode('jaa_text');
    setSelectedBrand('');
    setSelectedStationId('');
  };

  const handleOpenChange = (next: boolean) => {
    if (!next) reset();
    onOpenChange(next);
  };

  const submit = async () => {
    if (!statement?.id || !action) return;
    if (action !== 'request_driver' && !reason.trim()) {
      toast.error('A reason is required');
      return;
    }
    setBusy(true);
    try {
      if (action === 'adopt') {
        const odoNum = Number(odometer);
        if (!Number.isFinite(odoNum) || odoNum <= 0) {
          toast.error('Enter the odometer reading');
          setBusy(false);
          return;
        }
        if (stationMode === 'verified' && !selectedStationId) {
          toast.error('Pick a verified station or keep the statement merchant');
          setBusy(false);
          return;
        }
        if (!driverId && !statement.driverId) {
          toast.error('Select a driver');
          setBusy(false);
          return;
        }
        const station = verifiedStations.find((s) => s.id === selectedStationId);
        await fuelService.adoptJaaStatement({
          statementId: statement.id,
          reason: reason.trim(),
          driverId: driverId || statement.driverId || undefined,
          vehicleId: statement.vehicleId || undefined,
          odometer: odoNum,
          stationMode,
          matchedStationId: stationMode === 'verified' ? selectedStationId : null,
          stationName: stationMode === 'verified' ? station?.name || null : null,
          stationAddress: stationMode === 'verified' ? station?.address || null : null,
        });
        toast.success('Charge confirmed into Transaction Logs');
      } else if (action === 'link') {
        if (!linkEntryId) {
          toast.error('Pick a log to link');
          setBusy(false);
          return;
        }
        await fuelService.linkJaaStatement({
          statementId: statement.id,
          driverEntryId: linkEntryId,
          reason: reason.trim(),
        });
        toast.success('Statement linked to log');
      } else if (action === 'dismiss') {
        await fuelService.dismissJaaStatement({
          statementId: statement.id,
          reason: reason.trim(),
        });
        toast.success('Charge dismissed (kept for audit)');
      } else if (action === 'request_driver') {
        await fuelService.requestDriverLogForJaaStatement({
          statementId: statement.id,
          message: reason.trim() || undefined,
        });
        toast.success('Driver notified to log this fill');
      }
      reset();
      onOpenChange(false);
      await onDone();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Action failed';
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const amount = Number(statement?.amount) || 0;
  const needsDriverPick = action === 'adopt' && !statement?.driverId;
  const receipt = String(stmtMeta(statement).jaaReceiptNumber || '');
  const verifiedHint = stationHintLabel(selectedStation);

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className={(action === 'adopt' || action === 'link' ? 'sm:max-w-xl' : 'sm:max-w-md') + ' fuel-form rounded-[24px] border-0 p-6 sm:p-8 ' + (action === 'adopt' || action === 'link' ? 'rfu rounded-[24px] border-[#e9ecf5] max-md:inset-0 max-md:top-0 max-md:left-0 max-md:translate-x-0 max-md:translate-y-0 max-md:h-[100dvh] max-md:max-h-[100dvh] max-md:w-full max-md:max-w-full max-md:overflow-y-auto max-md:rounded-none max-md:border-0' : 'rfu rounded-[24px] border-[#e9ecf5] max-md:top-auto max-md:bottom-0 max-md:left-0 max-md:translate-x-0 max-md:translate-y-0 max-md:w-full max-md:max-w-full max-md:max-h-[90dvh] max-md:overflow-y-auto max-md:rounded-b-none max-md:rounded-t-[28px] max-md:pb-[max(24px,var(--safe-b))]')}>
        <DialogHeader>
          <DialogTitle className="text-[22px] font-semibold tracking-tight text-slate-900 dark:text-zinc-50">{title}</DialogTitle>
          <DialogDescription className="text-[15px] text-slate-500 dark:text-zinc-400">
            {statement ? (
              <>
                {String(statement.date || '').slice(0, 10)}
                {statement.time ? `, ${String(statement.time).slice(0, 5)}` : ''} · <span className="font-semibold text-slate-900 dark:text-zinc-100">{formatFuelMoney(amount)}</span>
                {receipt ? ` · ${receipt}` : ''}
                {action === 'adopt' ? ` · ${merchant}` : null}
                {statement && isJaaStatementLedgerRow(statement) && action !== 'adopt'
                  ? ' · from the statement'
                  : null}
              </>
            ) : null}
          </DialogDescription>
        </DialogHeader>
        <div className="fuel-body">

        <div className="space-y-4 py-2">
          {needsDriverPick ? (
            <div className="space-y-1.5">
              <Label>Driver</Label>
              <Select value={driverId} onValueChange={setDriverId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select driver" />
                </SelectTrigger>
                <SelectContent>
                  {drivers.map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      {d.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          {action === 'adopt' ? (
            <>
              <div className="space-y-1.5">
                <Label>Odometer</Label>
                <Input
                  type="number"
                  inputMode="decimal"
                  placeholder="Required"
                  value={odometer}
                  onChange={(e) => setOdometer(e.target.value)}
                />
                {jaaMileage != null ? (
                  <p className="text-[11px] text-slate-500">
                    Suggested from card statement: {jaaMileage.toLocaleString()}. Keep or edit.
                  </p>
                ) : (
                  <p className="text-[11px] text-amber-800">
                    No mileage on the statement — enter the odometer to continue.
                  </p>
                )}
              </div>

              <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/60 p-3">
                <Label className="text-sm">Fuel station</Label>
                <div className="flex flex-col gap-2">
                  <label className="flex cursor-pointer items-start gap-2 text-sm">
                    <input
                      type="radio"
                      className="mt-1"
                      name="stationMode"
                      checked={stationMode === 'jaa_text'}
                      onChange={() => setStationMode('jaa_text')}
                    />
                    <span>
                      <span className="font-medium">Keep statement merchant</span>
                      <span className="mt-0.5 block text-[11px] text-slate-600">{merchant}</span>
                    </span>
                  </label>
                  <label className="flex cursor-pointer items-start gap-2 text-sm">
                    <input
                      type="radio"
                      className="mt-1"
                      name="stationMode"
                      checked={stationMode === 'verified'}
                      onChange={() => setStationMode('verified')}
                    />
                    <span>
                      <span className="font-medium">Use verified station</span>
                      {verifiedHint ? (
                        <span className="mt-0.5 block text-[11px] text-slate-600">{verifiedHint}</span>
                      ) : null}
                    </span>
                  </label>
                </div>

                {stationMode === 'verified' ? (
                  <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label className="text-xs text-slate-500">Brand</Label>
                      <Select
                        value={selectedBrand}
                        onValueChange={(brand) => {
                          setSelectedBrand(brand);
                          setSelectedStationId('');
                        }}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Select brand" />
                        </SelectTrigger>
                        <SelectContent>
                          {uniqueBrands.map((brand) => (
                            <SelectItem key={brand} value={brand}>
                              {brand}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs text-slate-500">Station</Label>
                      <Select
                        value={selectedStationId}
                        onValueChange={setSelectedStationId}
                        disabled={!selectedBrand || stationsForBrand.length === 0}
                      >
                        <SelectTrigger>
                          <SelectValue
                            placeholder={
                              !selectedBrand
                                ? 'Pick a brand first'
                                : stationsForBrand.length === 0
                                  ? 'No stations'
                                  : 'Select station'
                            }
                          />
                        </SelectTrigger>
                        <SelectContent>
                          {stationsForBrand.map((s) => (
                            <SelectItem key={s.id} value={s.id}>
                              {s.name}
                              {s.address ? ` · ${s.address}` : ''}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                ) : null}
              </div>
            </>
          ) : null}

          {action === 'link' ? (
            <div className="flex flex-col gap-3">
              <p className="flex items-center gap-2 rounded-xl bg-slate-50 px-4 py-3 text-[13px] text-slate-900 dark:bg-zinc-900 dark:text-zinc-200">
                <span className="material-symbols-outlined text-[18px] text-slate-500">info</span>
                Choose the gas card fill this charge belongs to.
              </p>
              <div role="radiogroup" aria-label="Fills" className="flex flex-col gap-2">
                {linkCandidates.map((e) => {
                  const on = linkEntryId === e.id;
                  const litres = Number((e as { liters?: number }).liters) || 0;
                  return (
                    <button
                      key={e.id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => setLinkEntryId(e.id)}
                      className={
                        'flex items-start gap-3 rounded-xl p-4 text-left transition-colors ' +
                        (on ? 'bg-[#dce9ff]/70 ring-2 ring-black max-md:ring-indigo-500 dark:bg-zinc-800' : 'bg-white ring-1 ring-[#e6eeff] hover:bg-[#f8f9ff] dark:bg-zinc-900 dark:ring-zinc-800')
                      }
                    >
                      <span className={'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ' + (on ? 'bg-gradient-to-r from-indigo-600 to-sky-500' : 'bg-indigo-50')}>
                        {on ? <span className="h-2 w-2 rounded-full bg-white" /> : null}
                      </span>
                      <span className="flex flex-col gap-0.5">
                        <span className="text-[15px] font-semibold text-slate-900 dark:text-zinc-50">
                          {String(e.date || '').slice(0, 10)}
                          {e.time ? `, ${String(e.time).slice(0, 5)}` : ''}
                        </span>
                        {e.vendor || e.location ? <span className="text-[13px] text-slate-500 dark:text-zinc-400">{e.vendor || e.location}</span> : null}
                        <span className="text-[13px] tabular-nums text-slate-500 dark:text-zinc-400">
                          Odometer {e.odometer != null ? `${Number(e.odometer).toLocaleString('en-US')} km` : '—'} · Litres {litres ? `${litres} L` : '—'}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
              {linkCandidates.length === 0 ? (
                <p className="text-[13px] text-amber-800">
                  No gas card fills without a charge this week. Use Accept as a fill instead.
                </p>
              ) : null}
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label>
              {action === 'request_driver' ? 'Message (optional)' : 'Why?'}
            </Label>
            <Textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={
                action === 'dismiss'
                  ? 'Non-fuel, wrong card, disputed with issuer…'
                  : action === 'request_driver'
                    ? 'Optional note for the driver'
                    : 'e.g. Same fill — the driver logged it without the amount.'
              }
              rows={3}
            />
          </div>
        </div>

        </div>
        <DialogFooter>
          <Button
            variant="outline"
            className="min-h-[44px] rounded-xl border-0 bg-white px-5 text-[13px] font-medium shadow-sm ring-1 ring-slate-200 dark:bg-zinc-900"
            onClick={() => handleOpenChange(false)}
            disabled={busy}
          >
            Back
          </Button>
          <Button
            className={
              'min-h-[44px] rounded-xl px-6 text-[13px] font-medium shadow-md ' +
              (action === 'dismiss' ? 'bg-[#ba1a1a] text-white hover:bg-[#93000a]' : 'bg-gradient-to-r from-indigo-600 to-sky-500 text-white hover:brightness-110')
            }
            onClick={() => void submit()}
            disabled={busy}
          >
            {busy
              ? 'Working…'
              : action === 'adopt'
                ? 'Accept as a fill'
                : action === 'link'
                  ? 'Link fill'
                  : action === 'dismiss'
                    ? 'Dismiss charge'
                    : action === 'request_driver'
                      ? 'Ask the driver'
                      : 'Confirm'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
