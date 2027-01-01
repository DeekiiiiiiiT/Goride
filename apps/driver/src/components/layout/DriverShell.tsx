import { useFleetPlan } from '../../hooks/useFleetPlan';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { syncCatalog } from '@roam/api-client';
import { useDriver } from '../../contexts/DriverContext';
import { useAuth } from '../../contexts/AuthContext';
import { RideDispatchProvider } from '../../contexts/RideDispatchContext';
import { DispatchConfigProvider, RIDESHARE_DISPATCH_CONFIG } from '@roam/hauler-dispatch';
import { getBottomNavItems, getNavigationItems } from '../../config/navigation';
import { TollDisputesPage } from '../tolls/TollDisputesPage';
import { useDriverTollDisputes } from '../tolls/driverTollDisputes';
import { CheckCircle2, ChevronRight, LogOut, X } from 'lucide-react';
import { ThemeSwitchRow } from './ThemeSwitchRow';
import { cn } from '@roam/ui';
import { SignInAgainPopup } from '../offline/SignInAgain';
import { ShellFrameContext, SystemButtonsSpace } from '../frame/Screen';
import { ShellAlerts } from '../frame/ShellAlerts';
import { AppUpdateGate } from './AppUpdateGate';
import { DriverLoadingScreen } from '../opening/OpeningStatusScreens';

import { DriverMintHome } from '../home/DriverMintHome';
import { IndependentEarningsPage } from '../independent/IndependentEarningsPage';
import { IndependentProfilePage } from '../independent/IndependentProfilePage';
import { IndependentProfileDocumentsPage } from '../independent/IndependentProfileDocumentsPage';
import { IndependentTripsPage } from '../independent/IndependentTripsPage';
import { DriverExpenses } from '../fleet/DriverExpenses';
import { FleetSettlementPage, type SettlementTarget } from '../fleet/FleetSettlementPage';
import { MyBankAccountPage } from '../fleet/settlement/MyBankAccountPage';
import { WeeklyCheckInModal } from '../fleet/WeeklyCheckInModal';
import { useCurrentDriver } from '../../hooks/useCurrentDriver';
import { useWeeklyCheckIn } from '../../hooks/useWeeklyCheckIn';
import { resolveVehicleIdForDriver } from '../../utils/resolveDriverVehicleId';
import {
  getCameraResumeTarget,
  type CaptureFlowId,
} from '../../utils/nativePhotoCapture';

