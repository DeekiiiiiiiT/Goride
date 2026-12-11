/**
 * Fuel expenses — side panel, edit and delete (Stitch fuel_expense_side_panel, edit_a_fuel_expense,
 * delete_a_fuel_expense_confirm). Same saves as before: saveFuelExpense / purgeFuelExpense.
 */
import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Copy, Pencil, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import type { FinancialTransaction } from '../../../types/data';
import type { FuelEntry } from '../../../types/fuel';
import { fuelService } from '../../../services/fuelService';
import { Dialog, Segmented, SidePanel, fieldClass } from '../../reports/Overlay';
import { Chip, Plate, cx, jmd, r } from '../../reports/reportsUi';
import { Lines, Section, dayLabel, initialsOf, type DriverOption, type VehicleOption } from '../ledgerUi';
import { litres, tankLabel } from './fuelTabModel';

export function txDay(t: FinancialTransaction): string {
  return String(t.date || '').slice(0, 10);
}

export function txTypeLabel(t: FinancialTransaction): string {
  const ty = String(t.type || '');
  if (ty === 'Reimbursement' || ty === 'Expense' || ty === 'Fuel_Manual_Entry' || ty === 'Manual_Entry') return 'Driver paid, pay back';
  return ty || '—';
}

export function txPaidBy(t: FinancialTransaction): string {
  const p = String(t.metadata?.paymentSource || t.paymentMethod || '').toLowerCase();
  if (p.includes('petty') || p === 'other') return 'Company paid';
  if (p.includes('gas') || p.includes('company_card')) return 'Gas card';
  if (p.includes('personal')) return "Driver's own money";
  if (p) return "Driver's cash";
  return '—';
}

export function txRejectReason(t: FinancialTransaction): string | null {
  const m = (t.metadata || {}) as Record<string, unknown>;
  const v = m.rejectionReason || m.rejectReason || m.reason;
  return v ? String(v) : null;
}

/** Only rows typed in by hand can be edited here (as before). */
export function canManualEdit(t: FinancialTransaction): boolean {
  const src = t.metadata?.source;
  return src === 'Manual' || src === 'Bulk Manual' || src === 'Manual Request' || !src;
}

function linkedFillId(t: FinancialTransaction): string | null {
  const m = (t.metadata || {}) as Record<string, unknown>;
  const id = m.fuelEntryId || m.sourceId || m.linkedFuelId;
  return id ? String(id) : null;
}

export function StatusChip({ status }: { status?: string }) {
  if (status === 'Approved') return <Chip tone="green">Approved</Chip>;
  if (status === 'Rejected') return <Chip tone="red">Rejected</Chip>;
  return <Chip tone="amber">Waiting</Chip>;
}

