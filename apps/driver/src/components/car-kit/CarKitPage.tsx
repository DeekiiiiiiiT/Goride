import { useFleetPlan } from '../../hooks/useFleetPlan';
import { useCallback, useEffect, useState } from 'react';
import { CircleCheck, ClipboardCheck, ClipboardList, TriangleAlert } from 'lucide-react';
import { BarIcon, Screen, ScreenTabs, TabPanel } from '../frame/Screen';
import { useAlert } from '../frame/alertsStore';
import { CockpitSheet } from '../cockpit/CockpitSheet';
import { CarServiceSection, DontDriveNotice } from './service/CarServiceSection';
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

/** Stopped cars already announced since the app was opened (car + when): the pop-up shows once. */
const announcedStops = new Set<string>();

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
  // Maintenance step 13: the car's service state (do-not-drive) and the Report a problem sheet.
  // Driver offline L4: the service card, the work order and the papers each keep a saved copy.
  const offline = useSignalStatus() === 'offline';
  const serviceBlock = useSavedCarService(vehicleId);
  const service = serviceBlock.data?.service ?? null;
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

  const [chosenTab, setTab] = useState<'kit' | 'service' | null>(null);
  const stopped = service?.doNotDrive === true;
  // A stopped car opens on Service, where the reason stays.
  const plan = useFleetPlan();
  const hasKit = plan.has('driver_car_kit');
  const hasService = plan.has('maintenance');
  const tab = !hasKit ? 'service' : !hasService ? 'kit' : chosenTab ?? (stopped ? 'service' : 'kit');
  const stopKey = stopped ? `${serviceVehicleId}:${service?.doNotDriveSetAt ?? ''}` : null;
  const [stopOpen, setStopOpen] = useState(false);
  useEffect(() => {
    if (!stopKey || announcedStops.has(stopKey)) return;
    announcedStops.add(stopKey);
    setStopOpen(true);
  }, [stopKey]);

  const fixedUnseen = flow.kit?.fixedUnseenCount ?? 0;
  useAlert(
    'kit-fixed',
    fixedUnseen > 0
      ? {
          icon: CircleCheck,
          title: `${fixedUnseen} report${fixedUnseen === 1 ? '' : 's'} fixed by the fleet`,
          order: 60,
          opensPage: true,
          action: {
            label: 'See my reports',
            onClick: () => {
              setPapersView(null);
              setCheckingKit(false);
              flow.setScreen('dk4');
            },
          },
        }
      : null,
  );

  const mainScreen = (() => {
    // Driver offline L4: no kit on this phone (or too old) and no answer → the shared saved-copy words.
    if (flow.screen === 'dk1' && !flow.sendErrorRef && (flow.kitBlock.state === 'none' || flow.kitBlock.state === 'too_old')) {
      return <SavedCopyNote blocks={[flow.kitBlock]} />;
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
      case 'dk1':
      default:
        return (
          <Dk1MyCarKit
            kit={flow.kit}
            onReportItem={(name) => flow.openReportSheet(name ?? undefined)}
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
          />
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

  const noReports =
    !hasFigures(flow.reportsBlock) && flow.reportsBlock.state !== 'loading' && flow.reports.length === 0;
  const kitUnknown = flow.kitBlock.state === 'none' || flow.kitBlock.state === 'too_old';
  const canCheckKit =
    flow.kit?.state !== 'no_kit' && flow.dk6View !== 'nocar' && flow.dk6View !== 'nokit' && (!kitUnknown || flow.showDk6);

  const page = papersScreen ? (
    papersScreen
  ) : checkingKit ? (
    <CheckMyKit
      kit={flow.kit}
      vehicleId={flow.kit?.vehicleId ?? vehicleId ?? null}
      onBack={() => setCheckingKit(false)}
      onRetryLoad={flow.reload}
    />
  ) : flow.screen === 'dk4' ? (
    <Dk4MyReports
      reports={flow.reports}
      reportsLoading={flow.reportsLoading}
      onOpenReport={(report) => setActiveReport(report)}
      onBack={() => flow.setScreen('dk1')}
      note={noReports ? <SavedCopyNote blocks={[flow.reportsBlock]} /> : undefined}
    />
  ) : flow.screen === 'dk3' && !flow.showDk6 ? (
    <Dk3ReportSent
      report={flow.lastReport}
      savedOnPhone={flow.savedOnPhone}
      photoUrl={flow.lastPhotoUrl}
      onBack={() => flow.setScreen('dk1')}
    />
  ) : (
    <Screen
      title={hasKit ? 'My car kit' : 'Car service'}
      onBack={onBack}
      actions={!hasKit ? undefined :
        <BarIcon
          label="My reports"
          icon={ClipboardList}
          onClick={() => {
            setPapersView(null);
            flow.setScreen('dk4');
          }}
        />
      }
      scrollKey={tab}
      fixed={
        <ScreenTabs
          label="My car kit"
          idBase="car-kit"
          tabs={[
            ...(hasKit ? [{ id: 'kit' as const, label: 'Kit' }] : []),
            ...(hasService ? [{ id: 'service' as const, label: 'Service' }] : []),
          ]}
          value={tab}
          onChange={setTab}
        />
      }
      footer={
        tab === 'service' && !plan.on('inspections') ? null : tab === 'service' ? (
          <button type="button" onClick={() => setReportOpen(true)} className="ck-btn ck-btn-primary w-full gap-2" data-testid="report-problem">
            <TriangleAlert className="h-5 w-5" aria-hidden />
            Report a car problem
          </button>
        ) : canCheckKit ? (
          <button
            type="button"
            onClick={() => setCheckingKit(true)}
            disabled={flow.dk6View === 'loading' && flow.showDk6}
            className="ck-btn ck-btn-primary w-full gap-2"
          >
            <ClipboardCheck className="h-5 w-5" aria-hidden />
            Check my kit
          </button>
        ) : null
      }
    >
      <TabPanel idBase="car-kit" tab={tab}>
        {tab === 'kit' ? (
          <CarKitNavHost onAction={handleNav}>{mainScreen}</CarKitNavHost>
        ) : (
          <CarServiceSection
            service={service}
            loading={serviceBlock.state === 'loading' || woBlock.state === 'loading'}
            unknown={!hasFigures(serviceBlock) || !hasFigures(woBlock)}
            fleetSupportPhone={flow.kit?.fleetSupportPhone}
            onScanPapers={plan.on('service_papers') ? () => setPapersView('scan') : undefined}
            onOpenPapers={() => setPapersView('mine')}
            latestPaper={newestPaper}
            workOrder={workOrder}
            onOpenWorkOrder={() => {
              setPapersView('wo');
              void loadWorkOrder();
            }}
          />
        )}
      </TabPanel>
    </Screen>
  );

  return (
    <>
      {/* "Last updated" goes to the bell; with nothing to show, the words are on the page. */}
      {hasFigures(flow.screen === 'dk4' ? flow.reportsBlock : flow.kitBlock) ? (
        <SavedCopyNote blocks={[flow.screen === 'dk4' ? flow.reportsBlock : flow.kitBlock]} bellOnly />
      ) : null}
      {page}

      <CockpitSheet
        open={stopOpen && stopped}
        onOpenChange={setStopOpen}
        title="Stop"
        footer={
          <button type="button" onClick={() => setStopOpen(false)} className="ck-btn ck-btn-secondary w-full">
            OK
          </button>
        }
      >
        {service ? <DontDriveNotice service={service} fleetSupportPhone={flow.kit?.fleetSupportPhone} /> : null}
      </CockpitSheet>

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
    </>
  );
}
