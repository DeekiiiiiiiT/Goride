/**
 * Car page → Parts. Stitch: vehicles desktop 18 (car_page_parts), phone 19.
 * Key parts card (ready of KEY_PARTS_TOTAL, one row per key part) + one card per area of other parts on file.
 * "Open" goes to Parts database → Find parts on THIS car, on the area / key part when the parts browse can name it;
 * "Add parts" opens Add parts with this car picked.
 */
import { useQuery } from "@tanstack/react-query";
import type { VehicleCatalogRecord } from "../../../../types/vehicleCatalog";
import { fetchPartsBrowse } from "../../parts-database/partsDatabaseApi";
import { Blob, Card, Chip, CouldNotLoad, Empty, LoadingTiles, PIcon, RowBtn, areaWorld } from "../../parts-database/kit/pdbKit";
import { Bar, Code } from "./vehKit";
import { buildKeyPartRows, KEY_PARTS_TOTAL, keyPartsVerifiedCount, type KeyPartJob, type KeyPartRow } from "./keyPartsRows";
import { areaOpenFindParams, keyPartOpenFindParams } from "./partsOpenTarget";

type AreaPart = { name?: string; partNumber?: string };

type Props = {
  car: VehicleCatalogRecord;
  jobs: KeyPartJob[];
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  otherParts: Array<{ category?: string; parts?: AreaPart[] }>;
  /** Another Dominion page, in-app (no full reload). */
  onOpenPage: (page: string, params?: Record<string, string>) => void;
};

/** Find parts → this car's page (fp=car). The area / part ids come from fetchPartsBrowse (see partsOpenTarget). */
export function findPartsForCarParams(car: Pick<VehicleCatalogRecord, "id" | "make" | "model">): Record<string, string> {
  return { fp: "car", make: car.make, model: car.model, car: car.id };
}

export function addPartsForCarParams(carId: string): Record<string, string> {
  return { tab: "add-parts", vehiclesPreselectVehicleId: carId };
}

function StatusDot({ status }: { status: KeyPartRow["status"] }) {
  const look =
    status === "verified"
      ? "bg-[var(--pdb-ok-bg)] text-[var(--pdb-ok)]"
      : status === "unverified"
        ? "bg-[var(--pdb-warn-bg)] text-[var(--pdb-warn)]"
        : "bg-[var(--pdb-raised)] text-[var(--pdb-faint)]";
  const icon = status === "verified" ? "check" : status === "unverified" ? "priority_high" : "remove";
  return (
    <span aria-hidden className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${look}`}>
      <PIcon name={icon} className="text-[18px]" />
    </span>
  );
}

function StatusChip({ status }: { status: KeyPartRow["status"] }) {
  if (status === "verified") return <Chip tone="ok">Confirmed</Chip>;
  if (status === "unverified") return <Chip tone="warn">Needs checking</Chip>;
  if (status === "not_applicable") return <Chip tone="slate">Doesn&apos;t apply</Chip>;
  return <Chip tone="plain">Not on file</Chip>;
}

export function VehiclesPartsOnFileTab({ car, jobs, loading, error, onRetry, otherParts, onOpenPage }: Props) {
  // Same key and cache time as Find parts, so the two screens share one parts browse.
  const browse = useQuery({ queryKey: ["parts-browse"], queryFn: fetchPartsBrowse, staleTime: 10 * 60_000 });

  if (loading) return <LoadingTiles count={6} testId="parts-loading" />;
  if (error) return <CouldNotLoad onRetry={onRetry} />;

  const rows = buildKeyPartRows(jobs);
  const ready = keyPartsVerifiedCount(rows);
  const total = KEY_PARTS_TOTAL;
  const openAreaFind = (areaName: string) =>
    onOpenPage("parts-catalog", areaOpenFindParams(findPartsForCarParams(car), browse.data, areaName));
  const openKeyPartFind = (row: KeyPartRow) =>
    onOpenPage("parts-catalog", keyPartOpenFindParams(findPartsForCarParams(car), browse.data, row.label, row.opCode));
  const openAdd = () => onOpenPage("parts-catalog", addPartsForCarParams(car.id));

  return (
    <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start" data-testid="parts-tab">
      <Card className="flex flex-col gap-4" testId="parts-key-parts">
        <div className="flex items-center justify-between gap-3">
          <h2 className="pdb-head text-[22px] font-bold md:text-[26px]">Key parts</h2>
          <span className="pdb-num text-[26px] font-bold text-[var(--pdb-text)] md:text-[30px]" data-testid="parts-ready">
            {ready} of {total}
          </span>
        </div>
        <Bar value={ready} total={total} />
        <ul className="flex flex-col divide-y divide-[var(--pdb-border)]">
          {rows.map((row) => {
            const onFile = row.status !== "missing";
            return (
              <li key={row.opCode} className="flex items-center gap-3 py-3" data-testid="parts-key-row">
                <StatusDot status={row.status} />
                <div className="flex min-w-0 flex-1 flex-col gap-1.5 md:flex-row md:flex-wrap md:items-center md:gap-3">
                  <span className="text-[16px] font-semibold text-[var(--pdb-text)]">{row.label}</span>
                  <span className="flex flex-wrap items-center gap-2">
                    <StatusChip status={row.status} />
                    {row.partNumber ? <Code>{row.partNumber}</Code> : null}
                  </span>
                </div>
                {onFile ? (
                  <RowBtn onClick={() => openKeyPartFind(row)} aria-label={`Open ${row.label} in Find parts`} data-testid="parts-key-open">
                    Open
                  </RowBtn>
                ) : (
                  <RowBtn onClick={openAdd} data-testid="parts-key-add">
                    Add parts
                  </RowBtn>
                )}
              </li>
            );
          })}
        </ul>
      </Card>

      {otherParts.length ? (
        <div className="-mx-4 flex gap-4 overflow-x-auto px-4 pb-1 md:mx-0 md:grid md:grid-cols-2 md:overflow-visible md:px-0" data-testid="parts-areas">
          {otherParts.map((a) => {
            const cat = a.category ?? "Other";
            const count = a.parts?.length ?? 0;
            const world = areaWorld(cat);
            return (
              <Card key={cat} className="flex w-[200px] shrink-0 flex-col gap-3 md:w-auto" testId="parts-area-card">
                <Blob from={world.from} to={world.to} icon={world.icon} size={48} />
                <div>
                  <p className="pdb-head text-[19px] font-bold">{cat}</p>
                  <p className="text-[14px] text-[var(--pdb-muted)]">{count > 0 ? `${count} on file` : "Not on file"}</p>
                </div>
                {count > 0 ? (
                  <RowBtn onClick={() => openAreaFind(cat)} aria-label={`Open ${cat} in Find parts`} data-testid="parts-area-open">
                    Open
                  </RowBtn>
                ) : (
                  <RowBtn onClick={openAdd} data-testid="parts-area-add">
                    Add parts
                  </RowBtn>
                )}
              </Card>
            );
          })}
        </div>
      ) : (
        <Empty
          title="No other parts on file yet."
          action={
            <RowBtn onClick={openAdd} data-testid="parts-empty-add">
              Add parts
            </RowBtn>
          }
        />
      )}
    </div>
  );
}
