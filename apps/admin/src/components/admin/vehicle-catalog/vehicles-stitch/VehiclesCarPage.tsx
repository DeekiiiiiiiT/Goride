// Stitch: vehicles desktop 14–28, phone 15–31 (car header, tabs, ⋯ menu, retire). Tabs live in their own files.
import { ManualBadge } from "../ManualBadge";
import { useState, type ReactNode } from "react";
import { versionDifferenceLabel, versionYearsLabel } from "@roam/vehicle-catalog-core";
import type { VehicleCatalogRecord } from "../../../../types/vehicleCatalog";
import { Btn, Card, ConfirmDanger, IconBtn, Sheet } from "../../parts-database/kit/pdbKit";
import { useCarJob } from "../../car-jobs/CarJobPage";
import { goDominionPage } from "../../parts-database/partsCatalogUrl";
import { Code, MakerTile, MenuRow, PhoneBottom, TabBar, VehiclesFrame } from "./vehKit";

export type CarTab = "overview" | "specs" | "schedule" | "parts" | "coverage" | "sisters" | "history";
export const CAR_TABS: CarTab[] = ["overview", "specs", "schedule", "parts", "coverage", "sisters", "history"];

export function carTitleLine(car: VehicleCatalogRecord): string {
  return `${versionYearsLabel(car.production_start_year, car.production_end_year)} · ${versionDifferenceLabel(car)}`;
}

