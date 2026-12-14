import React, { useMemo, useState } from 'react';
import type { CourierComplianceBlocker } from '@roam/types/courier';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, CloudOff, Package, Search } from 'lucide-react';
import { api } from '../../services/api';
import { DriverAvatar, StatusChip } from '../drivers/look/lookPieces';
import '../drivers/look/driversLook.css';
import { WorkforceInvitePanel, WorkforcePendingInvites } from '../workforce/WorkforceInvitePanel';
import { CourierDetailSheet } from './CourierDetailSheet';

export interface CourierProfile {
  id: string;
  name: string;
  status: string;
  phone?: string;
  email?: string;
  totalDeliveries?: number;
  complianceBlockers?: CourierComplianceBlocker[];
}

const BLOCKER_LABELS: Partial<Record<CourierComplianceBlocker, string>> = {
  onboarding_incomplete: 'Onboarding',
  background_check_not_approved: 'Background check',
  license_missing: 'License',
  vehicle_missing: 'Vehicle',
  insurance_missing: 'Insurance',
  account_suspended: 'Suspended',
};

function normalizeCourier(row: Record<string, unknown>): CourierProfile {
  return {
    id: String(row.id ?? ''),
    name:
      (typeof row.name === 'string' && row.name.trim()) ||
      (typeof row.driverName === 'string' && row.driverName.trim()) ||
      'Unknown Courier',
    status: (typeof row.status === 'string' && row.status) || 'Active',
    phone: typeof row.phone === 'string' ? row.phone : undefined,
    email: typeof row.email === 'string' ? row.email : undefined,
    totalDeliveries: typeof row.totalTrips === 'number' ? row.totalTrips : undefined,
    complianceBlockers: Array.isArray(row.complianceBlockers)
      ? (row.complianceBlockers as CourierComplianceBlocker[])
      : undefined,
  };
}

/** "Ready to work" cell: what still stops this courier, or a green Ready. */
function Compliance({ blockers }: { blockers?: CourierComplianceBlocker[] }) {
  if (!blockers?.length) return <span className="rfd-chip rfd-chip-good">Ready</span>;
  const labels = blockers.map((b) => BLOCKER_LABELS[b] ?? b);
  const shown = labels.slice(0, 2);
  const more = labels.length - shown.length;
  return (
    <span className="rfd-chip rfd-chip-warn" title={labels.join(', ')}>
      Needs {shown.join(', ')}
      {more > 0 ? ` +${more}` : ''}
    </span>
  );
}

