/**
 * Maintenance step 13 (MER-16, B6): the top of My car kit, ported from
 * docs/stitch/maintenance-rebuild-driver (screens 1–3) with the Round 2 drops (no "Dedicated Fleet Unit",
 * "1 Critical", booking slots or "Vehicle kit & insurance" rows; the booked line only names a real work order).
 *
 * Don't drive banner (when the fleet stopped the car) → Service coming up (the next 3 items, or the calm
 * "Nothing due right now") with Report a problem. The pre-shift check was removed 28 Nov 2026 (owner).
 */
import type { DriverCarService } from "../../../types/maintenance";
import { CHIP_LABEL, stoppedAtText, telHref } from "./carServiceModel";
import { DOT_CLASS, statusRow, type MyPaper } from "./servicePapersModel";
import { cardLine, type DriverWorkOrder } from "../../../services/serviceWorkOrdersApi";
import { NO_SAVED_COPY } from "../../offline/SavedCopyNote";

const WO_TONE = {
  green: "border-emerald-200 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-950 dark:text-emerald-100",
  amber: "border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-950 dark:text-amber-100",
  blue: "border-blue-200 bg-[#eff6ff] dark:bg-blue-950/50 text-slate-900 dark:text-white",
  grey: "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white",
} as const;

const CHIP_CLASS = {
  overdue: "bg-red-100 text-red-800 dark:text-red-300",
  soon: "bg-amber-100 dark:bg-amber-900/50 text-amber-900 dark:text-amber-100",
  next_visit: "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200",
} as const;

