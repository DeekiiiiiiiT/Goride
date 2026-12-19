import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { CarServiceSection } from './service/CarServiceSection';
import { ReportProblemSheet } from './service/ReportProblemSheet';
import { ScanServicePapers } from './service/ScanServicePapers';
import { MyServicePapers } from './service/MyServicePapers';
import { DriverWorkOrderScreen } from './service/DriverWorkOrderScreen';
import { driverPays, type DriverWorkOrder } from '../../services/serviceWorkOrdersApi';
import { type MyPaper } from './service/servicePapersModel';
import { useSavedCarService, useSavedPapers, useSavedWorkOrder } from './service/savedServiceCopies';
import { hasFigures, SavedCopyNote } from '../offline/SavedCopyNote';
import { useSignalStatus } from '../../services/offline/signal';
import { useOffline } from '../providers/OfflineProvider';
import './car-kit.css';
import { CarKitNavHost } from './CarKitNavHost';
import { CheckMyKit } from './CheckMyKit';
import { saveKitList } from '../../services/offline/handoverSavedCopies';
import { type CarKitNavAction } from './carKitNavigation';
import { useCarKitFlow } from './useCarKitFlow';
import { Dk1MyCarKit } from './screens/Dk1MyCarKit';
import { Dk2ReportSheet } from './screens/Dk2ReportSheet';
import { Dk3ReportSent } from './screens/Dk3ReportSent';
import { Dk4MyReports } from './screens/Dk4MyReports';
import { Dk6States } from './screens/Dk6States';
import { DkUpdateReportedItemSheet } from './screens/DkUpdateReportedItemSheet';
import type { DriverCarKitItem, DriverReportRow } from '../../services/driverInventoryApi';