/** Standalone page or embedded tab under Drivers (`embedded`). */
export function CouriersPage({ embedded = false }: { embedded?: boolean }) {
  const [search, setSearch] = useState('');
  const [selectedCourier, setSelectedCourier] = useState<CourierProfile | null>(null);

  const { data: couriers = [], isLoading, isError, refetch } = useQuery({
    queryKey: ['couriers', 'rush'],
    queryFn: async () => {
      const drivers = await api.getDrivers();
      return (Array.isArray(drivers) ? drivers : [])
        .filter((d) => {
          const lines = (d as { serviceLines?: string[] }).serviceLines;
          return lines?.includes('rush_delivery');
        })
        .map((d) => normalizeCourier(d as Record<string, unknown>))
        .filter((c) => c.id);
    },
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return couriers;
    return couriers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone?.toLowerCase().includes(q) ||
        c.email?.toLowerCase().includes(q),
    );
  }, [couriers, search]);

  return (
    <div className="rfd space-y-6">
      {!embedded ? (
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="hidden md:block">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
              Couriers
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Delivery workforce — invite couriers to join your fleet on Roam Rush Courier.
            </p>
          </div>
          <WorkforceInvitePanel
            variant="button"
            serviceLine="rush_delivery"
            inviteButtonLabel="Invite courier"
            dialogTitle="Invite a courier"
            dialogDescription="Invite by the courier’s Roam Tag (in-app Accept/Decline), or generate a shareable code. Roam reviews and approves all couriers before they can go online."
          />
        </div>
      ) : null}

      <WorkforcePendingInvites serviceLine="rush_delivery" />

      <label className="relative block md:max-w-md">
        <span className="sr-only">Search couriers</span>
        <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[var(--rfd-muted)]" aria-hidden="true" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search couriers"
          className="rfd-input !pl-12"
        />
      </label>

      {isError ? (
        <div role="alert" className="rfd-card flex flex-col items-center gap-3 px-6 py-10 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-rose-50 text-rose-600" aria-hidden="true">
            <CloudOff className="h-7 w-7" />
          </span>
          <p className="rfd-h3">Couldn&apos;t load couriers</p>
          <p className="text-[15px] text-[var(--rfd-body)]">Nothing has changed. Try again.</p>
          <button type="button" className="rfd-btn rfd-btn-primary w-full md:w-auto" onClick={() => void refetch()}>
            Try again
          </button>
        </div>
      ) : isLoading ? (
        <div className="space-y-3" aria-busy="true">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="rfd-card flex items-center gap-3 p-5" aria-hidden="true">
              <span className="rfd-skel h-11 w-11 rounded-full" />
              <span className="rfd-skel h-4 w-40" />
              <span className="rfd-skel ml-auto h-6 w-16 rounded-full" />
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rfd-card flex flex-col items-center gap-3 px-6 py-10 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-indigo-50 text-indigo-600" aria-hidden="true">
            {search.trim() ? <Search className="h-7 w-7" /> : <Package className="h-7 w-7" />}
          </span>
          {search.trim() ? (
            <>
              <p className="rfd-h3">No couriers match &quot;{search.trim()}&quot;</p>
              <p className="text-[15px] text-[var(--rfd-body)]">Check the spelling, or clear the search.</p>
              <button type="button" className="rfd-btn rfd-btn-secondary w-full md:w-auto" onClick={() => setSearch('')}>
                Clear search
              </button>
            </>
          ) : (
            <>
              <p className="rfd-h3">No couriers yet</p>
              <p className="text-[15px] text-[var(--rfd-body)]">Invite a courier with their Roam Tag or an invite code.</p>
            </>
          )}
        </div>
      ) : (
        <>
          {/* Phone: short cards; a tap opens the courier. */}
          <ul className="space-y-3 md:hidden">
            {filtered.map((courier) => (
              <li key={courier.id}>
                <button
                  type="button"
                  className="rfd-card flex w-full items-center gap-3 p-4 text-left"
                  onClick={() => setSelectedCourier(courier)}
                >
                  <DriverAvatar id={courier.id} name={courier.name} inactive={courier.status.toLowerCase() === 'inactive'} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[16px] font-semibold text-[var(--rfd-ink)]">{courier.name}</span>
                    <span className="mt-1 flex flex-wrap items-center gap-2">
                      <StatusChip status={courier.status} />
                      <Compliance blockers={courier.complianceBlockers} />
                    </span>
                  </span>
                  <ChevronRight className="h-5 w-5 shrink-0 text-[var(--rfd-muted)]" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>

          {/* Tablet and desktop: one table in a card. */}
          <div className="rfd-card hidden overflow-hidden !p-0 md:block">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-[var(--rfd-line)] text-[13px] font-semibold text-[var(--rfd-muted)]">
                  <th scope="col" className="px-5 py-3.5">Courier</th>
                  <th scope="col" className="px-3 py-3.5">Status</th>
                  <th scope="col" className="px-3 py-3.5">Ready to work</th>
                  <th scope="col" className="hidden px-3 py-3.5 lg:table-cell">Phone</th>
                  <th scope="col" className="px-5 py-3.5 text-right">Deliveries</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((courier) => (
                  <tr
                    key={courier.id}
                    className="rfd-row h-[68px] cursor-pointer border-b border-[var(--rfd-line-soft)] last:border-b-0"
                    onClick={() => setSelectedCourier(courier)}
                    tabIndex={0}
                    aria-label={`Open ${courier.name}`}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget) return;
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedCourier(courier);
                      }
                    }}
                  >
                    <td className="px-5 py-3">
                      <span className="flex min-w-0 items-center gap-3">
                        <DriverAvatar id={courier.id} name={courier.name} size={40} inactive={courier.status.toLowerCase() === 'inactive'} />
                        <span className="truncate text-[15px] font-semibold text-[var(--rfd-ink)]">{courier.name}</span>
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <StatusChip status={courier.status} />
                    </td>
                    <td className="px-3 py-3">
                      <Compliance blockers={courier.complianceBlockers} />
                    </td>
                    <td className="hidden px-3 py-3 text-[14px] text-[var(--rfd-body)] lg:table-cell">{courier.phone ?? '—'}</td>
                    <td className="rfd-num px-5 py-3 text-right text-[15px] text-[var(--rfd-ink)]">{courier.totalDeliveries ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <CourierDetailSheet
        courier={selectedCourier}
        open={selectedCourier !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedCourier(null);
        }}
      />
    </div>
  );
}
