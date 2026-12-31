/**
 * Car page → Overview. Stitch: vehicles desktop 14 (car_page_overview) + 42 (dark), phone 15 + 45.
 * Desktop: main column (what powers it, Facts, maker's Tyres · Battery · Bulbs) + side column (At a glance, Sister cars).
 * Phone: At a glance first, then the same cards in one column.
 * Facts come only from the car's own columns (audit V4). Readiness comes from the key-parts jobs; nothing is typed in.
 */
import type { VehicleCatalogRecord } from "../../../../types/vehicleCatalog";
import type { SisterVehicleRow } from "../vehiclesCatalogApi";
import { factValue, productionRunLabel } from "./vehiclesStitchShared";
import { versionYearsLabel } from "@roam/vehicle-catalog-core";
import { Btn, Card, CouldNotLoad, InfoTip, PIcon, RowBtn } from "../../parts-database/kit/pdbKit";
import { FactTile, MakerTile, ReadyRing } from "./vehKit";
import { PowertrainCard } from "./PowertrainCard";
import { MakerSpecsCards } from "./MakerSpecsCards";
import { ManualBadge } from "../ManualBadge";
import { useManualVerification, verificationLine } from "./manualVerification";
import { buildKeyPartRows, keyPartsVerifiedCount } from "./keyPartsRows";
import { buildSpecTableRows } from "./VehiclesCarSpecsTab";
import { otherBadgeSisters, SisterOpenBtn, sisterOpenTarget } from "./VehiclesSisterTab";

type SpecRow = { specKey?: string; value?: string | null };
type JobRow = { status?: string; section?: string; opCode?: string };

type Props = {
  car: VehicleCatalogRecord;
  specs: SpecRow[];
  jobs: JobRow[];
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  sisters: SisterVehicleRow[];
  logoByMake: Map<string, string | null | undefined>;
  items: VehicleCatalogRecord[];
  onOpenCar: (r: VehicleCatalogRecord) => void;
  onTabParts: () => void;
  onAddFact: () => void;
  token: string;
  onPowertrainSaved: (patch: Partial<VehicleCatalogRecord> & { id: string }) => void;
};

function Skel({ className }: { className: string }) {
  return <div className={`pdb-skel rounded-[16px] ${className}`} />;
}