import { MyVehicle, type HandoverRowState } from '../independent/MyVehicle';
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
  const plan = useFleetPlan();
  const notUsed = (id: string) => (id === 'fleet-settlement' && !plan.has('driver_pay')) || (id === 'toll-disputes' && !plan.has('tolls'));
  const menuNavItems = getNavigationItems(mode).filter((item) => !notUsed(item.id)).filter(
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
    if (checkInOpen) return;
    let cancelled = false;
    void loadHandoverDraft().then((d) => {
      if (!cancelled) setHandoverDraftOpen(Boolean(d));
    });
    return () => {
      cancelled = true;
    };
  }, [currentPage, checkInOpen]);
  const checkInModalOpen = checkInForced || checkInOpen;
  const handoverState: HandoverRowState = !isFleetDriver
    ? null
    : handoverWaiting
      ? 'waiting'
      : handoverOnPhone
        ? 'review'
        : handoverDraftOpen
          ? 'draft'
          : needsCheckIn
            ? 'due'
            : null;
  // A step screen hides the bottom bar while it is open.
  const [navHiddenBy, setNavHiddenBy] = useState(0);
  const hideNav = useCallback(() => {
    setNavHiddenBy((n) => n + 1);
    return () => setNavHiddenBy((n) => n - 1);
  }, []);
  const frame = useMemo(() => ({ openMenu: () => setMenuOpen(true), menuButtonRef, hideNav }), [hideNav]);
  const profileFlowActive =
    currentPage === 'profile' || currentPage === 'documents' || currentPage === 'fleet-invites' || currentPage === 'my-bank';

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

  if (loading) return <DriverLoadingScreen />;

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

  /** The bell opened Fleet Settlement at one week, or at the fleet's account. */
  const [settlementTarget, setSettlementTarget] = useState<SettlementTarget | null>(null);

  const renderPage = () => {
    switch (currentPage) {
      case 'dashboard':
        return (
          <DriverMintHome
            onPayFleet={() => {
              setSettlementTarget({ pay: true });
              setCurrentPage('fleet-settlement');
            }}
          />
        );
      case 'earnings':
        return (
          <IndependentEarningsPage
            onOpenFleetSettlement={isFleetDriver && plan.has('driver_pay') ? () => setCurrentPage('fleet-settlement') : undefined}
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
          <FleetSettlementPage onBack={() => setCurrentPage('earnings')} target={settlementTarget} onTargetUsed={() => setSettlementTarget(null)} />
        ) : (
          <IndependentEarningsPage />
        );
      case 'vehicle':
        return (
          <MyVehicle onOpenCarKit={() => setCurrentPage('car-kit')} />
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
      case 'my-bank':
        return isFleetDriver ? <MyBankAccountPage onBack={() => setCurrentPage('profile')} /> : <IndependentProfilePage onNavigate={setCurrentPage} />;
      case 'fleet-invites':
        return <DriverFleetInvitesPage onBack={() => setCurrentPage('profile')} />;

      default:
        return null;
    }
  };

  const shell = (
    <div className="ck-canvas flex h-[100dvh] max-h-[100dvh] flex-col overflow-hidden">
      <ShellAlerts
        page={currentPage}
        tolls={tollDisputesQuery}
        custodyStatus={custodyStatus}
        custodyKnown={custodyKnown}
        hasCar={Boolean(custodyVehicleId || assignedVehicleId)}
        handoverState={handoverState}
        onOpenHandover={() => setCheckInOpen(true)}
        onOpenTolls={() => setCurrentPage('toll-disputes')}
        onOpenInvites={() => setCurrentPage('fleet-invites')}
        onOpenSettlement={(target) => {
          setSettlementTarget(target);
          setCurrentPage('fleet-settlement');
        }}
      />
      <ShellFrameContext.Provider value={frame}>
        <main className="flex min-h-0 flex-1 flex-col">{renderPage()}</main>
      </ShellFrameContext.Provider>

      {navHiddenBy > 0 ? null : (
        <nav aria-label="Main" className="ck-bar shrink-0 border-t border-[var(--ck-glass-border)]" data-frame="nav">
          <div className="mx-auto flex h-16 max-w-lg items-center justify-between px-2 sm:max-w-2xl">
            {bottomNavItems.map((item) => {
              const Icon = item.icon;
              const isActive = item.id === 'profile' ? profileFlowActive : currentPage === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-home={item.id === 'dashboard' || undefined}
                  onClick={() => setCurrentPage(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={cn(
                    'flex h-14 flex-1 touch-manipulation flex-col items-center justify-center gap-1 rounded-2xl transition-colors focus-visible:outline-2 focus-visible:outline-[var(--ck-mint)]',
                    isActive ? 'ck-accent' : 'ck-muted',
                  )}
                >
                  <Icon className="h-6 w-6" strokeWidth={isActive ? 2.25 : 1.75} aria-hidden />
                  <span className={cn('text-[12px]', isActive ? 'font-semibold' : 'font-medium')}>{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}
      <SystemButtonsSpace />

      {menuOpen && (
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Menu">
          <div
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            onClick={() => setMenuOpen(false)}
            aria-hidden
          />
          <div className="ck-canvas absolute bottom-0 left-0 top-0 flex w-[min(100vw-3rem,20rem)] flex-col rounded-r-3xl border-r border-[var(--ck-glass-border)] sm:w-80">
            <div className="flex items-center justify-between px-5 pb-2 pt-[max(1rem,var(--safe-t))]">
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
              <ThemeSwitchRow className="min-h-14 rounded-2xl px-3" />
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
        <SignInAgainPopup />
        <AppUpdateGate home={currentPage === 'dashboard'} busy={navHiddenBy > 0 || checkInModalOpen || menuOpen} />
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
