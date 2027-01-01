/** Rentals: Calendar, Bookings, Renters and Prices, and everything that opens from them (docs/plans/fleet-rental.md section 6). */
import React, { lazy, Suspense } from 'react';
import { usePermissions } from '../../hooks/usePermissions';
import { useBusinessConfig } from '../auth/BusinessConfigContext';
import { useServiceLineScope } from '../../contexts/ServiceLineScopeContext';
import { PhoneAlert, PhoneFixed, PhoneTitle, NotOnPhone, PageAlerts } from '../phone/PhoneFrame';
import { PillTabs } from '../money/moneyLook';
import { StateEmpty, StateError, StateLoading } from '../vehicles/maintenance-logging/maintLook';
import { RentalBookings } from './RentalBookings';
import { RentalCalendar } from './RentalCalendar';
import { RentalPrices } from './RentalPrices';
import { Renters } from './Renters';
import { headingFont } from './rentalLook';
import { plural } from './rentalTime';
import { useSendWaiting } from './checkStore';
import { useRental, useRentalRoute } from './rentalUse';

const NewBooking = lazy(() => import('./NewBooking').then((m) => ({ default: m.NewBooking })));
const RentalPage = lazy(() => import('./RentalPage').then((m) => ({ default: m.RentalPage })));
const RenterPage = lazy(() => import('./RenterPage').then((m) => ({ default: m.RenterPage })));
const RentalSettings = lazy(() => import('./RentalSettings').then((m) => ({ default: m.RentalSettings })));

export type RentalTab = 'calendar' | 'bookings' | 'renters' | 'prices';
const TABS: Array<{ id: RentalTab; label: string }> = [
  { id: 'calendar', label: 'Calendar' },
  { id: 'bookings', label: 'Bookings' },
  { id: 'renters', label: 'Renters' },
  { id: 'prices', label: 'Prices' },
];

export function RentalsPage({ onNavigate }: { onNavigate: (page: string) => void }) {
  const { at, go, back } = useRentalRoute();
  const { can } = usePermissions();
  const { rentalVisible } = useServiceLineScope();
  const { isLoading, linesUnsure, refreshConfig } = useBusinessConfig();
  useSendWaiting();
  if (!rentalVisible) {
    if (isLoading) return <><PhoneTitle title="Rentals" /><StateLoading /></>;
    if (linesUnsure) return <><PhoneTitle title="Rentals" /><StateError title="Rentals didn't load" message="Check your signal and try again." onRetry={() => void refreshConfig()} /></>;
    return <><PhoneTitle title="Rentals" /><StateEmpty icon="key" title="Rental isn't on for this company" message="The owner can add it in Settings, under Your platforms." /></>;
  }
  const one = (() => {
    if (at.has('new') && can('rentals.manage')) return <NewBooking vehicleId={at.get('vehicle')} day={at.get('day')} renterId={at.get('with')} onClose={() => back({ tab: 'calendar' })} onSaved={(id) => go({ rental: id }, { replace: true })} />;
    const rental = at.get('rental');
    if (rental) return <RentalPage key={rental} id={rental} onNavigate={onNavigate} />;
    const renter = at.get('renter');
    if (renter) return <RenterPage key={renter} id={renter} />;
    if (at.has('settings')) return <RentalSettings onBack={() => back({ tab: 'prices' })} />;
    return null;
  })();
  if (one) return <Suspense fallback={<StateLoading />}>{one}</Suspense>;
  return <Tabs tab={TABS.find((t) => t.id === at.get('tab'))?.id ?? 'calendar'} onNavigate={onNavigate} />;
}

function Tabs({ tab, onNavigate }: { tab: RentalTab; onNavigate: (page: string) => void }) {
  const { go } = useRentalRoute();
  const counts = useRental('counts', {}, { every: 60_000, keep: true }).data;
  // Where each tab puts its own buttons, beside the page name on big screens.
  const [actions, setActions] = React.useState<HTMLElement | null>(null);
  const page = { onNavigate, actions, counts };
  return (
    <div className="space-y-5" data-testid="rentals">
      <PhoneTitle title="Rentals" />
      {counts?.overdue ? (
        <PhoneAlert id="rentals-overdue" tone="danger" title={plural(counts.overdue, 'car is overdue', 'cars are overdue')} actionLabel="Open" onAction={() => go({ tab: 'bookings', status: 'overdue' })} wide="header" />
      ) : null}
      {counts?.toCheck ? (
        <PhoneAlert id="rentals-to-check" tone="warning" title={plural(counts.toCheck, 'thing to check', 'things to check')} body="Tolls, costs to come and bookings whose car isn't free." actionLabel="Open" onAction={() => go({ tab: 'bookings', status: 'to_check' })} wide="header" />
      ) : null}
      {counts?.toSettle ? (
        <PhoneAlert id="rentals-to-settle" tone="info" title={plural(counts.toSettle, 'booking with money to settle', 'bookings with money to settle')} actionLabel="Open" onAction={() => go({ tab: 'bookings', status: 'to_settle' })} wide="header" />
      ) : null}
      <NotOnPhone>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-[36px] font-extrabold leading-[44px] tracking-[-0.02em] text-[#0b1026]" style={headingFont}>Rentals</h1>
          <div className="flex flex-wrap items-center gap-3"><PageAlerts /><div ref={setActions} className="flex flex-wrap items-center gap-3" /></div>
        </div>
      </NotOnPhone>
      <PhoneFixed order={-5}>
        <PillTabs<RentalTab> label="Rentals" value={tab} onChange={(t) => go({ tab: t })} items={TABS} className="max-md:flex max-md:w-full max-md:[&>button]:min-h-12 max-md:[&>button]:flex-1 max-md:[&>button]:px-2" />
      </PhoneFixed>
      {tab === 'calendar' ? <RentalCalendar {...page} /> : tab === 'bookings' ? <RentalBookings {...page} /> : tab === 'renters' ? <Renters {...page} /> : <RentalPrices {...page} />}
    </div>
  );
}