export function VehiclesOverviewTab({
  car,
  specs,
  jobs,
  loading,
  error,
  onRetry,
  sisters,
  logoByMake,
  items,
  onOpenCar,
  onTabParts,
  onAddFact,
  token,
  onPowertrainSaved,
}: Props) {
  const verification = useManualVerification(token, [car.id]).get(car.id);
  const facts: Array<{ label: string; value: string | null }> = [
    { label: "Built", value: productionRunLabel(car) || versionYearsLabel(car.production_start_year, car.production_end_year) },
    { label: "Body", value: factValue(car.body_type) },
    { label: "Drive", value: factValue(car.drivetrain) },
    { label: "Engine", value: factValue(car.engine_code) },
    { label: "Fuel", value: factValue(car.fuel_type ?? car.fuel_category) },
    { label: "Gearbox", value: factValue(car.transmission) },
    { label: "Seats", value: factValue(car.seating_capacity) },
    { label: "Doors", value: factValue(car.doors) },
  ];

  // The key parts this kind of car has, counted the same way as the Parts tab.
  const keyParts = buildKeyPartRows(jobs, car);
  const ready = keyPartsVerifiedCount(keyParts);
  // Specs on file / not on file over the real spec rows (the Specs tab's 19), never a guessed total.
  const specRows = buildSpecTableRows(car, [], specs, []);
  const specsOnFile = specRows.filter((r) => r.value).length;
  const specsMissing = specRows.length - specsOnFile;

  const areaCounts = new Map<string, number>();
  for (const j of jobs) {
    if (j.status !== "verified" || !j.section) continue;
    areaCounts.set(j.section, (areaCounts.get(j.section) ?? 0) + 1);
  }

  const sisterRows = otherBadgeSisters(car, sisters).slice(0, 4);

  const glance = (
    <Card className="flex flex-col gap-5" testId="overview-glance">
      <h2 className="pdb-head text-[22px] font-bold">At a glance</h2>
      {loading ? (
        <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading" data-testid="overview-glance-loading">
          <Skel className="mx-auto h-[120px] w-[120px] !rounded-full lg:h-[168px] lg:w-[168px]" />
          <div className="grid grid-cols-2 gap-3">
            <Skel className="h-[88px]" />
            <Skel className="h-[88px]" />
          </div>
        </div>
      ) : error ? (
        <CouldNotLoad onRetry={onRetry} />
      ) : (
        <>
          <div className="flex items-center gap-4 lg:flex-col">
            <span className="lg:hidden">
              <ReadyRing ready={ready} total={keyParts.length} size={88} testId="overview-ready-ring" />
            </span>
            <span className="hidden lg:inline-flex">
              <ReadyRing ready={ready} total={keyParts.length} size={168} label="key parts ready" />
            </span>
            <p className="pdb-head text-[17px] font-bold lg:hidden">key parts ready</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex min-h-[88px] flex-col justify-center rounded-[16px] bg-[var(--pdb-ok-bg)] p-4" data-testid="overview-specs-on-file">
              <span className="pdb-num text-[22px] text-[var(--pdb-ok)]">{specsOnFile}</span>
              <span className="text-[13px] text-[var(--pdb-ok)]">specs on file</span>
            </div>
            <div className="flex min-h-[88px] flex-col justify-center rounded-[16px] bg-[var(--pdb-raised)] p-4" data-testid="overview-specs-missing">
              <span className="pdb-num text-[22px] text-[var(--pdb-text)]">{specsMissing}</span>
              <span className="text-[13px] text-[var(--pdb-muted)]">not on file</span>
            </div>
          </div>
          {areaCounts.size ? (
            <ul className="flex flex-col divide-y divide-[var(--pdb-border)] text-[14px]" data-testid="overview-areas">
              {[...areaCounts.entries()].map(([name, n]) => (
                <li key={name} className="flex justify-between gap-3 py-2">
                  <span className="text-[var(--pdb-text)]">{name}</span>
                  <span className="pdb-num text-[var(--pdb-muted)]">{n} on file</span>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      )}
      <Btn className="w-full" icon="inventory_2" onClick={onTabParts} data-testid="overview-see-parts">
        See parts
      </Btn>
    </Card>
  );

  const factsCard = (
    <Card className="flex flex-col gap-5" testId="overview-facts">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="pdb-head text-[22px] font-bold">Facts</h2>
        <div className="flex items-center gap-2">
          <ManualBadge carId={car.id} />
          {verification ? (
            <span data-testid="car-verification-line">
              <InfoTip label="Where these facts come from" text={verificationLine(verification)} />
            </span>
          ) : null}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {facts.map((f) => (
          <FactTile key={f.label} label={f.label} testId="overview-fact">
            {f.value ? (
              <span className="break-words">{f.value}</span>
            ) : (
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[14px] font-medium text-[var(--pdb-muted)]">Not on file</span>
                <RowBtn onClick={onAddFact} aria-label={`Add ${f.label.toLowerCase()}`} data-testid="overview-fact-add">
                  Add
                </RowBtn>
              </span>
            )}
          </FactTile>
        ))}
      </div>
    </Card>
  );

  const sistersCard = sisterRows.length ? (
    <Card className="flex flex-col gap-3" testId="overview-sisters">
      <h2 className="pdb-head text-[22px] font-bold">Sister cars</h2>
      <ul className="flex flex-col divide-y divide-[var(--pdb-border)]">
        {sisterRows.map((s) => (
          <li key={s.id} className="flex items-center gap-3 py-2.5">
            <MakerTile make={s.make} logoPath={logoByMake.get(s.make.toLowerCase())} size={40} />
            <span className="min-w-0 flex-1 truncate text-[16px] font-semibold text-[var(--pdb-text)]">{s.make} {s.model}</span>
            <SisterOpenBtn target={sisterOpenTarget(car, s, items)} onOpen={onOpenCar} testId="overview-sister-open" />
          </li>
        ))}
      </ul>
    </Card>
  ) : null;

  // Phone: the two columns dissolve (contents) so the cards can be ordered: At a glance first (phone 15).
  return (
    <div className="flex flex-col gap-6 lg:grid lg:grid-cols-3 lg:items-start" data-testid="overview-tab">
      <div className="contents lg:col-span-2 lg:flex lg:flex-col lg:gap-6">
        <div className="order-2 lg:order-none">
          {/* key = id + status so a confirm elsewhere resets the card. */}
          <PowertrainCard key={`${car.id}-${car.powertrain_status}`} car={car} token={token} canWrite onSaved={onPowertrainSaved} />
        </div>
        <div className="order-3 lg:order-none">{factsCard}</div>
        {/* Build step 6b: the car maker's tyres, battery and bulbs from the owner's manual (shows once approved). */}
        <div className="order-4 lg:order-none">
          <MakerSpecsCards token={token} vehicleCatalogId={car.id} />
        </div>
      </div>
      <div className="contents lg:flex lg:flex-col lg:gap-6">
        <div className="order-1 lg:order-none">{glance}</div>
        {sistersCard ? <div className="order-5 lg:order-none">{sistersCard}</div> : null}
      </div>
    </div>
  );
}
