/**
 * Car page → Sister cars. Stitch: vehicles desktop 20 (car_page_sister_cars), phone 21.
 * "Link another sister car" is left out until there is a save behind it (no dead buttons).
 */
import { versionDifferenceLabel, versionYearsLabel } from "@roam/vehicle-catalog-core";
import type { VehicleCatalogRecord } from "../../../../types/vehicleCatalog";
import { Btn, Card, CouldNotLoad, Empty, InfoTip, LoadingTiles, PIcon } from "../../parts-database/kit/pdbKit";
import type { SisterVehicleRow } from "../vehiclesCatalogApi";
import { Code, MakerTile } from "./vehKit";

/**
 * The sister cars shown on the car page (Overview list and this tab): another badge = a different make OR model.
 * One entry per make + model, so the list matches the tab's count bubble.
 */
export function otherBadgeSisters(car: Pick<VehicleCatalogRecord, "make" | "model">, sisters: SisterVehicleRow[]): SisterVehicleRow[] {
  const seen = new Set<string>();
  const out: SisterVehicleRow[] = [];
  for (const s of sisters) {
    if (s.make === car.make && s.model === car.model) continue;
    const k = `${s.make}|${s.model}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(s);
  }
  return out;
}

/** The loaded car "Open" goes to for a sister, or null when that car isn't in the list (Open is then disabled). */
export function sisterOpenTarget(car: VehicleCatalogRecord, s: SisterVehicleRow, items: VehicleCatalogRecord[]): VehicleCatalogRecord | null {
  return items.find((r) => r.id === s.id) ?? items.find((r) => r.make === s.make && r.model === s.model && r.id !== car.id) ?? null;
}

export const SISTER_NOT_LOADED = "This car isn't in the Vehicles list yet.";

/** "Open" for a sister car: disabled with a tooltip when the car isn't loaded. */
export function SisterOpenBtn({ target, onOpen, className = "", testId }: { target: VehicleCatalogRecord | null; onOpen: (r: VehicleCatalogRecord) => void; className?: string; testId?: string }) {
  return (
    <span title={target ? undefined : SISTER_NOT_LOADED} className={className}>
      <Btn
        className="w-full"
        disabled={!target}
        aria-label={target ? undefined : `Open (${SISTER_NOT_LOADED})`}
        data-testid={testId}
        onClick={() => target && onOpen(target)}
      >
        Open
      </Btn>
    </span>
  );
}

type Props = {
  car: VehicleCatalogRecord;
  sisters: SisterVehicleRow[];
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  items: VehicleCatalogRecord[];
  logoByMake: Map<string, string | null | undefined>;
  onOpenCar: (r: VehicleCatalogRecord) => void;
};

export function VehiclesSisterTab({ car, sisters, loading, error, onRetry, items, logoByMake, onOpenCar }: Props) {
  if (loading) return <LoadingTiles count={3} testId="sisters-loading" />;
  if (error) return <CouldNotLoad onRetry={onRetry} />;
  const badges = otherBadgeSisters(car, sisters);

  return (
    <div className="flex flex-col gap-6" data-testid="sisters-tab">
      <Card className="flex items-center gap-4 !py-3 md:!py-4">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--pdb-tint)] text-[var(--pdb-accent)]">
          <PIcon name="link" className="text-[20px]" />
        </span>
        <p className="flex-1 text-[15px] text-[var(--pdb-text)]">Same car sold under other badges.</p>
        <InfoTip label="About sister cars" text="Most parts and specs are shared between sister cars." />
      </Card>
      {badges.length === 0 ? (
        <Empty title="No sister cars are linked to this car." />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {badges.map((s) => {
            const versions = items.filter((r) => r.make === s.make && r.model === s.model && r.id !== car.id);
            const match = versions.length ? versions : items.filter((r) => r.id === s.id);
            const target = sisterOpenTarget(car, s, items);
            return (
              <Card key={s.id} className="flex flex-col gap-4" testId="sister-card">
                <div className="flex items-center gap-4">
                  <MakerTile make={s.make} logoPath={logoByMake.get(s.make.toLowerCase())} size={56} />
                  <div className="min-w-0 flex-1">
                    <p className="pdb-head truncate text-[22px] font-bold">{s.make} {s.model}</p>
                    <p className="text-[14px] text-[var(--pdb-muted)]">
                      {match.length} version{match.length === 1 ? "" : "s"}
                    </p>
                  </div>
                </div>
                {match.length ? (
                  <ul className="flex flex-col divide-y divide-[var(--pdb-border)]">
                    {match.map((v) => (
                      <li key={v.id} className="flex min-h-[56px] items-center justify-between gap-3 py-2">
                        <span className="text-[15px] text-[var(--pdb-text)]">
                          {versionYearsLabel(v.production_start_year, v.production_end_year)} · {versionDifferenceLabel(v)}
                        </span>
                        {v.chassis_code ? <Code>{v.chassis_code}</Code> : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
                <SisterOpenBtn target={target} onOpen={onOpenCar} className="mt-auto block" testId="sister-open" />
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