export function VehiclesCarPage({
  car,
  logoPath,
  tab,
  onTab,
  counts,
  crumbs,
  onAddSpec,
  onEditDetails,
  onQuickLook,
  onRetire,
  retireBusy,
  phonePrimary,
  children,
}: {
  car: VehicleCatalogRecord;
  logoPath?: string | null;
  tab: CarTab;
  onTab: (t: CarTab) => void;
  counts: { specs: number | null; parts: number | null; sisters: number | null };
  crumbs: Array<{ label: string; onClick?: () => void }>;
  onAddSpec: () => void;
  onEditDetails: () => void;
  onQuickLook?: () => void;
  onRetire: () => Promise<void>;
  retireBusy: boolean;
  /** Phone sticky main button; null = the tab shows its own. */
  phonePrimary?: ReactNode | null;
  children: ReactNode;
}) {
  const job = useCarJob(car.id).data;
  const unfinished = Boolean(job && !("movedTo" in job) && job.job && job.next);
  const finish = () => goDominionPage("pending-motor-vehicles", { job: car.id });
  const [menu, setMenu] = useState(false);
  const [retireOpen, setRetireOpen] = useState(false);
  const years = versionYearsLabel(car.production_start_year, car.production_end_year);
  const diff = versionDifferenceLabel(car);
  const [drive, ...rest] = diff.split(" · ");
  const tabs: Array<{ id: CarTab; label: string; count?: number | null }> = [
    { id: "overview", label: "Overview" },
    { id: "specs", label: "Specs", count: counts.specs },
    { id: "schedule", label: "Service" },
    { id: "parts", label: "Parts", count: counts.parts },
    { id: "coverage", label: "Coverage" },
    { id: "sisters", label: "Sister cars", count: counts.sisters },
    { id: "history", label: "Changes" },
  ];
  const carName = `${car.make} ${car.model} ${years} · ${drive}`;

  return (
    <VehiclesFrame crumbs={crumbs} title={null} glowMake={car.make} testId="vehicles-car-page">
      <div className="flex items-center gap-2 md:hidden">
        <IconBtn icon="arrow_back" label={`Back to ${car.model} versions`} onClick={() => crumbs[crumbs.length - 2]?.onClick?.()} />
        <span className="pdb-head min-w-0 flex-1 truncate text-[20px] font-bold">{car.make} {car.model}</span>
        <span data-testid="car-more">
          <IconBtn icon="more_horiz" label="More" onClick={() => setMenu(true)} />
        </span>
      </div>

      <Card className="relative overflow-hidden" testId="car-hero">
        <div className="pointer-events-none absolute inset-0 opacity-20" style={{ background: "linear-gradient(120deg, var(--pdb-glow-b), transparent 60%)" }} />
        <div className="relative flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex min-w-0 items-center gap-4">
            <MakerTile make={car.make} logoPath={logoPath} size={72} />
            <div className="flex min-w-0 flex-col gap-1.5">
              <h1 className="pdb-head text-[28px] font-extrabold leading-tight tracking-tight md:text-[40px]" data-testid="car-title">
                {car.make} {car.model}
              </h1>
              <p className="pdb-head text-[16px] font-semibold text-[var(--pdb-muted)] md:text-[19px]">
                {years} · {drive}
                {rest.length ? <span className="font-medium"> · {rest.join(" · ")}</span> : null}
              </p>
              <ManualBadge carId={car.id} />
              {car.chassis_code || car.engine_code ? (
                <p className="flex flex-wrap gap-2">
                  {car.chassis_code ? <Code>{car.chassis_code}</Code> : null}
                  {car.engine_code ? <Code>{car.engine_code}</Code> : null}
                </p>
              ) : null}
            </div>
          </div>
          {unfinished ? <Btn icon="flag" className="w-full md:hidden" onClick={finish} data-testid="car-finish-phone">Finish this car</Btn> : null}
          <div className="hidden items-center gap-3 md:flex">
            {unfinished ? <Btn icon="flag" className="!whitespace-nowrap" onClick={finish} data-testid="car-finish">Finish this car</Btn> : null}
            <Btn kind="primary" icon="add" onClick={onAddSpec} data-testid="car-add-spec">Add spec</Btn>
            <Btn icon="edit" onClick={onEditDetails} data-testid="car-edit-details">Edit details</Btn>
            <span data-testid="car-more-desktop">
              <IconBtn icon="more_horiz" label="More" onClick={() => setMenu(true)} />
            </span>
          </div>
        </div>
      </Card>

      <TabBar label="Car sections" tabs={tabs} value={tab} onChange={onTab} testIdPrefix="car-tab" sticky />

      <div className="flex flex-col gap-6" data-testid={`car-panel-${tab}`}>{children}</div>

      {phonePrimary === null ? null : (
        <PhoneBottom>
          {phonePrimary ?? <Btn kind="primary" icon="add" onClick={onAddSpec} className="w-full">Add spec</Btn>}
        </PhoneBottom>
      )}

      {menu ? (
        <Sheet label={carName} onClose={() => setMenu(false)} width={480} testId="car-menu-sheet" footer={<Btn onClick={() => setMenu(false)}>Close</Btn>}>
          <p className="pdb-head mb-4 text-[19px] font-bold">{carName}</p>
          <div className="flex flex-col gap-2">
            <MenuRow icon="add" title="Add spec" onClick={() => { setMenu(false); onAddSpec(); }} testId="menu-add-spec" />
            <MenuRow icon="edit" title="Edit details" onClick={() => { setMenu(false); onEditDetails(); }} testId="menu-edit-details" />
            {onQuickLook ? <MenuRow icon="visibility" title="Quick look" onClick={() => { setMenu(false); onQuickLook(); }} testId="menu-quick-look" /> : null}
            <div className="my-1 h-px bg-[var(--pdb-border)]" />
            <MenuRow icon="archive" title="Retire this car" danger onClick={() => { setMenu(false); setRetireOpen(true); }} testId="menu-retire" />
          </div>
        </Sheet>
      ) : null}

      {retireOpen ? (
        <ConfirmDanger
          title={`Retire ${carName}?`}
          body="It leaves the car pickers in Fleet and Plug. Its parts stay on file."
          confirmLabel="Retire"
          busy={retireBusy}
          onClose={() => setRetireOpen(false)}
          onConfirm={() => void onRetire().then(() => setRetireOpen(false), () => undefined)}
        />
      ) : null}
    </VehiclesFrame>
  );
}