export function CarServiceSection({
  service,
  loading,
  fleetSupportPhone,
  onReport,
  onScanPapers,
  onOpenPapers,
  latestPaper,
  workOrder = null,
  onOpenWorkOrder,
  unknown = false,
}: {
  service: DriverCarService | null;
  loading: boolean;
  /** Driver offline L4: no server answer and no saved copy — never "Nothing due right now". */
  unknown?: boolean;
  fleetSupportPhone?: string | null;
  onReport: () => void;
  /** Scan service papers (D1): both added lines sit above "Report a car problem". */
  onScanPapers?: () => void;
  onOpenPapers?: () => void;
  /** The newest paper sent; nothing sent → no status row at all. */
  latestPaper?: Pick<MyPaper, "sentAt" | "chip"> | null;
  /** Service work orders (D1): the open work order for this car, if any. */
  workOrder?: DriverWorkOrder | null;
  onOpenWorkOrder?: () => void;
}) {
  const wo = workOrder ? cardLine(workOrder) : null;
  const stopped = service?.doNotDrive === true;
  const tel = telHref(fleetSupportPhone);
  const stoppedAt = stoppedAtText(service?.doNotDriveSetAt);
  const due = service?.due ?? [];

  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-3 px-4 pt-3 text-slate-900 dark:text-white" data-testid="car-service-section">
      {stopped ? (
        <div className="rounded-2xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-4" role="alert" data-testid="dnd-banner">
          <div className="flex items-start gap-3">
            <span className="material-symbols-outlined text-[28px] text-red-700 dark:text-red-300">block</span>
            <div className="min-w-0 flex-1">
              <p className="text-[18px] font-semibold text-red-900 dark:text-red-200">Don't drive this car</p>
              {service?.doNotDriveReason ? <p className="mt-1 text-[15px] text-red-900 dark:text-red-200">{service.doNotDriveReason}</p> : null}
              {stoppedAt ? <p className="mt-1 text-[13px] text-red-800/80 dark:text-red-300/80">Stopped at {stoppedAt}</p> : null}
              <p className="mt-1 text-[13px] text-red-800/80 dark:text-red-300/80">The fleet will tell you when the car is cleared.</p>
            </div>
          </div>
          {tel ? (
            <a
              href={tel}
              className="mt-3 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-red-600 text-[16px] font-semibold text-white"
            >
              <span className="material-symbols-outlined text-[20px]">call</span>
              Call the fleet
            </a>
          ) : null}
        </div>
      ) : null}

      {wo ? (
        <button
          type="button"
          onClick={onOpenWorkOrder}
          className={`flex min-h-[64px] w-full items-center gap-3 rounded-2xl border p-4 text-left shadow-sm ${WO_TONE[wo.tone]}`}
          data-testid="wo-card"
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/70 dark:bg-white/10">
            <span className="material-symbols-outlined text-[24px]">assignment</span>
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[16px] font-semibold">{wo.title}</span>
            <span className="block text-[14px] opacity-80">{wo.line}</span>
          </span>
          <span className="material-symbols-outlined text-[22px]">chevron_right</span>
        </button>
      ) : null}

      <section className="rounded-2xl bg-white dark:bg-slate-900 p-4 shadow-sm" data-testid="service-card">
        <h2 className="flex items-center gap-2 text-[17px] font-semibold text-slate-900 dark:text-white">
          <span className="material-symbols-outlined text-[20px]">build</span>
          Service coming up
        </h2>
        {loading && !service ? (
          <p className="mt-3 text-[14px] text-slate-500 dark:text-slate-400">Loading…</p>
        ) : unknown && !service ? (
          <p className="mt-3 text-[14px] text-slate-600 dark:text-slate-300">{NO_SAVED_COPY}</p>
        ) : due.length ? (
          <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
            {due.map((d) => (
              <li key={`${d.name}-${d.chip}`} className="flex items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-medium text-slate-900 dark:text-white">{d.name}</p>
                  <p className="text-[13px] text-slate-600 dark:text-slate-300">{d.line}</p>
                </div>
                <span className={`rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${CHIP_CLASS[d.chip]}`}>{CHIP_LABEL[d.chip]}</span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="mt-3 flex flex-col items-center gap-1 py-2 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300">
              <span className="material-symbols-outlined text-[28px]">check</span>
            </span>
            <p className="text-[16px] font-semibold text-slate-900 dark:text-white">Nothing due right now</p>
            {service?.nextLine ? <p className="text-[13px] text-slate-600 dark:text-slate-300">{service.nextLine}</p> : null}
          </div>
        )}
        {service?.workOrder?.garage ? (
          <div className="mt-3 flex items-center gap-2 rounded-xl bg-[#eff6ff] dark:bg-blue-950/50 px-3 py-2 text-[14px] text-[#1d4ed8] dark:text-blue-300">
            <span className="material-symbols-outlined text-[18px]">event</span>
            {service.workOrder.stage === "garage" ? `At ${service.workOrder.garage}` : `Booked: ${service.workOrder.garage}`}
          </div>
        ) : null}
        {onScanPapers ? (
          <>
            <button
              type="button"
              onClick={onScanPapers}
              className="mt-3 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[#006948] text-[16px] font-semibold text-white"
              data-testid="scan-papers"
            >
              <span className="material-symbols-outlined text-[20px]">photo_camera</span>
              Scan service papers
            </button>
            <p className="mt-2 text-center text-[14px] text-slate-600 dark:text-slate-300">Paid for a repair? Photograph the bill and send it to the fleet.</p>
            {latestPaper ? (
              <button
                type="button"
                onClick={onOpenPapers}
                className="mt-3 flex min-h-[52px] w-full items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-left"
                data-testid="paper-status-row"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#eaedff] dark:bg-slate-800">
                  <span className="material-symbols-outlined text-[20px]">description</span>
                </span>
                <span className={`h-2 w-2 rounded-full ${DOT_CLASS[latestPaper.chip]}`} aria-hidden />
                <span className="flex-1 text-[14px] text-slate-800 dark:text-slate-100">{statusRow(latestPaper)}</span>
                <span className="material-symbols-outlined text-[20px] text-slate-600 dark:text-slate-300">chevron_right</span>
              </button>
            ) : null}
          </>
        ) : null}
        <button
          type="button"
          onClick={onReport}
          className="mt-3 flex min-h-[48px] w-full items-center justify-center rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-[15px] font-semibold text-slate-900 dark:text-white"
          data-testid="report-problem"
        >
          Report a car problem
        </button>
      </section>
    </div>
  );
}
