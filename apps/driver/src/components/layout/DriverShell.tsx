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
import {
  Menu,
  X,
  ChevronRight,
  LogOut,
  Car,
  Building2,
  RefreshCw,
  Banknote,
  Bell,
  User,
} from 'lucide-react';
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
import { ManageExpensesSheet, type ManageExpensesChoice } from '../fleet/ManageExpensesSheet';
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
import { RideDispatchPage } from '../rides/RideDispatchPage';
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

export function DriverShell({ forcePassengerRides = false }: { forcePassengerRides?: boolean }) {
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
    if (forcePassengerRides) return 'passenger-rides';
    // Deep link: /car-kit opens My car kit directly (links from Fleet, e2e done-tests).
    if (typeof window !== 'undefined' && window.location.pathname.replace(/\/+$/, '') === '/car-kit') {
      return 'car-kit';
    }
    return 'dashboard';
  });
  const [menuOpen, setMenuOpen] = useState(false);
  const [expensesChooserOpen, setExpensesChooserOpen] = useState(false);
  const [expensesMode, setExpensesMode] = useState<'view' | 'log'>('view');
  // Bumped on every Manage expenses choice, so "Log expenses" opens a fresh log screen even when
  // the last choice was also Log (e.g. a second fuel fill right after saving the first).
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
  const avatarUrl = profile?.profilePhotoUrl ?? null;
  const profileInitial = profileDisplayName[0]?.toUpperCase() || user?.email?.[0]?.toUpperCase() || 'D';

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
          />
        );
      case 'passenger-rides':
        return <RideDispatchPage />;
      case 'earnings':
        return <IndependentEarningsPage />;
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
        return <DriverSettingsPage />;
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
        'flex h-[100dvh] max-h-[100dvh] flex-col overflow-hidden',
        mintDriverLayout
          ? mintHomeLayout
            ? 'bg-[#f7f9fb] dark:bg-[#121312]'
            : 'bg-[#f7f9fb] dark:bg-slate-950'
          : 'bg-gradient-to-br from-slate-100 via-white to-slate-100 dark:from-slate-900 dark:via-slate-800 dark:to-slate-900',
      )}
    >
      <div className="shrink-0">
        <AnnouncementBanner />
      </div>

      <header
        className={cn(
          'z-40 shrink-0 border-b safe-t backdrop-blur-lg',
          mintDriverLayout
            ? mintHomeLayout
              ? 'border-slate-200/90 bg-white shadow-sm dark:border-white/5 dark:bg-[#121312]'
              : 'border-slate-200/90 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900'
            : 'border-slate-200 bg-white/90 dark:border-slate-800 dark:bg-slate-900/80',
        )}
      >
        <div className="mx-auto flex h-14 max-w-lg items-center justify-between gap-3 safe-x sm:max-w-2xl md:max-w-3xl lg:max-w-4xl">
          <div className="flex min-w-0 items-center gap-3">
            {!mintTripsLayout && !mintProfileLayout && (
              <button
                type="button"
                onClick={() => setMenuOpen(true)}
                className="rounded-lg p-2 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
                aria-label="Open menu"
              >
                <Menu className="h-6 w-6" />
              </button>
            )}
            {mintTripsLayout || mintProfileLayout ? (
              <>
                <button
                  type="button"
                  onClick={() => setCurrentPage('profile')}
                  className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-white bg-blue-100 shadow-sm dark:border-slate-800 dark:bg-blue-950/40"
                  aria-label="Profile"
                >
                  {avatarUrl ? (
                    <img src={avatarUrl} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <span className="text-sm font-bold text-blue-800 dark:text-blue-300">{profileInitial}</span>
                  )}
                </button>
                <h1 className="text-xl font-bold tracking-tight text-[#004ac6] dark:text-blue-400">Roam</h1>
              </>
            ) : mintEarningsLayout || mintUtilityLayout ? (
              <h1 className="text-xl font-bold tracking-tight text-[#004ac6] dark:text-blue-400">Roam</h1>
            ) : mintHomeLayout ? null : (
              <>
                <ThemeToggleButton />
                <h1 className="text-sm font-bold tracking-tight text-slate-900 dark:text-white sm:hidden">
                  Roam Driver
                </h1>
              </>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-3">
            {mintTripsLayout || mintProfileLayout ? (
              <button
                type="button"
                onClick={() => toast.message('Notifications coming soon')}
                className="flex h-10 w-10 items-center justify-center rounded-full text-[#004ac6] transition-colors hover:bg-slate-100 active:scale-95 dark:text-blue-400 dark:hover:bg-slate-800"
                aria-label="Notifications"
              >
                <Bell className="h-5 w-5" />
              </button>
            ) : mintDriverLayout ? (
              <>
                {mintHomeLayout ? (
                  <>
                    {isFleetDriver && (
                      <>
                        <OfflineStatusIndicator />
                      </>
                    )}
                    <ThemeToggleButton className="inline-flex h-10 w-10 items-center justify-center rounded-lg p-2 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white" />
                  </>
                ) : null}
                {mintEarningsLayout && (
                  <button
                    type="button"
                    onClick={() =>
                      window.dispatchEvent(new Event('roam-driver-earnings-refresh'))
                    }
                    className="rounded-full p-2 text-slate-500 transition-colors hover:bg-slate-100 active:scale-95 dark:text-slate-400 dark:hover:bg-slate-800"
                    aria-label="Refresh earnings"
                  >
                    <RefreshCw className="h-5 w-5" />
                  </button>
                )}
                {!mintHomeLayout ? (
                  <button
                    type="button"
                    onClick={() => setCurrentPage('profile')}
                    className={cn(
                      'h-10 w-10 overflow-hidden rounded-full border-2 object-cover',
                      mintEarningsLayout
                        ? 'border-emerald-500 dark:border-emerald-400'
                        : 'border-slate-200 dark:border-slate-700',
                    )}
                    aria-label="Profile"
                  >
                    {avatarUrl ? (
                      <img src={avatarUrl} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center bg-emerald-100 text-sm font-bold text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
                        {profileInitial}
                      </span>
                    )}
                  </button>
                ) : null}
              </>
            ) : (
              <>
                {isFleetDriver && (
                  <>
                    <OfflineStatusIndicator />
                  </>
                )}
                <div className="min-w-0 text-right hidden sm:block">
                  <h1 className="text-sm font-bold tracking-tight text-slate-900 dark:text-white">Roam Driver</h1>
                  {isFleetDriver && fleet && (
                    <div className="flex items-center justify-end gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                      <Building2 className="w-3 h-3 shrink-0" />
                      <span className="truncate max-w-[120px] sm:max-w-[200px] md:max-w-md">{fleet.name}</span>
                    </div>
                  )}
                </div>
                <div className="w-8 h-8 shrink-0 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center shadow-sm">
                  <Car className="w-4 h-4 text-white" />
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      <main
        className={cn(
          'flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-y-contain pb-[var(--driver-bottom-nav-total)]',
        )}
      >
        <SignInAgainCard />
        <SignalChipRow />
        <div
          className={cn(
            'mx-auto w-full min-w-0 max-w-lg safe-x sm:max-w-2xl md:max-w-3xl lg:max-w-4xl',
            // min-h-full keeps home fill; content may grow so main scrolls under fixed chrome
            mintHomeLayout
              ? 'flex min-h-full flex-col py-0'
              : mintDriverLayout
                ? 'py-6'
                : 'py-4',
          )}
        >
          {renderPage()}
        </div>
      </main>

      <nav
        className={cn(
          'fixed bottom-0 left-0 right-0 z-40 border-t safe-b backdrop-blur-lg',
          mintDriverLayout
            ? mintHomeLayout
              ? 'border-white/5 bg-white/95 dark:border-white/5 dark:bg-[#121312]/80'
              : 'border-slate-200/90 bg-white dark:border-slate-800 dark:bg-slate-900'
            : 'border-slate-200 bg-white/95 dark:border-slate-800 dark:bg-slate-900/95',
        )}
      >
        <div className="mx-auto flex h-[4.5rem] max-w-lg items-center justify-between safe-x sm:max-w-2xl md:max-w-3xl lg:max-w-4xl">
          {bottomNavItems.map((item) => {
            const Icon =
              item.id === 'earnings' && mintDriverLayout
                ? Banknote
                : item.id === 'profile' && profileFlowActive && mintDriverLayout
                  ? User
                  : item.icon;
            const isActive = item.id === 'profile' ? profileFlowActive : currentPage === item.id;
            const activeColor =
              isActive && mintTripsLayout && item.id === 'trips'
                ? 'text-[#004ac6] dark:text-blue-400'
                : isActive && profileFlowActive && item.id === 'profile'
                  ? 'text-[#004ac6] dark:text-blue-400'
                  : isActive && mintEarningsLayout && item.id === 'earnings'
                    ? 'text-[#004ac6] dark:text-blue-400'
                    : isActive
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-slate-400';
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setCurrentPage(item.id)}
                className={cn(
                  'flex flex-1 flex-col items-center gap-1 py-2 transition-colors hover:text-slate-800 dark:hover:text-slate-200 touch-manipulation',
                  activeColor,
                )}
              >
                <div
                  className={cn(
                    'p-3 transition-colors',
                    isActive &&
                      mintDriverLayout &&
                      (item.id === 'trips' && mintTripsLayout
                        ? 'rounded-2xl bg-blue-100 px-6 dark:bg-blue-950/40'
                        : item.id === 'profile' && profileFlowActive
                          ? 'rounded-2xl bg-blue-100 px-6 dark:bg-blue-950/40'
                          : item.id === 'earnings' && mintEarningsLayout
                            ? 'rounded-2xl bg-blue-500/10 px-6'
                            : item.id === 'dashboard'
                              ? 'rounded-2xl bg-emerald-500/10 px-6'
                              : ''),
                  )}
                >
                  <Icon
                    className={cn(
                      'w-6 h-6',
                      isActive && profileFlowActive && item.id === 'profile' && 'fill-current',
                    )}
                    strokeWidth={isActive ? 2.25 : 2}
                  />
                </div>
                <span className="text-[11px] font-bold tracking-wide">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {menuOpen && (
        <div className="fixed inset-0 z-50">
          <div
            className="absolute inset-0 bg-black/40 backdrop-blur-sm dark:bg-black/60"
            onClick={() => setMenuOpen(false)}
            aria-hidden
          />
          <div className="absolute left-0 top-0 bottom-0 flex w-[min(100vw-2rem,20rem)] flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 sm:w-80">
            <div className="flex items-center justify-between border-b border-slate-200 p-4 pt-[max(1rem,env(safe-area-inset-top,0px))] dark:border-slate-800">
              <span className="font-semibold text-slate-900 dark:text-white">Menu</span>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-auto p-4 space-y-1">
              {menuNavItems.map((item) => {
                const Icon = item.icon;
                const isActive = currentPage === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (item.id === 'expenses') {
                        setMenuOpen(false);
                        setExpensesChooserOpen(true);
                        return;
                      }
                      setCurrentPage(item.id);
                      setMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-semibold transition-colors ${
                      isActive
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-400'
                        : 'text-slate-700 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-300 dark:hover:text-white dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="text-left">{item.label}</span>
                    {isActive && <ChevronRight className="w-4 h-4 ml-auto shrink-0" />}
                  </button>
                );
              })}
            </div>

            <div className="shrink-0 border-t border-slate-200 px-4 pt-4 safe-x safe-b-drawer dark:border-slate-800">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-800 text-sm font-bold dark:bg-emerald-500/20 dark:text-emerald-300">
                  {user?.email?.[0]?.toUpperCase() || 'D'}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-slate-900 truncate dark:text-white">
                    {profileDisplayName}
                  </p>
                  <p className="text-xs text-slate-600 truncate dark:text-slate-400">{user?.email}</p>
                </div>
              </div>

              <div className="flex items-center gap-2 mb-3">
                <span
                  className={`text-[10px] uppercase tracking-wider px-2 py-0.5 rounded font-bold ${
                    isFleetDriver
                      ? 'bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-300'
                      : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                  }`}
                >
                  {isFleetDriver ? 'Fleet Driver' : 'Independent'}
                </span>
              </div>

              <button
                type="button"
                onClick={handleSignOut}
                className="w-full flex items-center justify-center gap-2 px-4 py-3 min-h-12 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg transition-colors text-sm font-semibold touch-manipulation dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200"
              >
                <LogOut className="w-4 h-4" />
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      <ManageExpensesSheet
        open={expensesChooserOpen}
        onOpenChange={setExpensesChooserOpen}
        onChoose={(choice: ManageExpensesChoice) => {
          setExpensesMode(choice);
          setExpensesOpenCount((n) => n + 1);
          setExpensesChooserOpen(false);
          setCurrentPage('expenses');
        }}
      />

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
