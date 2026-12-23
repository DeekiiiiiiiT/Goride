/**
 * Ledgers › Fuel › Fuel expenses (Stitch ledgers_fuel_tab_fuel_expenses_view).
 * Same reads and saves as the old "Accounting" view (FuelExpenseLedgerPage): transactions with fuelExpenseLedger=1,
 * the database's approved/rejected totals, the fill-ups total, edit (saveFuelExpense) and delete (purgeFuelExpense cascade).
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Clock, Download, Fuel, RotateCw, Scale, Search, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../../../services/api';
import { fuelService } from '../../../services/fuelService';
import { purgeFuelExpense, saveFuelExpense } from '../../../services/fuelExpenseMutationService';
import { useLedgerPeriod } from '../../../contexts/LedgerPeriodContext';
import { usePermissions } from '../../../hooks/usePermissions';
import type { FinancialTransaction } from '../../../types/data';
import type { FuelEntry } from '../../../types/fuel';
import { isFuelExpenseLedgerVisibleRow } from '../../../utils/fuelExpenseLedgerFilter';
import { Plate, cx, num, r } from '../../reports/reportsUi';
import { fieldClass } from '../../reports/Overlay';
import { ErrorBox, Paging, Person, Shimmer, StatCard, dayLabel, type DriverOption, type VehicleOption, jmd } from '../ledgerUi';
import { PhoneAlert } from '../../phone/PhoneFrame';
import { PhonePager, PhoneRowCard, phoneListCls, PhoneSearchRow, PhoneStats, QuietLine, SoftChip, deskCard, phoneCard, softPanel, useLedgerMore } from '../ledgerPhone';
import { FuelCardHeader, type FuelView } from './FuelCardHeader';
import { FuelFillSidePanel } from './FuelFillSidePanel';
import {
  FuelExpenseDeleteDialog,
  FuelExpenseEditDialog,
  FuelExpenseSidePanel,
  StatusChip,
  canManualEdit,
  linkedFillId,
  txDay,
  txPaidBy,
  txRejectReason,
  txTypeLabel,
} from './FuelExpensePanels';

const PAGE = 50;

type Page = {
  data: FinancialTransaction[];
  total: number;
  truncated?: boolean;
  totals: { approved: number; rejected: number; pending: number } | null;
};

function csvCell(v: unknown): string {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function FuelExpensesView({
  view,
  onView,
  drivers,
  vehicles,
}: {
  view: FuelView;
  onView: (v: FuelView) => void;
  drivers: DriverOption[];
  vehicles: VehicleOption[];
}) {
  const { period } = useLedgerPeriod();
  const { can } = usePermissions();
  const queryClient = useQueryClient();
  const startDate = period.startDate || '2020-01-01';
  const endDate = period.endDate || new Date().toISOString().slice(0, 10);

  const [page, setPage] = useState(0);
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<FinancialTransaction | null>(null);
  const [openFill, setOpenFill] = useState<FuelEntry | null>(null);
  const [editing, setEditing] = useState<FinancialTransaction | null>(null);
  const [deleting, setDeleting] = useState<FinancialTransaction | null>(null);
  const [busyDelete, setBusyDelete] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => setSearch(searchText.trim()), 300);
    return () => window.clearTimeout(t);
  }, [searchText]);
  useEffect(() => setPage(0), [startDate, endDate, search]);

  const listQuery = useQuery({
    queryKey: ['fuel-expense-ledger', startDate, endDate, page, search],
    queryFn: () =>
      api.getTransactions(undefined, {
        startDate,
        endDate,
        limit: PAGE,
        offset: page * PAGE,
        fuelExpenseLedger: true,
        search: search || undefined,
      }) as Promise<Page>,
    staleTime: 30_000,
  });
  const fillsQuery = useQuery({
    queryKey: ['fuel-fills-tieout', startDate, endDate],
    queryFn: () => fuelService.getFuelAmountSum({ startDate, endDate }),
    enabled: Boolean(startDate && endDate),
    staleTime: 30_000,
  });

  const rows = useMemo(() => (listQuery.data?.data ?? []).filter((t) => isFuelExpenseLedgerVisibleRow(t)), [listQuery.data]);
  const total = listQuery.data?.total ?? rows.length;
  const totals = listQuery.data?.totals ?? null;
  const fills = fillsQuery.data ?? 0;
  const counts = useMemo(() => {
    const c = { approved: 0, rejected: 0 };
    for (const t of rows) {
      if (t.status === 'Approved') c.approved += 1;
      else if (t.status === 'Rejected') c.rejected += 1;
    }
    return c;
  }, [rows]);

  const nameOf = useMemo(() => {
    const m = new Map(drivers.map((d) => [d.id, d.name]));
    return (t: FinancialTransaction) => (t.driverId && m.get(String(t.driverId))) || t.driverName || '';
  }, [drivers]);
  const carOf = useMemo(() => {
    const m = new Map(vehicles.map((v) => [v.id, v]));
    return (id?: string | null) => (id ? m.get(String(id)) : undefined);
  }, [vehicles]);

  const canEdit = can('fuel.edit_entry');
  const canDelete = can('fuel.delete_entry');

  async function refresh() {
    await Promise.all([listQuery.refetch(), fillsQuery.refetch()]);
  }

  async function exportCsv() {
    setExporting(true);
    try {
      const collected: FinancialTransaction[] = [];
      let offset = 0;
      let all = Infinity;
      while (offset < all && offset < 5000) {
        const res = (await api.getTransactions(undefined, {
          startDate,
          endDate,
          limit: 100,
          offset,
          fuelExpenseLedger: true,
          search: search || undefined,
        })) as { data: FinancialTransaction[]; total: number };
        collected.push(...(res.data ?? []).filter((t) => isFuelExpenseLedgerVisibleRow(t)));
        all = res.total ?? collected.length;
        if (!res.data?.length) break;
        offset += res.data.length;
      }
      const lines = ['Date,Driver,Car,Station,Type,Amount,Status,Note'];
      for (const t of collected) {
        lines.push(
          [
            txDay(t),
            nameOf(t) || t.driverId || '',
            carOf(t.vehicleId)?.plate || t.vehiclePlate || '',
            t.vendor || '',
            txTypeLabel(t),
            Math.abs(Number(t.amount) || 0),
            t.status || '',
            t.description || '',
          ]
            .map(csvCell)
            .join(','),
        );
      }
      const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `fuel-expenses-${startDate}-${endDate}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
      toast.success(`Downloaded ${num(collected.length)} lines`);
    } catch (err) {
      toast.error(err instanceof Error ? `The download failed: ${err.message}` : 'The download failed');
    } finally {
      setExporting(false);
    }
  }

  async function handleSave(data: FinancialTransaction) {
    const result = await saveFuelExpense(data, { previous: editing });
    const bits: string[] = ['Fuel expense saved'];
    if (result.syncedFuelEntryId) bits.push('linked fill-up updated');
    if (result.removedFuelCreditId) bits.push("driver's credit removed");
    toast.success(bits.join(' — '));
    setEditing(null);
    setOpen(null);
    await queryClient.invalidateQueries({ queryKey: ['fuel-expense-ledger'] });
    await queryClient.invalidateQueries({ queryKey: ['ledger', 'fuel'] });
    await queryClient.invalidateQueries({ queryKey: ['fuel-fills-tieout'] });
  }

  async function confirmDelete() {
    if (!deleting) return;
    setBusyDelete(true);
    try {
      const result = await purgeFuelExpense(deleting, { cascade: true });
      const n = result.deletedTransactionIds.length;
      toast.success(result.deletedFuelEntryId ? `Deleted the expense and its fill-up (${n} ${n === 1 ? 'line' : 'lines'})` : `Deleted ${n} ${n === 1 ? 'line' : 'lines'}`);
      setDeleting(null);
      setOpen(null);
      await queryClient.invalidateQueries({ queryKey: ['fuel-expense-ledger'] });
      await queryClient.invalidateQueries({ queryKey: ['ledger', 'fuel'] });
    await queryClient.invalidateQueries({ queryKey: ['fuel-fills-tieout'] });
    } catch (e: unknown) {
      toast.error(e instanceof Error ? `It wasn't deleted: ${e.message}` : "It wasn't deleted");
    } finally {
      setBusyDelete(false);
    }
  }

  const busy = listQuery.isLoading;
  const sv = (v: React.ReactNode) => (busy ? <span className={cx(r.skeleton, 'inline-block h-7 w-24 align-middle')} /> : v);
  const diff = fills - (totals?.approved ?? 0);

  // Phone: Refresh, Export and the other numbers sit in the page's ⋯ sheet.
  useLedgerMore('fuel', {
    actions: [
      { id: 'refresh', label: 'Refresh', icon: <RotateCw />, onClick: () => void refresh() },
      {
        id: 'export',
        label: exporting ? 'Getting the file…' : 'Export',
        icon: <Download />,
        onClick: () => void exportCsv(),
        disabled: exporting || total === 0,
      },
    ],
    numbers: [
      {
        label: 'Rejected',
        value: totals ? jmd(totals.rejected) : '—',
        sub: total > PAGE ? 'This week' : `${num(counts.rejected)} ${counts.rejected === 1 ? 'line' : 'lines'}`,
      },
      { label: 'Fill-ups this week', value: fillsQuery.isLoading ? '…' : jmd(fills), sub: 'From the Fill-ups view' },
    ],
  });

  return (
    <section className={cx(deskCard, 'lg:overflow-hidden space-y-4 lg:space-y-0', r.text)} data-testid="fuel-expenses">
      <FuelCardHeader
        view={view}
        onView={onView}
        note="Fuel claims and expenses that were approved or rejected. This is the money side of the fill-ups."
        buttons={
          <>
            <button type="button" className={r.btn} onClick={() => void refresh()}>
              <RotateCw className={cx('w-4 h-4', listQuery.isFetching && 'animate-spin')} /> Refresh
            </button>
            <button type="button" className={r.btn} onClick={() => void exportCsv()} disabled={exporting || total === 0}>
              <Download className="w-4 h-4" /> {exporting ? 'Getting the file…' : 'Export'}
            </button>
          </>
        }
      />

      {/* Phone (Stitch file 13 screen 74): search, three number cards. */}
      <div className="space-y-4 max-md:hidden lg:hidden">
        <PhoneSearchRow value={searchText} onChange={setSearchText} placeholder="Search station or note" />
        <PhoneStats
          items={[
            {
              label: 'Approved',
              value: sv(totals ? jmd(totals.approved) : '—'),
              sub: total > PAGE ? 'This week' : `${num(counts.approved)} ${counts.approved === 1 ? 'line' : 'lines'}`,
              valueClass: 'text-[#047857] dark:text-[#6ee7b7]',
              tone: 'good',
            },
            {
              label: 'Waiting',
              value: sv(totals ? jmd(totals.pending) : '—'),
              sub: totals && totals.pending > 0 ? 'Waiting for a decision' : 'Nothing waiting',
              valueClass: totals && totals.pending > 0 ? 'text-[#b45309] dark:text-[#fcd34d]' : undefined,
              tone: totals && totals.pending > 0 ? 'warn' : undefined,
            },
            { label: 'Rejected', value: sv(totals ? jmd(totals.rejected) : '—'), slimOnly: true },
            { label: 'Fill-ups minus approved', short: 'Fill-ups less approved', value: sv(totals ? jmd(diff) : '—'), sub: 'Gas card and company fills are not paid back' },
          ]}
        />
        {total > 0 && !busy ? (
          <QuietLine>
            Showing {num(page * PAGE + 1)}–{num(Math.min(total, (page + 1) * PAGE))} of {num(total)} lines · Page {page + 1} of{' '}
            {Math.max(1, Math.ceil(total / PAGE))}
          </QuietLine>
        ) : null}
      </div>

      <div className="hidden lg:block px-4 sm:px-8 pt-5">
        <label className="relative block max-w-[420px]">
          <span className="sr-only">Search station or note</span>
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#777587]" aria-hidden="true" />
          <input className={cx(fieldClass, 'pl-10')} placeholder="Search station or note" value={searchText} onChange={(e) => setSearchText(e.target.value)} />
        </label>
      </div>

      {listQuery.data?.truncated ? (
        <PhoneAlert id="fuel-expense-totals" tone="warning" title="The totals could not be worked out for the whole week" body="The list is still complete.">
          <p className={cx(r.small, r.amber, 'lg:px-8 lg:pt-3')}>The totals could not be worked out for the whole week. The list is still complete.</p>
        </PhoneAlert>
      ) : null}

      <div className="hidden lg:grid gap-4 lg:grid-cols-5 px-8 py-6">
        <StatCard
          icon={<CheckCircle2 className="w-5 h-5" />}
          tone={r.tone.green}
          label="Approved"
          value={sv(totals ? jmd(totals.approved) : '—')}
          sub={total > PAGE ? 'This week' : `${num(counts.approved)} ${counts.approved === 1 ? 'line' : 'lines'}`}
        />
        <StatCard
          icon={<XCircle className="w-5 h-5" />}
          tone={r.tone.red}
          label="Rejected"
          value={sv(totals ? jmd(totals.rejected) : '—')}
          sub={total > PAGE ? 'This week' : `${num(counts.rejected)} ${counts.rejected === 1 ? 'line' : 'lines'}`}
        />
        <StatCard
          icon={<Clock className="w-5 h-5" />}
          tone={r.tone.amber}
          label="Waiting"
          value={sv(totals ? jmd(totals.pending) : '—')}
          sub={totals && totals.pending > 0 ? 'Waiting for a decision' : 'Nothing waiting'}
        />
        <StatCard
          icon={<Fuel className="w-5 h-5" />}
          tone={r.tone.amber}
          label="Fill-ups this week"
          value={fillsQuery.isLoading ? <span className={cx(r.skeleton, 'inline-block h-7 w-24 align-middle')} /> : jmd(fills)}
          sub="From the Fill-ups view"
        />
        <StatCard
          icon={<Scale className="w-5 h-5" />}
          tone={r.tone.grey}
          label="Fill-ups minus approved"
          value={sv(totals ? jmd(diff) : '—')}
          sub="Gas card and company fills are not paid back"
        />
      </div>

      {listQuery.isError ? (
        <div className="lg:px-8 lg:pb-8">
          <ErrorBox title="Couldn't load the fuel expenses" error={listQuery.error} onRetry={() => void refresh()} />
        </div>
      ) : busy ? (
        <div className="lg:px-8 lg:pb-8">
          <Shimmer rows={4} />
        </div>
      ) : rows.length === 0 ? (
        <div className={cx(phoneCard, 'text-center lg:rounded-none lg:border-0 lg:bg-transparent dark:lg:bg-transparent lg:shadow-none lg:px-8 lg:pb-10 lg:pt-2')}>
          <span className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-[#fef3c7] text-[#d97706] dark:bg-[#3a2a0a] dark:text-[#fcd34d]">
            <Fuel className="w-6 h-6" aria-hidden="true" />
          </span>
          <h3 className={cx(r.h3, 'mt-4')}>{search ? 'Nothing matches that search' : 'No fuel expenses this week'}</h3>
          <p className={cx(r.body, r.muted, 'mt-1')}>
            {search ? 'Try another station or word from the note.' : 'Approved and rejected fuel claims for this week show here.'}
          </p>
          {search ? (
            <button
              type="button"
              className={cx(r.btn, 'mt-5')}
              onClick={() => {
                setSearchText('');
                setSearch('');
              }}
            >
              Clear search
            </button>
          ) : null}
        </div>
      ) : (
        <>
          <div className="hidden lg:block overflow-x-auto border-t border-[#c7c4d8]/60 dark:border-[#2a2a35]">
            <table className="w-full min-w-[960px]">
              <thead className="bg-[#f2f3ff] dark:bg-[#1f1f2a]">
                <tr>
                  {['Date', 'Driver', 'Car', 'Station', 'Type'].map((h) => (
                    <th key={h} className={cx(r.th, 'first:pl-4 sm:first:pl-8')}>
                      {h}
                    </th>
                  ))}
                  <th className={cx(r.th, 'text-right')}>Amount</th>
                  <th className={cx(r.th, 'pr-4 sm:pr-8')}>Status</th>
                </tr>
              </thead>
              <tbody className={cx(listQuery.isFetching && 'opacity-70 transition-opacity')}>
                {rows.map((t) => {
                  const name = nameOf(t);
                  const plate = carOf(t.vehicleId)?.plate || t.vehiclePlate;
                  const reason = t.status === 'Rejected' ? txRejectReason(t) : null;
                  return (
                    <tr
                      key={t.id}
                      className={cx(r.row, 'cursor-pointer hover:bg-[#f2f3ff]/70 dark:hover:bg-[#1f1f2a] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#4f46e5]')}
                      tabIndex={0}
                      aria-label="Open this fuel expense"
                      onClick={() => setOpen(t)}
                      onKeyDown={(ev) => {
                        if (ev.key === 'Enter' || ev.key === ' ') {
                          ev.preventDefault();
                          setOpen(t);
                        }
                      }}
                    >
                      <td className={cx(r.td, 'first:pl-4 sm:first:pl-8 whitespace-nowrap')}>{dayLabel(txDay(t))}</td>
                      <td className={r.td}>{name ? <Person name={name} /> : <span className={r.faint}>—</span>}</td>
                      <td className={r.td}>{plate ? <Plate plate={plate} /> : <span className={r.faint}>—</span>}</td>
                      <td className={r.td}>{t.vendor || <span className={r.faint}>—</span>}</td>
                      <td className={cx(r.td, r.muted)}>{txTypeLabel(t)}</td>
                      <td className={cx(r.td, 'text-right font-semibold whitespace-nowrap')}>{jmd(Math.abs(Number(t.amount) || 0))}</td>
                      <td className={cx(r.td, 'pr-4 sm:pr-8')}>
                        <StatusChip status={t.status} />
                        {reason ? <span className={cx('block mt-1', r.small, r.muted)}>{reason}</span> : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <ul className={cx('lg:hidden space-y-4', phoneListCls, listQuery.isFetching && 'opacity-70 transition-opacity')} aria-label="Fuel expenses">
            {rows.map((t) => {
              const name = nameOf(t);
              const plate = carOf(t.vehicleId)?.plate || t.vehiclePlate;
              const reason = t.status === 'Rejected' ? txRejectReason(t) : null;
              return (
                <PhoneRowCard
                  key={t.id}
                  testId="fuel-expense-card"
                  highlight={open?.id === t.id}
                  when={dayLabel(txDay(t))}
                  amount={jmd(Math.abs(Number(t.amount) || 0))}
                  name={name || undefined}
                  plate={plate || null}
                  lines={
                    <div className={cx(softPanel, 'px-3 py-2.5 text-[13px] leading-5 text-[#475569] dark:text-slate-300')}>
                      <p>
                        {t.vendor || '—'} · {txTypeLabel(t)}
                      </p>
                      <p>Paid by {txPaidBy(t)}</p>
                    </div>
                  }
                  chips={
                    <>
                      <SoftChip tone={t.status === 'Approved' ? 'green' : t.status === 'Rejected' ? 'red' : 'amber'}>
                        {t.status === 'Approved' ? 'Approved' : t.status === 'Rejected' ? 'Rejected' : 'Waiting'}
                      </SoftChip>
                      {reason ? <span className="self-center text-[13px] text-[#64748b] dark:text-slate-400">{reason}</span> : null}
                    </>
                  }
                  slimLine={[t.vendor, txTypeLabel(t), reason].filter(Boolean).join(' · ')}
                  slimChips={
                    <SoftChip tone={t.status === 'Approved' ? 'green' : t.status === 'Rejected' ? 'red' : 'amber'}>
                      {t.status === 'Approved' ? 'Approved' : t.status === 'Rejected' ? 'Rejected' : 'Waiting'}
                    </SoftChip>
                  }
                  action="View expense"
                  onOpen={() => setOpen(t)}
                />
              );
            })}
          </ul>
          <div className="lg:hidden">
            <PhonePager page={page} pageSize={PAGE} total={total} noun="lines" onPage={setPage} />
          </div>

          <div className="hidden lg:block">
            <Paging page={page} pageSize={PAGE} total={total} noun="lines" onPage={setPage} />
          </div>
        </>
      )}

      {open && !editing && !deleting && !openFill ? (
        <FuelExpenseSidePanel
          tx={open}
          driverName={nameOf(open)}
          car={carOf(open.vehicleId)}
          canEdit={canEdit && canManualEdit(open)}
          canDelete={canDelete}
          onEdit={() => setEditing(open)}
          onDelete={() => setDeleting(open)}
          onOpenFill={(f) => setOpenFill(f)}
          onClose={() => setOpen(null)}
        />
      ) : null}
      {openFill ? (
        <FuelFillSidePanel
          entry={openFill}
          driverName={(openFill.driverId && drivers.find((d) => d.id === openFill.driverId)?.name) || (openFill as { driverName?: string }).driverName || ''}
          car={carOf(openFill.vehicleId)}
          onClose={() => setOpenFill(null)}
        />
      ) : null}
      {editing ? (
        <FuelExpenseEditDialog tx={editing} drivers={drivers} vehicles={vehicles} onSave={handleSave} onClose={() => setEditing(null)} />
      ) : null}
      {deleting ? (
        <FuelExpenseDeleteDialog
          tx={deleting}
          driverName={nameOf(deleting)}
          hasFill={Boolean(linkedFillId(deleting))}
          deleting={busyDelete}
          onConfirm={() => void confirmDelete()}
          onClose={() => setDeleting(null)}
        />
      ) : null}
    </section>
  );
}
