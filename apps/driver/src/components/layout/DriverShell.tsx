import React, { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { syncCatalog } from '@roam/api-client';
import { useDriver } from '../../contexts/DriverContext';
import { useAuth } from '../../contexts/AuthContext';
import { RideDispatchProvider } from '../../contexts/RideDispatchContext';
import { DispatchConfigProvider, RIDESHARE_DISPATCH_CONFIG } from '@roam/hauler-dispatch';
import { getBottomNavItems, getNavigationItems } from '../../config/navigation';
import { TollDisputesPage } from '../tolls/TollDisputesPage';
import { useDriverTollDisputes } from '../tolls/driverTollDisputes';
import { Car, CheckCircle2, ChevronRight, LogOut, Menu, X } from 'lucide-react';
import { ThemeToggleButton } from './ThemeToggleButton';
import { cn } from '@roam/ui';
import { AnnouncementBanner } from './AnnouncementBanner';
import { OfflineStatusIndicator } from '../offline/OfflineStatusIndicator';
import { SignalChipRow } from '../offline/SignalChip';
import { SignInAgainCard } from '../offline/SignInAgain';

import { DriverMintHome } from '../home/DriverMintHome';
import { IndependentEarningsPage } from '../independent/IndependentEarningsPage';
import { IndependentProfilePage } from '../independent/IndependentProfilePage';
import { IndependentProfileDocumentsPage } from '../independent/IndependentProfileDocumentsPage';
import { IndependentTripsPage } from '../independent/IndependentTripsPage';
import { DriverExpenses } from '../fleet/DriverExpenses';
import { FleetSettlementPage } from '../fleet/FleetSettlementPage';
import { WeeklyCheckInModal } from '../fleet/WeeklyCheckInModal';
import { useCurrentDriver } from '../../hooks/useCurrentDriver';
import { useWeeklyCheckIn } from '../../hooks/useWeeklyCheckIn';
import { resolveVehicleIdForDriver } from '../../utils/resolveDriverVehicleId';
import {
  getCameraResumeTarget,
  type CaptureFlowId,
} from '../../utils/nativePhotoCapture';

import { MyVehicle } from '../independent/MyVehicle';
import { CarKitPage } from '../car-kit/CarKitPage';
import { TaxCenter } from '../independent/TaxCenter';
import { InsuranceCenter } from '../independent/InsuranceCenter';
import { DriverTripRequestOverlay } from '../rides/DriverTripRequestOverlay';
import { DriverEnRouteOverlay } from '../rides/DriverEnRouteOverlay';
import { DriverOnTripOverlay } from '../rides/DriverOnTripOverlay';
import { DriverCashSettlementOverlay } from '../rides/DriverCashSettlementOverlay';
import { DriverDigitalTripCompleteOverlay } from '../rides/DriverDigitalTripCompleteOverlay';
import { DriverArrivedPickupOverlay } from '../rides/DriverArrivedPickupOverlay';
import { DriverSettingsPage } from '../settings/DriverSettingsPage';
import { DriverFleetInvitesPage } from '../fleet/DriverFleetInvitesPage';
import { useSignOutWithSavedWork } from '../offline/SignOutSavedWorkSheet';
import { useOffline } from '../providers/OfflineProvider';
import type { HandoverSaveInput } from '../fleet/WeeklyCheckInModal';
import { HANDOVER_DRAFT_REF, loadHandoverDraft, weekStartOf } from '../fleet/handover/handoverDraft';

export function DriverShell() {
  const { mode, isFleetDriver, fleet, loading, profile } = useDriver();
  const { user } = useAuth();
  // 4.10: one sign-out path; with saved work on the phone it opens the "Sign out?" sheet first.
  const { requestSignOut, sheet: signOutSheet } = useSignOutWithSavedWork();
  const { driverRecord } = useCurrentDriver();
  const {
    needsCheckIn,
    custodyStatus,
    custodyKnown,
    vehicleId: custodyVehicleId,
    vehicleLabel: custodyVehicleLabel,
    isLoading: checkInHookLoading,
    markSavedOnPhone,
  } = useWeeklyCheckIn(driverRecord?.id || user?.id);
  const { isOnline, addToQueue, items: phoneItems, queue: phoneQueue } = useOffline();
  // P1.2: a hand-over already on this phone (waiting, or sent for the fleet to check) is not asked again.
  const handoverOnPhone = (phoneItems ?? phoneQueue).some(
    (i) => i.type === 'SUBMIT_HANDOVER' && i.outboxState !== 'sent',
  );
  const handoverWaiting = (phoneItems ?? phoneQueue).some(
    (i) => i.type === 'SUBMIT_HANDOVER' && (i.outboxState === undefined || i.outboxState === 'waiting' || i.outboxState === 'needs_look'),
  );

  const [currentPage, setCurrentPage] = useState(() => {
    // Deep link: /car-kit opens My car kit directly (links from Fleet, e2e done-tests).
    if (typeof window !== 'undefined' && window.location.pathname.replace(/\/+$/, '') === '/car-kit') {
      return 'car-kit';
    }
    return 'dashboard';
  });
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const menuCloseRef = useRef<HTMLButtonElement>(null);
  // Menu is a modal: focus goes in, Escape closes, focus returns to the Menu button.
  useEffect(() => {
    if (!menuOpen) return;
    menuCloseRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    const opener = menuButtonRef.current;
    return () => {
      window.removeEventListener('keydown', onKey);
      opener?.focus();
    };
  }, [menuOpen]);
  const [expensesMode, setExpensesMode] = useState<'view' | 'log'>('view');
  // Bumped each time Expenses opens from the menu, so it opens fresh on the list even when it
  // is already the page (e.g. after a fill was saved).
  const [expensesOpenCount, setExpensesOpenCount] = useState(0);
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [checkInSubmitting, setCheckInSubmitting] = useState(false);
  /** Camera process-death resume — open the right expense step once. */
  const [cameraResume, setCameraResume] = useState<CaptureFlowId | null>(null);
  const cameraResumeRoutedRef = useRef(false);
  const bottomNavItems = getBottomNavItems();
  // Toll disputes (UI2): the menu entry shows only while the company has disputes switched on.
  const tollDisputesQuery = useDriverTollDisputes(isFleetDriver);
  const menuNavItems = getNavigationItems(mode).filter(
    (item) => item.id !== 'toll-disputes' || tollDisputesQuery.data?.enabled === true,
  );

  useEffect(() => {
    syncCatalog('driver');
  }, []);

  useEffect(() => {
    const inventoryE2e = import.meta.env.VITE_INVENTORY_E2E === '1';
    if (!import.meta.env.DEV && !inventoryE2e) return;
    const capture = new URLSearchParams(window.location.search).get('capture');
    if (capture === 'weekly-kit') {
      setCheckInOpen(true);
    }
  }, []);

  // After OEM camera kill, reopen check-in / expenses so consumeRestoredPhoto can run.
  useEffect(() => {
    if (loading || cameraResumeRoutedRef.current || !user) return;
    const target = getCameraResumeTarget();
    if (!target) return;
    cameraResumeRoutedRef.current = true;
    toast.message('We saved your draft after the camera closed.');
    if (target === 'checkin') {
      setCheckInOpen(true);
      return;
    }
    if (target === 'odometer' || target === 'receipt' || target === 'toll' || target === 'fuel') {
      setCameraResume(target === 'fuel' ? 'odometer' : target);
      setExpensesMode('log');
      setCurrentPage('expenses');
    }
  }, [loading, user]);

  // Trip screens sit above the shell: they ask for a page with this event (e.g. trip complete →
  // "View in Roam trip earnings").
  useEffect(() => {
    const onOpen = (e: Event) => {
      const page = (e as CustomEvent<string>).detail;
      if (page === 'earnings' || page === 'trips' || page === 'home') setCurrentPage(page);
    };
    window.addEventListener('roam-driver-open-page', onOpen);
    return () => window.removeEventListener('roam-driver-open-page', onOpen);
  }, []);

  const assignedVehicleId = useMemo(() => {
    const id =
      // Eligibility already resolved the in-custody vehicle — prefer that SSOT.
      custodyVehicleId ||
      resolveVehicleIdForDriver(driverRecord, [], user?.id) ||
      driverRecord?.assignedVehicleId ||
      driverRecord?.vehicleId ||
      (typeof driverRecord?.vehicle === 'string' ? driverRecord.vehicle : undefined);
    if (!id || id === 'unknown') return null;
    return String(id);
  }, [custodyVehicleId, driverRecord, user?.id]);

  // Forced when fleet marked handed_over and Vehicle Handover proof is still due.
  const checkInForced = isFleetDriver && needsCheckIn && !handoverOnPhone;
  // An unfinished hand-over on this phone (shown on My Vehicle as "Continue hand-over").
  const [handoverDraftOpen, setHandoverDraftOpen] = useState(false);
  useEffect(() => {
    if (currentPage !== 'vehicle' || checkInOpen) return;
    let cancelled = false;
    void loadHandoverDraft().then((d) => {
      if (!cancelled) setHandoverDraftOpen(Boolean(d));
    });
    return () => {
      cancelled = true;
    };
  }, [currentPage, checkInOpen]);
  const checkInModalOpen = checkInForced || checkInOpen;
  // Shared mint chrome for fleet + independent (fleet extras stay outside page routing).
  const mintHomeLayout = currentPage === 'dashboard';
  const mintEarningsLayout = currentPage === 'earnings';
  const mintTripsLayout = currentPage === 'trips';
  const mintProfileLayout = currentPage === 'profile';
  const mintUtilityLayout =
    currentPage === 'vehicle' ||
    currentPage === 'expenses' ||
    currentPage === 'fleet-settlement' ||
    currentPage === 'tax' ||
    currentPage === 'insurance' ||
    currentPage === 'settings' ||
    currentPage === 'documents' ||
    currentPage === 'fleet-invites' ||
    currentPage === 'car-kit' ||
    currentPage === 'toll-disputes';
  const mintDriverLayout =
    mintHomeLayout ||
    mintEarningsLayout ||
    mintTripsLayout ||
    mintProfileLayout ||
    mintUtilityLayout;
  const profileFlowActive =
    currentPage === 'profile' || currentPage === 'documents' || currentPage === 'fleet-invites';

  const profileDisplayName =
    profile?.displayName ||
    [profile?.firstName, profile?.lastName].filter(Boolean).join(' ').trim() ||
    user?.email?.split('@')[0] ||
    'Driver';
  const profileInitials =
    profileDisplayName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase())
      .join('') || user?.email?.[0]?.toUpperCase() || 'D';

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen bg-slate-100 text-slate-900 dark:bg-slate-900 dark:text-slate-100">
        <div className="flex flex-col items-center gap-4">
          <div className="w-12 h-12 border-4 border-emerald-600 border-t-transparent dark:border-emerald-500 rounded-full animate-spin" />
          <p className="text-slate-600 dark:text-slate-300 text-sm font-medium">Loading profile...</p>
        </div>
      </div>
    );
  }

  const handleSignOut = async () => {
    // Close the menu so the "Sign out?" sheet sits over the page, as in Stitch.
    setMenuOpen(false);
    await requestSignOut();
  };

  /** P1.2: the hand-over (photo + kit) is saved on this phone as one item; it sends by itself. */
  const handleHandoverSave = async (input: HandoverSaveInput) => {
    setCheckInSubmitting(true);
    try {
      const vehicleId =
        custodyVehicleId ||
        assignedVehicleId ||
        resolveVehicleIdForDriver(driverRecord, [], user?.id) ||
        driverRecord?.assignedVehicleId ||
        driverRecord?.vehicleId ||
        driverRecord?.vehicle;
      const driverId = driverRecord?.id || user?.id;
      if (!vehicleId || vehicleId === 'unknown' || !driverId) {
        throw new Error('No vehicle assigned — ask fleet to assign your vehicle before handover');
      }
      await addToQueue(
        {
          type: 'SUBMIT_HANDOVER',
          payload: {
            checkInId: input.checkInId,
            driverId,
            vehicleId,
            vehiclePlate: custodyVehicleLabel || undefined,
            capturedAt: input.capturedAt,
            weekStart: weekStartOf(new Date(input.capturedAt)),
            odometerBlobKey: input.photoBlobKey,
            odometer: input.odometer,
            aiReading: input.aiReading,
            method: input.method,
            reviewStatus: input.reviewStatus,
            manualReadingReason: input.manualReadingReason,
            kit: input.kit,
          },
        },
        {
          id: input.checkInId,
          capturedAt: new Date(input.capturedAt).getTime(),
          blobs: [{ key: input.photoBlobKey, blob: input.photo }],
          releaseDraft: HANDOVER_DRAFT_REF,
        },
      );
      // Keep the sheet open on "Saved on this phone" until Done.
      setCheckInOpen(true);
      markSavedOnPhone();
    } catch (e: any) {
      toast.error(e?.message || "Couldn't save the hand-over on this phone");
      throw e;
    } finally {
      setCheckInSubmitting(false);
    }
  };

  const renderPage = () => {
    switch (currentPage) {
      case 'dashboard':
        return (
          <DriverMintHome
            onOpenFleetInvites={() => setCurrentPage('fleet-invites')}
            onOpenTollDisputes={() => setCurrentPage('toll-disputes')}
            custodyStatus={custodyStatus}
            custodyKnown={custodyKnown}
            assignedVehicleId={custodyVehicleId || assignedVehicleId}
            onOpenVehicle={() => setCurrentPage('vehicle')}
          />
        );
      case 'earnings':
        return (
          <IndependentEarningsPage
            onOpenFleetSettlement={isFleetDriver ? () => setCurrentPage('fleet-settlement') : undefined}
          />
        );
      case 'trips':
        return <IndependentTripsPage />;
      case 'profile':
        return <IndependentProfilePage onNavigate={setCurrentPage} />;
      case 'documents':
        return <IndependentProfileDocumentsPage onBack={() => setCurrentPage('profile')} />;
      case 'expenses':
        return (
          <DriverExpenses
            key={`${expensesMode}:${expensesOpenCount}:${cameraResume ?? 'none'}`}
            mode={expensesMode}
            cameraResume={cameraResume}
            onBack={() => {
              setCameraResume(null);
              setCurrentPage('dashboard');
            }}
          />
        );
      case 'fleet-settlement':
        return isFleetDriver ? (
          <FleetSettlementPage onBack={() => setCurrentPage('earnings')} />
        ) : (
          <IndependentEarningsPage />
        );
      case 'vehicle':
        return (
          <MyVehicle
            onOpenCarKit={() => setCurrentPage('car-kit')}
            handoverState={
              !isFleetDriver
                ? null
                : handoverWaiting
                  ? 'waiting'
                  : handoverOnPhone
                    ? 'review'
                    : handoverDraftOpen
                      ? 'draft'
                      : needsCheckIn
                        ? 'due'
                        : null
            }
            onOpenHandover={() => setCheckInOpen(true)}
          />
        );
      case 'toll-disputes':
        return <TollDisputesPage onBack={() => setCurrentPage('dashboard')} />;
      case 'car-kit':
        return (
          <CarKitPage
            onBack={() => setCurrentPage('vehicle')}
            vehicleId={custodyVehicleId ?? driverRecord?.vehicleId ?? null}
          />
        );
      case 'tax':
        return <TaxCenter />;
      case 'insurance':
        return <InsuranceCenter />;
      case 'settings':
        return <DriverSettingsPage onOpenProfile={() => setCurrentPage('profile')} />;
      case 'fleet-invites':
        return <DriverFleetInvitesPage onBack={() => setCurrentPage('profile')} />;

      default:
        return (
          <div className="flex flex-col items-center justify-center h-64 text-center">
            <div className="w-16 h-16 rounded-full bg-slate-200 dark:bg-slate-800 flex items-center justify-center mb-4">
              <Car className="w-8 h-8 text-slate-500 dark:text-slate-400" />
            </div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-white mb-2">Coming Soon</h2>
            <p className="text-slate-600 dark:text-slate-300 text-sm max-w-xs">
              This feature is under development and will be available soon.
            </p>
          </div>
        );
    }
  };

  const shell = (
    <div
      className={cn(
        // Viewport-locked shell: top chrome stays put; only <main> scrolls (app pattern).
        // COCKPIT frame: one glass top rail + one floating glass bottom bar on every page.
        'ck-canvas flex h-[100dvh] max-h-[100dvh] flex-col overflow-hidden',
      )}
    >
      <div className="shrink-0">
        <AnnouncementBanner />
      </div>

      <header className="z-40 shrink-0 border-b border-[var(--ck-glass-border)] bg-[var(--ck-glass)] safe-t backdrop-blur-lg">
        <div className="relative mx-auto flex h-16 max-w-lg items-center justify-between gap-2 px-2 sm:max-w-2xl md:max-w-3xl lg:max-w-4xl">
          <button
            type="button"
            ref={menuButtonRef}
            onClick={() => setMenuOpen(true)}
            className="flex h-12 w-12 items-center justify-center rounded-full ck-text transition-colors hover:bg-[var(--ck-raised)] focus-visible:outline-2 focus-visible:outline-[var(--ck-mint)]"
            aria-label="Open menu"
          >
            <Menu className="h-6 w-6" aria-hidden />
          </button>
          <span className="ck-head pointer-events-none absolute left-1/2 -translate-x-1/2 text-xl font-extrabold tracking-tight ck-text">
            Roam Driver
          </span>
          <div className="flex shrink-0 items-center">
            <ThemeToggleButton className="inline-flex h-12 w-12 items-center justify-center rounded-full ck-text transition-colors hover:bg-[var(--ck-raised)]" />
            {isFleetDriver ? <OfflineStatusIndicator /> : null}
          </div>
        </div>
      </header>

      <main className="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-y-contain pb-[var(--driver-bottom-nav-total)]">
        <SignInAgainCard />
        <SignalChipRow />
        <div
          className={cn(
            'mx-auto w-full min-w-0 max-w-lg sm:max-w-2xl md:max-w-3xl lg:max-w-4xl',
            // Home draws its own 16px side margins; other pages keep the safe-area padding.
            mintHomeLayout ? 'flex min-h-full flex-col py-0' : mintDriverLayout ? 'safe-x py-6' : 'safe-x py-4',
          )}
        >
          {renderPage()}
        </div>
      </main>

      <nav
        aria-label="Main"
        className="fixed inset-x-4 z-40 mx-auto max-w-lg rounded-3xl border border-[var(--ck-glass-border)] bg-[var(--ck-glass)] shadow-[inset_0_1px_0_var(--ck-glass-highlight)] backdrop-blur-lg sm:max-w-2xl"
        style={{ bottom: 'max(0.5rem, env(safe-area-inset-bottom, 0px))' }}
      >
        <div className="flex h-[72px] items-center justify-between px-2">
          {bottomNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = item.id === 'profile' ? profileFlowActive : currentPage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setCurrentPage(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                  'flex h-14 flex-1 touch-manipulation flex-col items-center justify-center gap-1 rounded-2xl transition-colors focus-visible:outline-2 focus-visible:outline-[var(--ck-mint)]',
                  isActive ? 'bg-[var(--ck-chip-active-bg)] ck-accent' : 'ck-muted',
                )}
              >
                <Icon className="h-6 w-6" strokeWidth={isActive ? 2.25 : 1.75} aria-hidden />
                <span className="text-[12px] font-medium tracking-wide">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {menuOpen && (
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Menu">
          <div
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            onClick={() => setMenuOpen(false)}
            aria-hidden
          />
          <div className="ck-canvas absolute bottom-0 left-0 top-0 flex w-[min(100vw-3rem,20rem)] flex-col rounded-r-3xl border-r border-[var(--ck-glass-border)] sm:w-80">
            <div className="flex items-center justify-between px-5 pb-2 pt-[max(1rem,env(safe-area-inset-top,0px))]">
              <h2 className="ck-head text-[28px] font-extrabold ck-text">Menu</h2>
              <button
                type="button"
                ref={menuCloseRef}
                onClick={() => setMenuOpen(false)}
                className="flex h-12 w-12 items-center justify-center rounded-full ck-text hover:bg-[var(--ck-raised)]"
                aria-label="Close menu"
              >
                <X className="h-6 w-6" aria-hidden />
              </button>
            </div>

            <div className="border-b border-[var(--ck-glass-border)] px-5 pb-4 pt-2">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--ck-mint)] text-sm font-bold text-[#003d2a]">
                  {profileInitials}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-semibold ck-text">{profileDisplayName}</p>
                  {isFleetDriver && fleet?.name ? <p className="truncate text-xs ck-muted">{fleet.name}</p> : null}
                </div>
              </div>
              <span className="mt-3 inline-flex items-center gap-1 rounded-full bg-[var(--ck-chip-active-bg)] px-2.5 py-1 text-[11px] font-medium ck-accent">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                {isFleetDriver ? 'Fleet driver' : 'Independent'}
              </span>
            </div>

            <nav className="flex-1 overflow-auto px-3 py-3" aria-label="More">
              {menuNavItems.map((item) => {
                const Icon = item.icon;
                const isActive = currentPage === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => {
                      if (item.id === 'expenses') {
                        // The list has its own "Log expense" button: open it fresh, on the list.
                        setExpensesMode('view');
                        setCameraResume(null);
                        setExpensesOpenCount((n) => n + 1);
                      }
                      setCurrentPage(item.id);
                      setMenuOpen(false);
                    }}
                    className={cn(
                      'flex min-h-14 w-full items-center gap-3 rounded-2xl px-3 text-[16px] transition-colors',
                      isActive ? 'bg-[var(--ck-chip-active-bg)] ck-accent' : 'ck-text hover:bg-[var(--ck-raised)]',
                    )}
                  >
                    <Icon className="h-5 w-5 shrink-0" aria-hidden />
                    <span className="flex-1 text-left">{item.label}</span>
                    <ChevronRight className="h-5 w-5 shrink-0 ck-muted" aria-hidden />
                  </button>
                );
              })}
            </nav>

            <div className="shrink-0 px-5 pt-3 safe-b-drawer">
              <button type="button" onClick={handleSignOut} className="ck-btn ck-btn-secondary w-full">
                <LogOut className="h-5 w-5" aria-hidden />
                Sign out
              </button>
            </div>
          </div>
        </div>
      )}


      {isFleetDriver && (
        <WeeklyCheckInModal
          isOpen={checkInModalOpen}
          onClose={() => {
            if (!needsCheckIn) setCheckInOpen(false);
          }}
          onSave={handleHandoverSave}
          isLoading={checkInSubmitting || checkInHookLoading}
          isForced={checkInForced}
          vehicleId={custodyVehicleId ?? driverRecord?.vehicleId ?? null}
          vehicleLabel={custodyVehicleLabel}
          isOnline={isOnline}
        />
      )}
    </div>
  );

  // All drivers (fleet + independent) get the dispatch context and trip overlays.
  // Fleet eligibility to actually go online is enforced server-side (driverModeFilter).
  return (
    <DispatchConfigProvider config={RIDESHARE_DISPATCH_CONFIG}>
      <RideDispatchProvider>
        {shell}
        {signOutSheet}
        <DriverTripRequestOverlay />
        <DriverEnRouteOverlay />
        <DriverOnTripOverlay />
        <DriverCashSettlementOverlay />
        <DriverDigitalTripCompleteOverlay />
        <DriverArrivedPickupOverlay />
      </RideDispatchProvider>
    </DispatchConfigProvider>
  );
}