export function FuelExpenseSidePanel({
  tx,
  driverName,
  car,
  canEdit,
  canDelete,
  onEdit,
  onDelete,
  onOpenFill,
  onClose,
}: {
  tx: FinancialTransaction;
  driverName: string;
  car?: VehicleOption;
  canEdit: boolean;
  canDelete: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onOpenFill: (fill: FuelEntry) => void;
  onClose: () => void;
}) {
  const fillId = linkedFillId(tx);
  const fillQuery = useQuery({
    queryKey: ['ledger', 'fuel', 'entry', fillId],
    queryFn: () => fuelService.getFuelEntry(String(fillId)),
    enabled: Boolean(fillId),
    staleTime: 60_000,
    retry: false,
  });
  const fill = fillQuery.data;
  const plate = car?.plate || tx.vehiclePlate;
  const reject = txRejectReason(tx);
  const m = (tx.metadata || {}) as Record<string, unknown>;
  const approvedAt = (tx as { approvedAt?: string }).approvedAt || (m.approvedAt as string | undefined);

  async function copy() {
    try {
      await navigator.clipboard.writeText(tx.id);
      toast.success('Line ID copied');
    } catch {
      toast.error('Could not copy');
    }
  }

  return (
    <SidePanel
      testId="fuel-expense-panel"
      onClose={onClose}
      title={
        <span className="inline-flex flex-wrap items-center gap-2">
          Fuel expense <StatusChip status={tx.status} />
        </span>
      }
      subtitle={dayLabel(txDay(tx))}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3">
          {canDelete ? (
            <button type="button" className={r.btnDanger} onClick={onDelete}>
              <Trash2 className="w-4 h-4" /> Delete expense
            </button>
          ) : (
            <span />
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={r.btn} onClick={onClose}>
              Close
            </button>
            {canEdit ? (
              <button type="button" className={r.btnPrimary} onClick={onEdit}>
                <Pencil className="w-4 h-4" /> Edit expense
              </button>
            ) : null}
          </div>
        </div>
      }
    >
      <div className="space-y-6">
        <div className={cx(r.card, 'p-4 flex items-center justify-between gap-4')}>
          <div className="flex items-center gap-3 min-w-0">
            <span className="inline-flex items-center justify-center w-11 h-11 rounded-full bg-[#e2dfff] text-[#4f46e5] font-semibold shrink-0 dark:bg-[#1e1b4b] dark:text-[#a5b4fc]">
              {initialsOf(driverName || '?')}
            </span>
            <p className={cx(r.label, 'truncate')}>{driverName || 'No driver'}</p>
          </div>
          {plate ? (
            <div className="text-right shrink-0">
              <Plate plate={plate} />
              {car?.label ? <p className={cx(r.small, r.muted, 'mt-1')}>{car.label}</p> : null}
            </div>
          ) : null}
        </div>

        {tx.status === 'Rejected' && reject ? (
          <div className="rounded-2xl border border-[#ffdad6] bg-[#fff5f4] p-4 dark:bg-[#3b1414] dark:border-[#7f1d1d]">
            <p className={cx(r.label, r.red)}>Why it was rejected</p>
            <p className={cx(r.small, r.red, 'mt-1')}>{reject}</p>
          </div>
        ) : null}

        <Section title="Money">
          <Lines
            rows={[
              { label: 'Amount', value: jmd(Math.abs(Number(tx.amount) || 0), true), strong: true },
              { label: 'Type', value: txTypeLabel(tx) },
              { label: 'Paid by', value: txPaidBy(tx) },
              { label: 'Station', value: tx.vendor || '—' },
              tx.quantity ? { label: 'Litres', value: litres(Number(tx.quantity)) } : null,
            ]}
          />
        </Section>

        {tx.description ? (
          <Section title="Note">
            <p className={cx(r.body, 'rounded-2xl border border-[#c7c4d8]/60 bg-[#f2f3ff] px-4 py-3 dark:bg-[#1f1f2a] dark:border-[#2a2a35]')}>{tx.description}</p>
          </Section>
        ) : null}

        {fillId ? (
          <Section title="Linked fill-up">
            {fill ? (
              <button
                type="button"
                className={cx(r.card, 'w-full p-4 flex items-center justify-between gap-3 text-left hover:bg-[#f2f3ff] dark:hover:bg-[#1f1f2a]')}
                onClick={() => onOpenFill(fill)}
              >
                <span className={r.body}>
                  {dayLabel(String(fill.date).slice(0, 10))} · {litres(fill.liters)} · {jmd(Math.abs(Number(fill.amount) || 0))}
                </span>
                <span className="inline-flex items-center gap-2">
                  {tankLabel(fill) ? <Chip tone="grey">{tankLabel(fill)}</Chip> : null}
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </span>
              </button>
            ) : (
              <p className={cx(r.body, r.muted)}>{fillQuery.isLoading ? 'Loading the fill-up…' : 'The linked fill-up could not be found.'}</p>
            )}
          </Section>
        ) : null}

        <section className="space-y-2">
          <p className={cx(r.small, r.muted)}>
            {m.source === 'Manual' || m.source === 'Bulk Manual' ? 'Typed in' : 'From the driver app'}
            {approvedAt && tx.status === 'Approved' ? ` · approved ${new Date(approvedAt).toLocaleString('en-GB', { timeZone: 'America/Jamaica', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}` : ''}
          </p>
          <p className={cx(r.small, r.muted, 'flex flex-wrap items-center gap-2')}>
            Line ID{' '}
            <span className="font-mono text-[13px] text-[#131b2e] dark:text-slate-200" title={tx.id}>
              {String(tx.id).slice(0, 8)}
            </span>
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded-lg border border-[#c7c4d8] bg-white px-2.5 min-h-[44px] sm:min-h-[28px] text-[13px] font-medium text-[#131b2e] hover:bg-[#f2f3ff] dark:bg-slate-900 dark:border-slate-700 dark:text-slate-200"
              onClick={() => void copy()}
              aria-label="Copy line ID"
            >
              <Copy className="w-3.5 h-3.5" /> Copy
            </button>
          </p>
        </section>
      </div>
    </SidePanel>
  );
}

type Payer = 'rideshare_cash' | 'petty_cash' | 'company_card';

function payerOf(t: FinancialTransaction): Payer {
  const p = String(t.metadata?.paymentSource || t.paymentMethod || '').toLowerCase();
  if (p.includes('petty') || p === 'other') return 'petty_cash';
  if (p.includes('company_card') || p.includes('gas')) return 'company_card';
  return 'rideshare_cash';
}

/** Edit a typed-in fuel expense. Builds the same record the old Edit form built for a cash expense. */
export function FuelExpenseEditDialog({
  tx,
  drivers,
  vehicles,
  onSave,
  onClose,
}: {
  tx: FinancialTransaction;
  drivers: DriverOption[];
  vehicles: VehicleOption[];
  onSave: (data: FinancialTransaction) => Promise<void>;
  onClose: () => void;
}) {
  const m = (tx.metadata || {}) as Record<string, unknown>;
  const startPayer = payerOf(tx);
  const [payer, setPayer] = useState<Payer>(startPayer);
  const [date, setDate] = useState(txDay(tx));
  const [time, setTime] = useState(String(tx.time || '').slice(0, 5));
  const [driverId, setDriverId] = useState(String(tx.driverId || ''));
  const [vehicleId, setVehicleId] = useState(String(tx.vehicleId || ''));
  const [amount, setAmount] = useState(String(Math.abs(Number(tx.amount) || 0) || ''));
  const [liters, setLiters] = useState(tx.quantity ? String(tx.quantity) : '');
  const [odometer, setOdometer] = useState(tx.odometer ? String(tx.odometer) : '');
  const [station, setStation] = useState(String(tx.vendor || ''));
  const [typeAddress, setTypeAddress] = useState(Boolean(m.stationLocation));
  const [address, setAddress] = useState(String(m.stationLocation || ''));
  const [note, setNote] = useState(tx.description && tx.description !== 'Fuel Expense Log' ? String(tx.description) : '');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const amt = Number(amount);
  const lit = Number(liters);
  const ppl = amt > 0 && lit > 0 ? amt / lit : null;
  const driver = drivers.find((d) => d.id === driverId);
  const vehicle = vehicles.find((v) => v.id === vehicleId);
  const gasCard = payer === 'company_card';
  const txExtra = tx as FinancialTransaction & { matchedStationId?: string; entrySource?: string };
  const checkedStation = Boolean((txExtra.matchedStationId || m.matchedStationId) && station === String(tx.vendor || ''));

  const problems = useMemo(() => {
    const p: Record<string, string> = {};
    if (!date) p.date = 'Pick the day';
    if (!driverId) p.driver = 'Pick the driver';
    if (!vehicleId) p.car = 'Pick the car';
    if (!(amt > 0)) p.amount = 'Type the amount';
    if (payer === 'rideshare_cash' && !(lit > 0)) p.liters = "Type the litres (needed for driver's cash)";
    return p;
  }, [date, driverId, vehicleId, amt, lit, payer]);

  async function save() {
    if (gasCard) return;
    if (Object.keys(problems).length) {
      setProblem(`Fix the ${Object.keys(problems).length} red ${Object.keys(problems).length === 1 ? 'box' : 'boxes'} first.`);
      return;
    }
    setSaving(true);
    setProblem(null);
    const entrySource =
      txExtra.entrySource === 'admin-manual' || m.entrySource === 'admin-manual' ? 'admin-manual' : 'admin-edit';
    const matched = checkedStation ? txExtra.matchedStationId || (m.matchedStationId as string | undefined) : undefined;
    const data = {
      ...tx,
      date,
      time,
      driverId,
      driverName: driver?.name || tx.driverName || 'Unknown Driver',
      vehicleId,
      vehiclePlate: vehicle?.plate || tx.vehiclePlate,
      type: 'Expense',
      entrySource,
      category: 'Fuel',
      description: note.trim() || 'Fuel Expense Log',
      amount: -Math.abs(amt),
      paymentMethod: payer === 'petty_cash' ? 'Other' : 'RideShare Cash',
      status: tx.status || 'Pending',
      odometer: odometer ? Number(odometer) : 0,
      quantity: lit > 0 ? lit : undefined,
      vendor: station.trim() || undefined,
      matchedStationId: matched,
      metadata: {
        ...m,
        stationLocation: typeAddress ? address.trim() || undefined : m.stationLocation,
        pricePerLiter: ppl ?? undefined,
        source: m.source || 'Manual',
        entrySource,
        portal_type: 'Manual_Entry',
        isManual: m.isManual ?? true,
        paymentSource: payer,
        companyPaidFrom: payer === 'petty_cash' ? (m.companyPaidFrom as string) || 'petty_cash' : undefined,
        totalCost: amt,
        matchedStationId: matched,
        previousPaymentSource: (m.paymentSource as string) || undefined,
      },
      isReconciled: tx.isReconciled ?? false,
    } as unknown as FinancialTransaction;
    try {
      await onSave(data);
    } catch (e: unknown) {
      setProblem(e instanceof Error ? `It didn't save: ${e.message}` : "It didn't save. Try again.");
    } finally {
      setSaving(false);
    }
  }

  const bad = (k: string) => (problem && problems[k] ? 'border-2 border-[#ba1a1a]' : '');
  const why = (k: string) =>
    problem && problems[k] ? <p className={cx(r.small, r.red, 'mt-1')}>{problems[k]}</p> : null;

  return (
    <Dialog
      title="Edit fuel expense"
      subtitle={`${driver?.name || tx.driverName || 'Driver'} · ${dayLabel(txDay(tx))}. Saving also updates the linked fill-up.`}
      onClose={onClose}
      width={720}
      testId="fuel-expense-edit"
      footer={
        <>
          <button type="button" className={r.btn} onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="button" className={r.btnPrimary} onClick={() => void save()} disabled={saving || gasCard}>
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <div>
          <p className={cx(r.label, 'mb-2')}>Paid by</p>
          <Segmented
            value={payer}
            onChange={(v) => setPayer(v)}
            options={[
              { value: 'company_card', label: 'Gas card' },
              { value: 'rideshare_cash', label: "Driver's cash" },
              { value: 'petty_cash', label: 'Company paid' },
            ]}
          />
          {gasCard ? (
            <p className={cx(r.small, r.amber, 'mt-2')}>
              Gas card fills come from the card statement and are changed in Fuel, not here. Pick Driver's cash or Company paid.
            </p>
          ) : null}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className={cx(r.label, 'block mb-1.5')}>Date</span>
            <input type="date" className={cx(fieldClass, bad('date'))} value={date} onChange={(e) => setDate(e.target.value)} />
            {why('date')}
          </label>
          <label className="block">
            <span className={cx(r.label, 'block mb-1.5')}>Time</span>
            <input type="time" className={fieldClass} value={time} onChange={(e) => setTime(e.target.value)} />
          </label>
          <label className="block">
            <span className={cx(r.label, 'block mb-1.5')}>Driver</span>
            <select className={cx(fieldClass, bad('driver'))} value={driverId} onChange={(e) => setDriverId(e.target.value)}>
              <option value="">Pick a driver</option>
              {drivers.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            {why('driver')}
          </label>
          <label className="block">
            <span className={cx(r.label, 'block mb-1.5')}>Car</span>
            <select className={cx(fieldClass, bad('car'))} value={vehicleId} onChange={(e) => setVehicleId(e.target.value)}>
              <option value="">Pick a car</option>
              {vehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.plate}
                  {v.label ? ` · ${v.label}` : ''}
                </option>
              ))}
            </select>
            {why('car')}
          </label>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="block">
            <span className={cx(r.label, 'block mb-1.5')}>{payer === 'rideshare_cash' ? 'Cash amount' : 'Amount'}</span>
            <input inputMode="decimal" className={cx(fieldClass, 'tabular-nums', bad('amount'))} placeholder="J$" value={amount} onChange={(e) => setAmount(e.target.value)} />
            {why('amount')}
          </label>
          <label className="block">
            <span className={cx(r.label, 'block mb-1.5')}>Litres</span>
            <input inputMode="decimal" className={cx(fieldClass, 'tabular-nums', bad('liters'))} value={liters} onChange={(e) => setLiters(e.target.value)} />
            {why('liters')}
          </label>
          <div>
            <span className={cx(r.label, 'block mb-1.5')}>Price per litre</span>
            <div className={cx(fieldClass, 'flex items-center bg-[#f2f3ff] dark:bg-[#1f1f2a] tabular-nums')}>{ppl ? `J$ ${ppl.toFixed(0)}` : '—'}</div>
            <p className={cx(r.small, r.muted, 'mt-1')}>Works itself out from amount and litres</p>
          </div>
        </div>
        <label className="block">
          <span className={cx(r.label, 'block mb-1.5')}>Odometer</span>
          <input inputMode="numeric" className={cx(fieldClass, 'tabular-nums')} placeholder="km" value={odometer} onChange={(e) => setOdometer(e.target.value.replace(/[^\d.]/g, ''))} />
        </label>
        <div>
          <span className={cx(r.label, 'block mb-1.5')}>Station</span>
          <div className="relative">
            <input className={cx(fieldClass, checkedStation && 'pr-40')} value={station} onChange={(e) => setStation(e.target.value)} placeholder="Station name" aria-label="Station" />
            {checkedStation ? (
              <span className="absolute right-3 top-1/2 -translate-y-1/2">
                <Chip tone="green">Checked station</Chip>
              </span>
            ) : null}
          </div>
          {typeAddress ? (
            <input className={cx(fieldClass, 'mt-2')} value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Address" aria-label="Station address" />
          ) : (
            <button type="button" className={cx(r.btn, 'mt-2')} onClick={() => setTypeAddress(true)}>
              Type the address instead
            </button>
          )}
        </div>
        <label className="block">
          <span className={cx(r.label, 'block mb-1.5')}>Note</span>
          <textarea className={cx(fieldClass, 'min-h-[96px] py-3')} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        {problem ? (
          <p className={cx(r.small, r.red)} role="alert">
            {problem}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}

export function FuelExpenseDeleteDialog({
  tx,
  driverName,
  hasFill,
  deleting,
  onConfirm,
  onClose,
}: {
  tx: FinancialTransaction;
  driverName: string;
  hasFill: boolean;
  deleting: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const amt = jmd(Math.abs(Number(tx.amount) || 0));
  const first = driverName.split(' ')[0] || 'the driver';
  return (
    <Dialog
      title="Delete this fuel expense?"
      subtitle={`${driverName || 'Driver'} · ${dayLabel(txDay(tx))} · ${amt}`}
      onClose={onClose}
      width={480}
      testId="fuel-expense-delete"
      footer={
        <>
          <button type="button" className={r.btn} onClick={onClose} disabled={deleting}>
            Keep it
          </button>
          <button
            type="button"
            className="inline-flex items-center justify-center gap-2 min-h-[44px] sm:min-h-[40px] px-4 rounded-xl bg-[#ba1a1a] text-[#ffffff] text-[14px] font-semibold hover:bg-[#93000a] disabled:opacity-60"
            onClick={onConfirm}
            disabled={deleting}
          >
            {deleting ? 'Deleting…' : hasFill ? 'Delete expense and fill-up' : 'Delete expense'}
          </button>
        </>
      }
    >
      <div className="rounded-2xl border border-[#ffdad6] bg-[#fff5f4] p-4 dark:bg-[#3b1414] dark:border-[#7f1d1d]">
        <p className={cx(r.body, r.red)}>
          {hasFill
            ? `This also deletes the linked fill-up and the ${amt} ${first} is owed for it, so the money stays in line. This can't be undone.`
            : `This removes the accounting line, and any linked fill-up and driver credit if Roam finds one, so the money stays in line. This can't be undone.`}
        </p>
      </div>
    </Dialog>
  );
}

export { linkedFillId };
