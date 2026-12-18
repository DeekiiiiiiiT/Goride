import React from "react";
import { formatMaintenanceScheduledDate } from "../../../utils/maintenanceDisplayFormat";
import { FoundByInspectionKpiCard } from "./FoundByInspection";
import { StatCard } from "./maintLook";
import { cn } from "../../ui/utils";

export type MaintenanceHubKpiProps = {
  overdueCount: number;
  telemetryMissingCount: number;
  fleetTotal: number;
  nextScheduledWindow?: { date: string; site: string } | null;
  nextScheduledDateLine?: string | null;
  partsRequisition?: { status: string; detail: string } | null;
  costPerKmApprox?: number;
  pmOnTimePct?: number;
  /** Inspection findings counts; null/undefined = switch off (no card). */
  foundByInspection?: { total: number; cars: number; oldestDays: number | null } | null;
  /** Opens the Not done yet tab. */
  onOpenFound?: () => void;
  /** Step 7: parts nobody has dated, and on how many cars. Undefined = the server did not send it (no card). */
  historyUnknownParts?: number;
  historyUnknownCars?: number;
};

function Sym({ name }: { name: string }) {
  return (
    <span className="material-symbols-outlined text-[22px]" aria-hidden>
      {name}
    </span>
  );
}

const GRID: Record<number, string> = {
  3: "md:grid-cols-3",
  4: "md:grid-cols-2 xl:grid-cols-4",
  5: "md:grid-cols-3 xl:grid-cols-5",
};

/** Desktop/tablet: the row of number cards above every tab (Stitch web Screen 1). */
export function MaintenanceHubKpiCards({
  overdueCount,
  telemetryMissingCount,
  nextScheduledWindow,
  nextScheduledDateLine,
  partsRequisition,
  costPerKmApprox,
  pmOnTimePct,
  foundByInspection,
  onOpenFound,
  historyUnknownParts,
  historyUnknownCars,
}: MaintenanceHubKpiProps) {
  const showHistory = historyUnknownParts != null;
  // Removed by the owner 16 Nov: cost / km, PM on-time % and parts requisition cards.
  void partsRequisition;
  void costPerKmApprox;
  void pmOnTimePct;
  const nextLabel = nextScheduledWindow?.date ? formatMaintenanceScheduledDate(nextScheduledWindow.date) : "None yet";
  const nextHelper =
    [nextScheduledWindow?.site?.trim(), nextScheduledDateLine?.trim()].filter(Boolean).join(" · ") ||
    "No shop visit booked";
  const count = 3 + (foundByInspection ? 1 : 0) + (showHistory ? 1 : 0);

  return (
    <div className={cn("grid grid-cols-1 gap-4 sm:grid-cols-2", GRID[count])}>
      <StatCard
        tone="rose"
        icon={<Sym name="warning" />}
        value={overdueCount}
        label="Overdue service"
        helper="Cars with work past due"
      />
      {showHistory ? (
        <StatCard
          tone="violet"
          icon={<Sym name="help" />}
          value={historyUnknownParts}
          label="Last done unknown"
          helper={`Parts${historyUnknownCars ? ` on ${historyUnknownCars} car${historyUnknownCars === 1 ? "" : "s"}` : ""} · check at next service`}
          testId="mm-kpi-history-unknown"
        />
      ) : null}
      <StatCard
        tone="slate"
        icon={<Sym name="speed" />}
        value={telemetryMissingCount}
        label="No odometer reading"
        helper="Vehicles without a recent reading"
      />
      <StatCard
        tone="indigo"
        icon={<Sym name="calendar_month" />}
        value={nextLabel}
        label="Next scheduled window"
        helper={nextHelper}
      />
      {foundByInspection ? (
        <FoundByInspectionKpiCard
          total={foundByInspection.total}
          cars={foundByInspection.cars}
          oldestDays={foundByInspection.oldestDays}
          onOpen={onOpenFound}
        />
      ) : null}
    </div>
  );
}
