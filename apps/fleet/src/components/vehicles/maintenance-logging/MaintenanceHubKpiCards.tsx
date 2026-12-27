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
  partsRequisition?: { status: string; detail: string } | null;
  costPerKmApprox?: number;
  pmOnTimePct?: number;
  /** Inspection findings counts; null/undefined = switch off (no card). */
  foundByInspection?: { total: number; cars: number; oldestDays: number | null } | null;
  /** Opens the Not done yet tab. */
  onOpenFound?: () => void;
  /** Step 7: parts nobody has dated. Undefined = the server did not send it (no card). */
  historyUnknownParts?: number;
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
  partsRequisition,
  costPerKmApprox,
  pmOnTimePct,
  foundByInspection,
  onOpenFound,
  historyUnknownParts,
}: MaintenanceHubKpiProps) {
  const showHistory = historyUnknownParts != null;
  // Removed by the owner 16 Nov: cost / km, PM on-time % and parts requisition cards.
  void partsRequisition;
  void costPerKmApprox;
  void pmOnTimePct;
  const nextLabel = nextScheduledWindow?.date ? formatMaintenanceScheduledDate(nextScheduledWindow.date) : "None yet";
  const count = 3 + (foundByInspection ? 1 : 0) + (showHistory ? 1 : 0);

  return (
    <div className={cn("grid grid-cols-1 gap-4 sm:grid-cols-2", GRID[count])}>
      <StatCard
        tone="rose"
        icon={<Sym name="warning" />}
        value={overdueCount}
        label="Overdue service"
      />
      {showHistory ? (
        <StatCard
          tone="violet"
          icon={<Sym name="help" />}
          value={historyUnknownParts}
          label="Last done unknown"
          testId="mm-kpi-history-unknown"
        />
      ) : null}
      <StatCard
        tone="slate"
        icon={<Sym name="speed" />}
        value={telemetryMissingCount}
        label="No odometer reading"
      />
      <StatCard
        tone="indigo"
        icon={<Sym name="calendar_month" />}
        value={nextLabel}
        label="Next service due"
      />
      {foundByInspection ? (
        <FoundByInspectionKpiCard
          total={foundByInspection.total}
          onOpen={onOpenFound}
        />
      ) : null}
    </div>
  );
}
