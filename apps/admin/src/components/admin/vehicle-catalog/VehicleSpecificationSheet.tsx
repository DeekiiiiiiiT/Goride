/**
 * Quick look (Stitch: quick_look_side_sheet desktop / quick_look_sheet phone): kit Sheet = right side sheet on
 * desktop, full-height bottom sheet on phone. Tabs live in VehicleAutoMatchTabs; the Specs tab is built here.
 * Also opened from the legacy "Import and tools" table (VehicleCatalogManager): `<VehicleSpecificationSheet record onClose />`.
 */
import type { ReactNode } from "react";
import { type VehicleCatalogRecord } from "../../../types/vehicleCatalog";
import { Btn, GroupTitle, Sheet } from "../parts-database/kit/pdbKit";
import { FactTile } from "./vehicles-stitch/vehKit";
import { VehicleAutoMatchTabs } from "./VehicleAutoMatchTabs";
import { VehicleCarSpecsSection } from "./VehicleCarSpecsSection";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const nf = new Intl.NumberFormat("en-US");

function has(v: unknown): boolean {
  return v != null && v !== "" && !(typeof v === "number" && !Number.isFinite(v));
}
function dash(value: unknown): string {
  return has(value) ? String(value) : "—";
}
function num(value: number | null | undefined, suffix = ""): string {
  if (value == null || !Number.isFinite(Number(value))) return "—";
  return `${nf.format(Math.round(Number(value)))}${suffix}`;
}
function monthYear(year: number | null | undefined, month: number | null | undefined): string {
  if (!year || year >= 9999) return "now";
  return month && month >= 1 && month <= 12 ? `${MONTHS[month - 1]} ${year}` : String(year);
}
function joinBits(bits: Array<string | null | undefined | false>): string {
  const out = bits.filter((b): b is string => Boolean(b && String(b).trim()));
  return out.length ? out.join(" · ") : "—";
}

function displacementLine(r: VehicleCatalogRecord): string {
  const cc = has(r.engine_displacement_cc) ? `${nf.format(Math.round(Number(r.engine_displacement_cc)))} cc` : null;
  const liters = has(r.engine_displacement_l) ? `${r.engine_displacement_l} L` : null;
  if (cc && liters) return `${cc} / ${liters}`;
  return cc || liters || "—";
}

function economyLine(r: VehicleCatalogRecord): string {
  if (r.fuel_economy_km_per_l == null || !Number.isFinite(Number(r.fuel_economy_km_per_l))) return "—";
  const kmL = Number(r.fuel_economy_km_per_l);
  const l100 = kmL > 0 ? (100 / kmL).toFixed(1) : null;
  return l100 ? `${l100} L/100km` : `${kmL} km/L`;
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <GroupTitle>{title}</GroupTitle>
      <div className="grid grid-cols-2 gap-3">{children}</div>
    </section>
  );
}