/** Driver car kit — DK1–DK6 navigation (R5-08). */
export function CarKitPage({
  onBack,
  vehicleId,
}: {
  onBack?: () => void;
  vehicleId?: string | null;
}) {
  const flow = useCarKitFlow(vehicleId);
  // P1.2: "Check my kit" saves on the phone; the kit list is kept for no-signal checks.
  const [checkingKit, setCheckingKit] = useState(false);
  useEffect(() => {
    if (flow.kit?.vehicleId) void saveKitList(flow.kit);
  }, [flow.kit]);
  const [activeReport, setActiveReport] = useState<DriverReportRow | null>(null);
  // Maintenance step 13: the car's service state (do-not-drive, what's due) and the Report a problem sheet.
  // Driver offline L4: the service card, the work order and the papers each keep a saved copy.
  const offline = useSignalStatus() === 'offline';
  const serviceBlock = useSavedCarService(vehicleId);
  const service = serviceBlock.data?.service ?? null;
  const serviceLoading = serviceBlock.state === 'loading';
  const [reportOpen, setReportOpen] = useState(false);
  // Scan service papers (D1–D5).
  const [papersView, setPapersView] = useState<null | 'scan' | 'mine' | 'wo' | 'wo-quote' | 'wo-final'>(null);
  // Service work orders (D1–D10): the open work order for this car. A failed read keeps the saved one.
  const woBlock = useSavedWorkOrder(vehicleId);
  // What an action on the work order screen just returned, until the next read replaces it.
  const [changedWorkOrder, setChangedWorkOrder] = useState<{ at: number | null; w: DriverWorkOrder | null } | null>(null);
  const workOrder: DriverWorkOrder | null =
    changedWorkOrder && changedWorkOrder.at === woBlock.updatedAt ? changedWorkOrder.w : woBlock.data?.workOrder ?? null;
  const refreshWorkOrder = woBlock.refresh;
  const loadWorkOrder = useCallback(async () => {
    if (!offline) await refreshWorkOrder();
  }, [offline, refreshWorkOrder]);
  // Keep the work order fresh while the driver has the app open: the fleet sends it, approves the prices
  // or asks about the bill while he waits. Check again on coming back to the app and every 30 seconds.
  useEffect(() => {
    const onShow = () => {
      if (document.visibilityState === 'visible') void loadWorkOrder();
    };
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('focus', onShow);
    const t = window.setInterval(onShow, 30_000);
    return () => {
      document.removeEventListener('visibilitychange', onShow);
      window.removeEventListener('focus', onShow);
      window.clearInterval(t);
    };
  }, [loadWorkOrder]);
  const papersBlock = useSavedPapers();
  const latestPaper: MyPaper | null = papersBlock.data?.[0] ?? null;
  const { queue, isOnline } = useOffline();
  const loadLatestPaper = papersBlock.refresh;
  const waitingPaper = queue
    .filter((q) => q.type === 'SUBMIT_SERVICE_PAPER')
    .sort((a, b) => b.timestamp - a.timestamp)[0];
  const newestPaper: Pick<MyPaper, 'sentAt' | 'chip'> | null =
    waitingPaper && (!latestPaper || new Date(waitingPaper.timestamp).toISOString() > latestPaper.sentAt)
      ? { sentAt: new Date(waitingPaper.timestamp).toISOString(), chip: 'waiting_signal' }
      : latestPaper;

  const loadService = serviceBlock.refresh;

  const serviceVehicleId = service?.vehicle?.id ?? vehicleId ?? null;

  const handleNav = useCallback(
    (action: CarKitNavAction) => {
      switch (action) {
        case 'back-vehicle':
          onBack?.();
          break;
        case 'back-kit':
          flow.setScreen('dk1');
          break;
        case 'open-reports':
        case 'view-reports-from-sent':
          flow.setScreen('dk4');
          break;
        case 'open-report-sheet':
          flow.openReportSheet();
          break;
        case 'close-report-sheet':
          flow.closeReportSheet();
          break;
        case 'send-report':
          void flow.submitReport();
          break;
        case 'retry-load':
          flow.reload();
          flow.setScreen('dk1');
          break;
        case 'retry-offline-send':
          void flow.submitReport();
          break;
        case 'dismiss-offline':
        case 'dismiss':
          flow.dismissOfflineNotice();
          break;
        default:
          break;
      }
    },
    [flow, onBack],
  );

  const mainScreen = (() => {
    // Driver offline L4: no kit on this phone (or too old) and no answer → the shared saved-copy words.
    if (flow.screen === 'dk1' && !flow.sendErrorRef && (flow.kitBlock.state === 'none' || flow.kitBlock.state === 'too_old')) {
      return <SavedCopyNote blocks={[flow.kitBlock]} className="px-4 py-8" />;
    }
    if (flow.screen === 'dk4' && !hasFigures(flow.reportsBlock) && flow.reportsBlock.state !== 'loading' && flow.reports.length === 0) {
      return <SavedCopyNote blocks={[flow.reportsBlock]} className="px-4 py-8" />;
    }
    if (flow.showDk6 && flow.dk6View) {
      return (
        <Dk6States
          activeState={flow.dk6View}
          onRetry={flow.reload}
          kit={flow.kit}
          failedDraft={flow.pendingDraft}
          sendErrorRef={flow.sendErrorRef}
          onResend={() => void flow.submitReport()}
        />
      );
    }
    switch (flow.screen) {
      case 'dk4':
        return (
          <Dk4MyReports
            reports={flow.reports}
            reportsLoading={flow.reportsLoading}
            onOpenReport={(report) => setActiveReport(report)}
          />
        );
      case 'dk3':
        return (
          <Dk3ReportSent
            report={flow.lastReport}
            savedOnPhone={flow.savedOnPhone}
            photoUrl={flow.lastPhotoUrl}
            onBack={() => flow.setScreen('dk1')}
            onRetry={() => void flow.submitReport()}
            onDismiss={flow.dismissOfflineNotice}
          />
        );
      case 'dk1':
      default:
        return (
          <>
          <Dk1MyCarKit
            kit={flow.kit}
            onReportItem={(name) => flow.openReportSheet(name ?? undefined)}
            onOpenFixedReports={() => flow.setScreen('dk4')}
            onUpdateStatus={(item: DriverCarKitItem) => {
              if (item.reportId) {
                setActiveReport({
                  id: item.reportId,
                  itemLabel: item.name,
                  displayName: item.name,
                  status: 'seen',
                });
                return;
              }
              const match = flow.reports.find(
                (r) => r.itemLabel === item.name || r.displayName === item.name,
              );
              if (match) setActiveReport(match);
              else flow.openReportSheet(item.name);
            }}
            onCheckKit={flow.kit?.state !== 'no_kit' ? () => setCheckingKit(true) : undefined}
          />
          </>
        );
    }
  })();

  const papersScreen =
    papersView === 'scan' ? (
      <ScanServicePapers
        plate={service?.vehicle?.plate ?? null}
        vehicleId={serviceVehicleId}
        onBack={() => setPapersView(null)}
        onSeePapers={() => setPapersView('mine')}
        onSent={() => {
          void loadLatestPaper();
          void loadWorkOrder();
        }}
      />
    ) : (papersView === 'wo-quote' || papersView === 'wo-final') && workOrder ? (
      <ScanServicePapers
        plate={service?.vehicle?.plate ?? workOrder.plate ?? null}
        vehicleId={serviceVehicleId}
        workOrder={{ id: workOrder.id, role: papersView === 'wo-quote' ? 'quote' : 'final', youPay: papersView === 'wo-final' ? driverPays(workOrder) : null }}
        onBack={() => {
          setPapersView('wo');
          void loadWorkOrder();
        }}
        onSeePapers={() => setPapersView('wo')}
        onSent={() => void loadWorkOrder()}
      />
    ) : papersView === 'wo' && workOrder ? (
      <DriverWorkOrderScreen
        workOrder={workOrder}
        onBack={() => setPapersView(null)}
        onChanged={(w) => {
          setChangedWorkOrder({ at: woBlock.updatedAt, w });
          void loadWorkOrder();
        }}
        onSendPaper={(role) => setPapersView(role === 'quote' ? 'wo-quote' : 'wo-final')}
      />
    ) : papersView === 'mine' ? (
      <MyServicePapers onBack={() => setPapersView(null)} onGoToKit={() => setPapersView(null)} />
    ) : null;

  return (
    <div className="relative w-full min-w-0 pb-8">
      {papersScreen || checkingKit ? null : (
        <header className="flex min-h-12 items-center gap-3 px-4 pt-2">
          <button
            type="button"
            aria-label={flow.screen === 'dk4' ? 'Back to My car kit' : 'Back to My Vehicle'}
            data-car-kit-action="back-vehicle"
            onClick={() => (flow.screen === 'dk4' ? flow.setScreen('dk1') : onBack?.())}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] ck-text"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden />
          </button>
          <h1 className="ck-head min-w-0 flex-1 truncate text-[26px] font-bold ck-text">{flow.screen === 'dk4' ? 'My reports' : 'My car kit'}</h1>
          {flow.screen === 'dk4' ? null : (
            <button
              type="button"
              data-car-kit-action="open-reports"
              className="inline-flex min-h-12 shrink-0 items-center rounded-full border border-[var(--ck-raised-border)] px-4 text-[14px] font-medium ck-accent"
              onClick={() => {
                setPapersView(null);
                flow.setScreen('dk4');
              }}
            >
              My reports
            </button>
          )}
        </header>
      )}

      {!papersScreen && !checkingKit && (flow.screen === 'dk1' || flow.screen === 'dk4') && hasFigures(flow.screen === 'dk4' ? flow.reportsBlock : flow.kitBlock) ? (
        <SavedCopyNote blocks={[flow.screen === 'dk4' ? flow.reportsBlock : flow.kitBlock]} className="px-4 pt-3" />
      ) : null}

      {papersScreen}

      {checkingKit && !papersScreen ? (
        <CheckMyKit
          kit={flow.kit}
          vehicleId={flow.kit?.vehicleId ?? vehicleId ?? null}
          onBack={() => setCheckingKit(false)}
          onRetryLoad={flow.reload}
        />
      ) : null}

      {!papersScreen && !checkingKit && flow.showDk6 && flow.kit?.state !== 'no_kit' ? (
        <div className="px-4 pt-3">
          <button
            type="button"
            onClick={() => setCheckingKit(true)}
            className="ck-btn ck-btn-primary w-full"
          >
            Check my kit
          </button>
        </div>
      ) : null}

      {papersScreen || checkingKit ? null : <CarKitNavHost onAction={handleNav}>{mainScreen}</CarKitNavHost>}

      {/* Maintenance step 13: shown on My car kit whatever state the kit is in (also "Kit not configured"). */}
      {!papersScreen && !checkingKit && (flow.screen === 'dk1' || flow.showDk6) ? (
        <CarServiceSection
          service={service}
          loading={serviceLoading}
          unknown={!hasFigures(serviceBlock)}
          fleetSupportPhone={flow.kit?.fleetSupportPhone}
          onReport={() => setReportOpen(true)}
          onScanPapers={() => setPapersView('scan')}
          onOpenPapers={() => setPapersView('mine')}
          latestPaper={newestPaper}
          workOrder={workOrder}
          onOpenWorkOrder={() => {
            setPapersView('wo');
            void loadWorkOrder();
          }}
        />
      ) : null}

      {flow.screen === 'dk2' && !flow.showDk6 ? (
          <Dk2ReportSheet
            kit={flow.kit}
            itemLabel={flow.reportItemLabel}
            onClose={flow.closeReportSheet}
            sending={flow.sending}
            sendError={flow.sendErrorRef}
            onSend={(payload) => void flow.submitReport(payload)}
            offline={!isOnline}
          />
      ) : null}

      {activeReport ? (
        <DkUpdateReportedItemSheet
          report={activeReport}
          fleetSupportPhone={flow.kit?.fleetSupportPhone}
          offline={!isOnline}
          onClose={() => setActiveReport(null)}
          onSent={() => {
            flow.reload();
            setActiveReport(null);
          }}
        />
      ) : null}

      {reportOpen ? (
        <ReportProblemSheet
          plate={service?.vehicle?.plate ?? serviceVehicleId ?? ''}
          vehicleId={serviceVehicleId}
          odometer={service?.odometer ?? null}
          onClose={() => setReportOpen(false)}
          onSent={() => void loadService()}
        />
      ) : null}
    </div>
  );
}
