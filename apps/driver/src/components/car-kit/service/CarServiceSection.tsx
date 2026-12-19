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
import { Ban, CalendarDays, Check, ChevronRight, ClipboardList, FileText, Phone, ScanLine, TriangleAlert } from "lucide-react";
import { InfoTip } from "../../cockpit/InfoTip";
import { Chip } from "../../fleet/expenses/ExpenseListParts";

const WO_TONE = {
  green: "border-[var(--ck-mint)] bg-[var(--ck-chip-active-bg)] text-[var(--ck-accent)]",
  amber: "border-[var(--ck-gold)] bg-transparent text-[var(--ck-gold)]",
  blue: "border-[var(--ck-raised-border)] bg-[var(--ck-glass)] text-[var(--ck-text)]",
  grey: "border-[var(--ck-raised-border)] bg-[var(--ck-glass)] text-[var(--ck-text)]",
} as const;

const CHIP_TONE = { overdue: "danger", soon: "gold", next_visit: "neutral" } as const;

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
    <div className="flex w-full flex-col gap-4 px-4 pt-1 text-[var(--ck-text)]" data-testid="car-service-section">
      {stopped ? (
        <div className="rounded-3xl border border-[var(--ck-danger-border)] p-5" role="alert" data-testid="dnd-banner">
          <div className="flex items-start gap-3">
            <Ban className="h-7 w-7 shrink-0 text-[var(--ck-danger)]" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-[18px] font-semibold text-[var(--ck-danger)]">Don't drive this car</p>
              {service?.doNotDriveReason ? <p className="mt-1 text-[15px] text-[var(--ck-danger)]">{service.doNotDriveReason}</p> : null}
              {stoppedAt ? <p className="mt-1 text-[13px] text-[var(--ck-danger)]/80">Stopped at {stoppedAt}</p> : null}
              <p className="mt-1 text-[13px] text-[var(--ck-danger)]/80">The fleet will tell you when the car is cleared.</p>
            </div>
          </div>
          {tel ? (
            <a
              href={tel}
              className="ck-btn ck-btn-danger mt-3 w-full gap-2"
            >
              <Phone className="h-5 w-5" aria-hidden />
              Call the fleet
            </a>
          ) : null}
        </div>
      ) : null}

      {wo ? (
        <button
          type="button"
          onClick={onOpenWorkOrder}
          className={`flex min-h-[64px] w-full items-center gap-3 rounded-3xl border p-4 text-left ${WO_TONE[wo.tone]}`}
          data-testid="wo-card"
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--ck-glass)]">
            <ClipboardList className="h-6 w-6" aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[16px] font-semibold">{wo.title}</span>
            <span className="block text-[14px] opacity-80">{wo.line}</span>
          </span>
          <ChevronRight className="h-5 w-5" aria-hidden />
        </button>
      ) : null}

      <section className="ck-glass rounded-3xl px-5 py-4" data-testid="service-card">
        <div className="flex items-center gap-1">
          <h2 className="text-[18px] font-semibold ck-text">Service coming up</h2>
          {onScanPapers ? (
            <InfoTip label="About service papers" text="Paid for a repair? Scan the bill and send it to the fleet." />
          ) : null}
        </div>
        {loading && !service ? (
          <p className="mt-3 text-[15px] ck-muted" role="status">Loading…</p>
        ) : unknown && !service ? (
          <p className="mt-3 text-[15px] ck-muted">{NO_SAVED_COPY}</p>
        ) : due.length ? (
          <ul className="mt-1 divide-y divide-[var(--ck-raised-border)]">
            {due.map((d) => (
              <li key={`${d.name}-${d.chip}`} className="flex min-h-[52px] items-center gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="text-[16px] ck-text">{d.name}</p>
                  {d.line ? <p className="text-[13px] ck-muted">{d.line}</p> : null}
                </div>
                <Chip tone={CHIP_TONE[d.chip]}>{CHIP_LABEL[d.chip]}</Chip>
              </li>
            ))}
          </ul>
        ) : (
          <div className="mt-3 flex items-center gap-3">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--ck-chip-active-bg)] ck-accent">
              <Check className="h-6 w-6" aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="text-[16px] font-semibold ck-text">Nothing due right now</p>
              {service?.nextLine ? <p className="text-[13px] ck-muted">{service.nextLine}</p> : null}
            </div>
          </div>
        )}
        {service?.workOrder?.garage ? (
          <div className="mt-3 flex min-h-12 items-center gap-2 rounded-2xl border border-[var(--ck-raised-border)] px-4 text-[15px] ck-text">
            <CalendarDays className="h-5 w-5 shrink-0 ck-accent" aria-hidden />
            {service.workOrder.stage === "garage" ? `At ${service.workOrder.garage}` : `Booked: ${service.workOrder.garage}`}
          </div>
        ) : null}
        {onScanPapers && latestPaper ? (
          <button
            type="button"
            onClick={onOpenPapers}
            className="mt-3 flex min-h-[52px] w-full items-center gap-3 rounded-2xl border border-[var(--ck-raised-border)] px-4 text-left"
            data-testid="paper-status-row"
          >
            <FileText className="h-5 w-5 shrink-0 ck-accent" aria-hidden />
            <span className={`h-2 w-2 shrink-0 rounded-full ${DOT_CLASS[latestPaper.chip]}`} aria-hidden />
            <span className="flex-1 text-[15px] ck-text">{statusRow(latestPaper)}</span>
            <ChevronRight className="h-5 w-5 ck-muted" aria-hidden />
          </button>
        ) : null}
        {onScanPapers ? (
          <button type="button" onClick={onScanPapers} className="ck-btn ck-btn-secondary mt-4 w-full gap-2" data-testid="scan-papers">
            <ScanLine className="h-5 w-5" aria-hidden />
            Scan service papers
          </button>
        ) : null}
        <button type="button" onClick={onReport} className="ck-btn ck-btn-secondary mt-3 w-full gap-2" data-testid="report-problem">
          <TriangleAlert className="h-5 w-5 ck-gold" aria-hidden />
          Report a car problem
        </button>
      </section>
    </div>
  );
}