/** Every field the old spec sheet showed, as plain-word tiles (the summary tiles first, as drawn). */
export function VehicleSpecTiles({ record: r }: { record: VehicleCatalogRecord }) {
  const built = `${monthYear(r.production_start_year, r.production_start_month)} – ${monthYear(r.production_end_year, r.production_end_month)}`;
  const litres = has(r.engine_displacement_l)
    ? `${r.engine_displacement_l} L`
    : has(r.engine_displacement_cc)
      ? `${nf.format(Math.round(Number(r.engine_displacement_cc)))} cc`
      : null;
  const power = has(r.horsepower) ? `${r.horsepower} hp` : null;
  const tank = has(r.fuel_tank_capacity) ? `${r.fuel_tank_capacity} ${r.fuel_tank_unit || "L"} tank` : null;
  const size =
    has(r.length_mm) && has(r.width_mm) && has(r.height_mm)
      ? `${nf.format(Number(r.length_mm))} × ${nf.format(Number(r.width_mm))} × ${nf.format(Number(r.height_mm))} mm`
      : "—";
  const torque = has(r.torque) ? `${r.torque}${r.torque_unit ? ` ${r.torque_unit}` : ""}` : "—";
  const era = [r.generation, r.chassis_code].filter(Boolean).join(" ") || "—";
  return (
    <div className="flex flex-col gap-6" data-testid="quick-look-specs">
      <div className="grid grid-cols-2 gap-3">
        <FactTile label="Built">{built}</FactTile>
        <FactTile label="Body">{joinBits([r.body_type, has(r.doors) ? `${r.doors} doors` : null])}</FactTile>
        <FactTile label="Engine">{joinBits([litres, r.engine_configuration, power])}</FactTile>
        <FactTile label="Gearbox">{dash(r.transmission)}</FactTile>
        <FactTile label="Drive">{dash(r.drivetrain)}</FactTile>
        <FactTile label="Fuel">{joinBits([r.fuel_type || r.fuel_category, tank])}</FactTile>
        <FactTile label="Size">{size}</FactTile>
        <FactTile label="Weight">{num(r.curb_weight_kg, " kg")}</FactTile>
        <FactTile label="Seats">{dash(r.seating_capacity)}</FactTile>
        <FactTile label="Tyres">{dash(r.tire_size)}</FactTile>
      </div>
      <Group title="The car">
        <FactTile label="Generation and frame">{era}</FactTile>
        <FactTile label="Grade">{dash(r.catalog_trim || r.trim_series)}</FactTile>
        <FactTile label="Model code">{dash(r.full_model_code || r.chassis_code)}</FactTile>
        <FactTile label="Series / update">{dash(r.trim_series)}</FactTile>
      </Group>
      <Group title="Engine and gearbox">
        <FactTile label="Engine code">{joinBits([r.engine_code, r.engine_type])}</FactTile>
        <FactTile label="Engine size">{displacementLine(r)}</FactTile>
        <FactTile label="Power">{power ?? "—"}</FactTile>
        <FactTile label="Torque">{torque}</FactTile>
        <FactTile label="Final drive ratio">{dash(r.final_drive)}</FactTile>
      </Group>
      <Group title="Fuel">
        <FactTile label="Fuel system">{dash(r.fuel_category || r.fuel_type)}</FactTile>
        <FactTile label="Fuel grade">{dash(r.fuel_grade || r.fuel_type)}</FactTile>
        <FactTile label="Tank">{has(r.fuel_tank_capacity) ? `${r.fuel_tank_capacity}${r.fuel_tank_unit ? ` ${r.fuel_tank_unit}` : ""}` : "—"}</FactTile>
        <FactTile label="Average economy">{economyLine(r)}</FactTile>
      </Group>
      <Group title="Size and weight">
        <FactTile label="Length">{num(r.length_mm, " mm")}</FactTile>
        <FactTile label="Width">{num(r.width_mm, " mm")}</FactTile>
        <FactTile label="Height">{num(r.height_mm, " mm")}</FactTile>
        <FactTile label="Wheelbase">{num(r.wheelbase_mm, " mm")}</FactTile>
        <FactTile label="Empty weight">{num(r.curb_weight_kg, " kg")}</FactTile>
        <FactTile label="Full weight">{num(r.gross_vehicle_weight_kg, " kg")}</FactTile>
        <FactTile label="Most it carries">{num(r.max_payload_kg, " kg")}</FactTile>
        <FactTile label="Most it tows">{num(r.max_towing_kg, " kg")}</FactTile>
      </Group>
      <VehicleCarSpecsSection variantId={r.id} />
    </div>
  );
}

export function VehicleSpecificationSheet({
  record: r,
  onClose,
  onOpenCar,
}: {
  record: VehicleCatalogRecord;
  onClose: () => void;
  /** When given, the footer shows "Open car page" (the model page passes it). */
  onOpenCar?: () => void;
}) {
  return (
    <Sheet
      label={`Quick look: ${r.make} ${r.model}`}
      onClose={onClose}
      testId="quick-look-sheet"
      footer={
        <>
          <Btn className={onOpenCar ? "hidden md:ml-auto md:inline-flex" : "w-full md:ml-auto md:w-auto"} onClick={onClose} data-testid="quick-look-close">
            Close
          </Btn>
          {onOpenCar ? (
            <Btn kind="primary" className="w-full md:w-auto" onClick={onOpenCar} data-testid="quick-look-open-car">
              Open car page
            </Btn>
          ) : null}
        </>
      }
    >
      <VehicleAutoMatchTabs
        record={r}
        onClose={onClose}
        onOpenPlatform={(platformId) => {
          const url = new URL(window.location.href);
          url.searchParams.set("page", "platforms");
          url.searchParams.set("platform", platformId);
          window.history.pushState({ page: "platforms" }, "", `${url.pathname}?${url.searchParams.toString()}`);
          window.dispatchEvent(new PopStateEvent("popstate"));
          onClose();
        }}
        specCards={<VehicleSpecTiles record={r} />}
      />
    </Sheet>
  );
}
