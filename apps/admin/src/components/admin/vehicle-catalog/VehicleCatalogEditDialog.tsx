/**
 * Edit details / Add a car form (Stitch: vehicles desktop 23–27, phone 25–30; theme dominion-aurora).
 * Desktop: a 960 px kit-style dialog with a left rail of sections. Phone: a full-screen sections list, each section
 * its own full-screen page with a sticky Done. Every catalogue field is kept; labels are in plain words and the
 * long explanations live behind (i) tips. Also used by Manuals → "Add a car from a book" (book-fill banner + marks).
 */
import React, { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import type { VehicleCatalogCreatePayload, VehicleCatalogRecord } from "../../../types/vehicleCatalog";
import {
  CATALOG_REFERENCE_MAKES,
  MODELS_BY_MAKE,
  isCatalogReferenceMake,
  type CatalogReferenceMake,
} from "../../../data/vehicleMakesReference";
import { VEHICLE_BODY_TYPE_OPTIONS, VEHICLE_DOOR_COUNT_OPTIONS } from "../../../data/vehicleBodyOptions";
import {
  VEHICLE_DRIVETRAIN_OPTIONS,
  VEHICLE_FUEL_TYPE_OPTIONS,
  VEHICLE_TRANSMISSION_OPTIONS,
} from "../../../data/vehicleEngineOptions";
import { Blob, Btn, FIELD, IconBtn, InfoTip, PIcon, Pill } from "../parts-database/kit/pdbKit";
import { ErrorLine } from "./vehicles-stitch/vehKit";
import { EngineCatalogSelect } from "./EngineCatalogSelect";
import { VehicleModelCombobox } from "./VehicleModelCombobox";
import { BookMark, type BookFieldMark, type BookFillView } from "./BookFieldMark";

/** DB allows 1900–2100; list next model year through 1900, newest first. */
function standardModelYearRange(): number[] {
  const max = Math.min(2100, new Date().getFullYear() + 1);
  const min = 1900;
  const years: number[] = [];
  for (let y = max; y >= min; y--) years.push(y);
  return years;
}

/** Include the current form year if it is valid but missing from the standard list. */
function modelYearsForForm(selectedYearStr: string, standard: number[]): number[] {
  const y = parseInt(selectedYearStr, 10);
  if (!Number.isFinite(y) || y < 1900 || y > 2100) return standard;
  if (standard.includes(y)) return standard;
  return [y, ...standard].sort((a, b) => b - a);
}

type MakeSelection = CatalogReferenceMake | "Other";

const MONTH_OPTIONS = [
  { value: "", label: "—" },
  ...Array.from({ length: 12 }, (_, i) => {
    const n = i + 1;
    return { value: String(n), label: String(n) };
  }),
] as const;

const TRIM_SERIES_DATALIST_ID = "vehicle-catalog-trim-series-suggestions";
/** Common values; free text is allowed for trim grades and other markets. */
const TRIM_SERIES_SUGGESTIONS = ["Pre-Facelift", "Facelift", "Base", "XLE", "G", "Z"] as const;

const IDENTIFICATION_TAB_DESCRIPTION =
  "This group contains the absolute essentials for identifying what the car actually is, which is critical for looking up VINs and sourcing trim-specific interior/exterior parts.";

const IDENTIFICATION_FIELD_HINTS = {
  make: "The manufacturer or brand of the vehicle (e.g., Toyota, Honda).",
  model: "The specific product name under the manufacturer's brand (e.g., Roomy, Fit).",
  fullModelCode:
    "The complete factory string identifying the exact build, including emissions, chassis, and trim (e.g., DBA-M900A-GBME).",
  chassisCode:
    "The factory identifier for the vehicle's frame and engine combination; commonly used as the primary ID for sourcing JDM parts.",
  trim: "The specific equipment level, package, or grade of the vehicle (e.g., Custom G, RS).",
  emissionsPrefix:
    "A 3-character Japanese factory code indicating the vehicle's emission standard and era (e.g., DBA, 6AA).",
  trimSuffix:
    "The 4-to-5 letter factory code that dictates the exact interior features, wiring, and exterior accessories.",
  generation: "The chronological iteration of the vehicle model (e.g., 1st Gen, 3rd Gen).",
  seriesFacelift:
    "Indicates if the vehicle is the original design or a mid-cycle refresh with updated body parts and styling.",
} as const;

const PRODUCTION_LIFECYCLE_TAB_DESCRIPTION =
  "Production start year is required to save. Use these dates to record when this chassis and facelift were manufactured, including mid-year changeovers and models still in production.";

const PRODUCTION_LIFECYCLE_FIELD_HINTS = {
  productionStartYear:
    "The year manufacturing officially began for this specific chassis and facelift.",
  productionEndYear:
    "The year manufacturing ceased. (Often marked as 9999 for vehicles currently in active production).",
  productionStartMonth:
    "The specific month manufacturing began, crucial for identifying mid-year part changeovers.",
  productionEndMonth: "The specific month manufacturing ceased.",
} as const;

const DIMENSIONS_BODY_TAB_DESCRIPTION =
  "Classifies the vehicle's body style and records exterior dimensions in millimeters—used for parts fitment, garage clearance, and loading limits.";

const DIMENSIONS_BODY_FIELD_HINTS = {
  bodyType: "The general structural classification of the vehicle (e.g., Sedan, Hatchback, SUV, Motorcycle).",
  doors: "The total number of doors, including the rear hatch or trunk.",
  lengthMm: "The total bumper-to-bumper length of the vehicle in millimeters.",
  widthMm: "The maximum width of the vehicle in millimeters, excluding side mirrors.",
  heightMm: "The total height of the vehicle from the ground to the highest point of the roof in millimeters.",
  wheelbaseMm:
    "The exact distance between the centers of the front and rear wheels, affecting interior space and handling.",
  groundClearanceMm:
    "The distance between the lowest point of the vehicle's undercarriage and the ground.",
} as const;

const ENGINE_TRANSMISSION_TAB_DESCRIPTION =
  "Factory engine identifiers, displacement, output figures, and how torque is quoted—plus gearbox and driven wheels for maintenance and parts lookup.";

const ENGINE_TRANSMISSION_FIELD_HINTS = {
  engineCode: "The factory designation for the specific engine block (e.g., 1KR-FE, K20C1).",
  engineType:
    "Indicates if the engine has forced induction or special performance characteristics (e.g., Turbo, N/A).",
  engineDisplacementL:
    "The total volume of all engine cylinders rounded to the nearest tenth of a liter (e.g., 1.5L).",
  engineDisplacementCc: "The exact factory cubic capacity of the engine (e.g., 1496 cc).",
  engineConfiguration:
    "The physical layout and number of the engine's cylinders (e.g., Inline-4, V6).",
  horsepower: "The maximum factory-rated metric horsepower output of the engine.",
  torque: "The maximum factory-rated rotational pulling force the engine produces.",
  torqueUnit:
    "The standard unit used for measuring the engine's torque (typically Nm for Newton-meters).",
  transmission:
    "The type of gearbox equipped in the vehicle (e.g., CVT, 5AT, 6MT).",
  drivetrain: "Indicates which wheels receive power from the engine (e.g., 2WD, 4WD, AWD).",
} as const;

const FUEL_SYSTEM_FLUIDS_TAB_DESCRIPTION =
  "Fuel classification, tank size, and routine service fluid volumes—used for compliance, range estimates, and maintenance intervals.";

const FUEL_SYSTEM_FLUIDS_FIELD_HINTS = {
  fuelCategory: "The broad classification of the vehicle's power source (e.g., Gas, Diesel, Hybrid).",
  fuelType:
    "The specific fuel format required, mapped for system filtering (e.g., Petrol, Hybrid(petrol)).",
  fuelGrade:
    "The minimum recommended octane rating or specific grade required at the pump (e.g., 87, 90, ULSD).",
  fuelTankCapacity: "The maximum volume the fuel tank can hold from empty to full.",
  fuelTankUnit: "The unit of measurement for the fuel tank capacity (typically L for Liters).",
  fuelEconomyKmPerL:
    "Combined or rated fuel economy in kilometers per liter (km/L)—from manufacturer figures or your working assumption.",
  estimatedKmPerRefuel:
    "Approximate kilometers from a full tank at that economy (tank capacity × km/L when the tank is in liters).",
  engineOilCapacityL: "The estimated amount of engine oil required for a standard oil and filter change.",
  coolantCapacityL: "The estimated total fluid volume of the engine's cooling system.",
} as const;

const WEIGHTS_PAYLOAD_TAB_DESCRIPTION =
  "Passenger capacity and certified mass ratings—used for compliance, loading, and towing limits.";

const WEIGHTS_PAYLOAD_FIELD_HINTS = {
  seatingCapacity:
    "The maximum legal number of passengers the vehicle is designed to carry with seatbelts.",
  curbWeightKg:
    "The total weight of the vehicle with all standard equipment and full fluids, but without passengers or cargo.",
  grossVehicleWeightKg:
    "The maximum allowable total weight of the fully loaded vehicle, including curb weight, passengers, and payload.",
  maxPayloadKg:
    "The maximum combined weight of passengers and cargo the vehicle is rated to safely carry inside the cabin.",
  maxTowingKg:
    "The maximum braked trailer weight the vehicle is officially rated to tow.",
} as const;

const WHEELS_BRAKES_TAB_DESCRIPTION =
  "OEM wheel and brake specifications for pads, rotors, tires, and fitment—critical for safe replacement parts.";

const WHEELS_BRAKES_FIELD_HINTS = {
  frontBrakeType:
    "The mechanical design of the front braking system (typically Ventilated Disc).",
  rearBrakeType: "The mechanical design of the rear braking system (e.g., Drum, Solid Disc).",
  brakeSizeMm: "The approximate diameter of the brake rotors or drums.",
  tireSize:
    "The factory-standard OEM tire dimensions formatted as Width/Ratio/Rim (e.g., 195/65R15).",
  boltPattern:
    "The number of wheel studs and the diameter of the circle they form, also known as PCD (e.g., 4x100, 5x114.3).",
  wheelOffsetMm:
    "The distance from the hub mounting surface to the centerline of the wheel (e.g., 45, 50).",
  absChannels:
    "ABS layout shown on Fleet Find parts (e.g. 4-wheel Bosch). Shown on the Which side? chassis profile.",
  handbrakeType:
    "Parking brake mechanism shown on Fleet Find parts (e.g. rear drum cable).",
} as const;

const MOTORCYCLE_TAB_DESCRIPTION =
  "Final drive, cooling, starter, and separate front/rear tire sizes distinguish motorcycle variants in the catalog.";

const VEHICLE_CLASS_HINT = "Car or motorbike — controls catalog identity, facets, and which specs apply.";


type FormState = {
  makeSelection: MakeSelection;
  /** Used when makeSelection is Other */
  makeOther: string;
  model: string;
  vehicle_class: "car" | "motorcycle";
  production_start_year: string;
  /** Empty string = ongoing (null in API) */
  production_end_year: string;
  production_start_month: string;
  production_end_month: string;
  trim_series: string;
  generation: string;
  full_model_code: string;
  catalog_trim: string;
  emissions_prefix: string;
  trim_suffix_code: string;
  chassis_code: string;
  engine_code: string;
  engine_type: string;
  body_type: string;
  doors: string;
  length_mm: string;
  width_mm: string;
  height_mm: string;
  wheelbase_mm: string;
  ground_clearance_mm: string;
  engine_displacement_l: string;
  engine_displacement_cc: string;
  engine_configuration: string;
  fuel_category: string;
  fuel_type: string;
  fuel_grade: string;
  transmission: string;
  drivetrain: string;
  horsepower: string;
  torque: string;
  torque_unit: string;
  fuel_tank_capacity: string;
  fuel_tank_unit: string;
  fuel_economy_km_per_l: string;
  estimated_km_per_refuel: string;
  seating_capacity: string;
  curb_weight_kg: string;
  gross_vehicle_weight_kg: string;
  max_payload_kg: string;
  max_towing_kg: string;
  front_brake_type: string;
  rear_brake_type: string;
  brake_size_mm: string;
  tire_size: string;
  bolt_pattern: string;
  abs_channels: string;
  handbrake_type: string;
  wheel_offset_mm: string;
  engine_oil_capacity_l: string;
  coolant_capacity_l: string;
  final_drive: string;
  cooling_type: string;
  starter_type: string;
  seat_height_mm: string;
  front_tire_size: string;
  rear_tire_size: string;
  front_suspension: string;
  rear_suspension: string;
  gear_count: string;
  dry_weight_kg: string;
  wheel_size_front: string;
  wheel_size_rear: string;
};

function resolveMake(form: FormState): string {
  if (form.makeSelection === "Other") return form.makeOther.trim();
  return form.makeSelection;
}

function emptyForm(): FormState {
  const y = String(new Date().getFullYear());
  return {
    makeSelection: "Toyota",
    makeOther: "",
    model: "",
    vehicle_class: "car",
    production_start_year: y,
    production_end_year: "",
    production_start_month: "",
    production_end_month: "",
    trim_series: "",
    generation: "",
    full_model_code: "",
    catalog_trim: "",
    emissions_prefix: "",
    trim_suffix_code: "",
    chassis_code: "",
    engine_code: "",
    engine_type: "",
    body_type: "",
    doors: "",
    length_mm: "",
    width_mm: "",
    height_mm: "",
    wheelbase_mm: "",
    ground_clearance_mm: "",
    engine_displacement_l: "",
    engine_displacement_cc: "",
    engine_configuration: "",
    fuel_category: "",
    fuel_type: "",
    fuel_grade: "",
    transmission: "",
    drivetrain: "",
    horsepower: "",
    torque: "",
    torque_unit: "Nm",
    fuel_tank_capacity: "",
    fuel_tank_unit: "L",
    fuel_economy_km_per_l: "",
    estimated_km_per_refuel: "",
    seating_capacity: "",
    curb_weight_kg: "",
    gross_vehicle_weight_kg: "",
    max_payload_kg: "",
    max_towing_kg: "",
    front_brake_type: "",
    rear_brake_type: "",
    brake_size_mm: "",
    tire_size: "",
    bolt_pattern: "",
    abs_channels: "",
    handbrake_type: "",
    wheel_offset_mm: "",
    engine_oil_capacity_l: "",
    coolant_capacity_l: "",
    final_drive: "",
    cooling_type: "",
    starter_type: "",
    seat_height_mm: "",
    front_tire_size: "",
    rear_tire_size: "",
    front_suspension: "",
    rear_suspension: "",
    gear_count: "",
    dry_weight_kg: "",
    wheel_size_front: "",
    wheel_size_rear: "",
  };
}

function recordToForm(r: VehicleCatalogRecord): FormState {
  const s = (n: number | null | undefined) => (n == null ? "" : String(n));
  const t = (v: string | null | undefined) => v ?? "";
  const ref = isCatalogReferenceMake(r.make) ? r.make : "Other";
  const chassis = t(r.chassis_code);
  return {
    makeSelection: ref,
    makeOther: ref === "Other" ? r.make : "",
    model: r.model,
    vehicle_class: r.vehicle_class === "motorcycle" ? "motorcycle" : "car",
    production_start_year: String(r.production_start_year),
    production_end_year: r.production_end_year == null ? "" : String(r.production_end_year),
    production_start_month: r.production_start_month == null ? "" : String(r.production_start_month),
    production_end_month: r.production_end_month == null ? "" : String(r.production_end_month),
    trim_series: t(r.trim_series),
    generation: t(r.generation),
    full_model_code: t(r.full_model_code),
    catalog_trim: t(r.catalog_trim),
    emissions_prefix: t(r.emissions_prefix),
    trim_suffix_code: t(r.trim_suffix_code),
    chassis_code: chassis,
    engine_code: t(r.engine_code),
    engine_type: t(r.engine_type),
    body_type: t(r.body_type),
    doors: s(r.doors),
    length_mm: s(r.length_mm),
    width_mm: s(r.width_mm),
    height_mm: s(r.height_mm),
    wheelbase_mm: s(r.wheelbase_mm),
    ground_clearance_mm: s(r.ground_clearance_mm),
    engine_displacement_l: s(r.engine_displacement_l),
    engine_displacement_cc: s(r.engine_displacement_cc),
    engine_configuration: t(r.engine_configuration),
    fuel_category: t(r.fuel_category),
    fuel_type: t(r.fuel_type),
    fuel_grade: t(r.fuel_grade),
    transmission: t(r.transmission),
    drivetrain: t(r.drivetrain),
    horsepower: s(r.horsepower),
    torque: s(r.torque),
    torque_unit: t(r.torque_unit) || "Nm",
    fuel_tank_capacity: s(r.fuel_tank_capacity),
    fuel_tank_unit: t(r.fuel_tank_unit) || "L",
    fuel_economy_km_per_l: s(r.fuel_economy_km_per_l),
    estimated_km_per_refuel: s(r.estimated_km_per_refuel),
    seating_capacity: s(r.seating_capacity),
    curb_weight_kg: s(r.curb_weight_kg),
    gross_vehicle_weight_kg: s(r.gross_vehicle_weight_kg),
    max_payload_kg: s(r.max_payload_kg),
    max_towing_kg: s(r.max_towing_kg),
    front_brake_type: t(r.front_brake_type),
    rear_brake_type: t(r.rear_brake_type),
    brake_size_mm: s(r.brake_size_mm),
    tire_size: t(r.tire_size),
    bolt_pattern: t(r.bolt_pattern),
    abs_channels: t(r.abs_channels),
    handbrake_type: t(r.handbrake_type),
    wheel_offset_mm: s(r.wheel_offset_mm),
    engine_oil_capacity_l: s(r.engine_oil_capacity_l),
    coolant_capacity_l: s(r.coolant_capacity_l),
    final_drive: t(r.final_drive),
    cooling_type: t(r.cooling_type),
    starter_type: t(r.starter_type),
    seat_height_mm: s(r.seat_height_mm),
    front_tire_size: t(r.front_tire_size),
    rear_tire_size: t(r.rear_tire_size),
    front_suspension: t(r.front_suspension),
    rear_suspension: t(r.rear_suspension),
    gear_count: s(r.gear_count),
    dry_weight_kg: s(r.dry_weight_kg),
    wheel_size_front: t(r.wheel_size_front),
    wheel_size_rear: t(r.wheel_size_rear),
  };
}

function optInt(s: string): number | null {
  const t = s.trim();
  if (t === "") return null;
  const n = parseInt(t, 10);
  return Number.isFinite(n) ? n : null;
}

function optNum(s: string): number | null {
  const t = s.trim();
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function optMonth(s: string): number | null {
  const t = s.trim();
  if (t === "") return null;
  const n = parseInt(t, 10);
  return Number.isFinite(n) && n >= 1 && n <= 12 ? n : null;
}

/** Provenance the Add vehicle form does not show: the book's own market proof (BU-ENG-20). */
export type CatalogCreateExtras = Partial<
  Pick<VehicleCatalogRecord, "market" | "market_source" | "market_evidence">
>;

function toCreatePayload(form: FormState, extras: CatalogCreateExtras = {}): VehicleCatalogCreatePayload {
  const psRaw = parseInt(form.production_start_year, 10);
  // BU-ENG-41: a book that prints no build start (the Crown FCEV) saves its car without one — the column is nullable
  // and the create route accepts a missing year — never a guessed date. An empty field is null, not NaN.
  const ps = Number.isFinite(psRaw) ? psRaw : null;
  const peStr = form.production_end_year.trim();
  const pe = peStr === "" ? null : parseInt(peStr, 10);
  const make = resolveMake(form);
  const base = {
    make,
    model: form.model.trim(),
    vehicle_class: form.vehicle_class,
    production_start_year: ps,
    production_end_year: pe,
  } as unknown as VehicleCatalogCreatePayload;
  const assign = (k: keyof VehicleCatalogRecord, v: unknown) => {
    if (v !== undefined && v !== null) (base as Record<string, unknown>)[k as string] = v;
  };
  for (const key of ["market", "market_source", "market_evidence"] as const) {
    assign(key, extras[key] != null && String(extras[key]).trim() !== "" ? String(extras[key]).trim() : null);
  }
  assign("trim_series", form.trim_series.trim() || null);
  assign("generation", form.generation.trim() || null);
  assign("full_model_code", form.full_model_code.trim() || null);
  assign("catalog_trim", form.catalog_trim.trim() || null);
  assign("emissions_prefix", form.emissions_prefix.trim() || null);
  assign("trim_suffix_code", form.trim_suffix_code.trim() || null);
  assign("chassis_code", form.chassis_code.trim() || null);
  assign("engine_code", form.engine_code.trim() || null);
  assign("engine_type", form.engine_type.trim() || null);
  assign("production_start_month", optMonth(form.production_start_month));
  assign("production_end_month", pe == null ? null : optMonth(form.production_end_month));
  assign("body_type", form.body_type.trim() || null);
  assign("doors", optInt(form.doors));
  assign("length_mm", optNum(form.length_mm));
  assign("width_mm", optNum(form.width_mm));
  assign("height_mm", optNum(form.height_mm));
  assign("wheelbase_mm", optNum(form.wheelbase_mm));
  assign("ground_clearance_mm", optNum(form.ground_clearance_mm));
  assign("engine_displacement_l", optNum(form.engine_displacement_l));
  assign("engine_displacement_cc", optNum(form.engine_displacement_cc));
  assign("engine_configuration", form.engine_configuration.trim() || null);
  assign("fuel_category", form.fuel_category.trim() || null);
  assign("fuel_type", form.fuel_type.trim() || null);
  assign("fuel_grade", form.fuel_grade.trim() || null);
  assign("transmission", form.transmission.trim() || null);
  assign("drivetrain", form.drivetrain.trim() || null);
  assign("horsepower", optNum(form.horsepower));
  assign("torque", optNum(form.torque));
  assign("torque_unit", form.torque_unit.trim() || null);
  assign("fuel_tank_capacity", optNum(form.fuel_tank_capacity));
  assign("fuel_tank_unit", form.fuel_tank_unit.trim() || null);
  assign("fuel_economy_km_per_l", optNum(form.fuel_economy_km_per_l));
  assign("estimated_km_per_refuel", optNum(form.estimated_km_per_refuel));
  assign("seating_capacity", optInt(form.seating_capacity));
  assign("curb_weight_kg", optNum(form.curb_weight_kg));
  assign("gross_vehicle_weight_kg", optNum(form.gross_vehicle_weight_kg));
  assign("max_payload_kg", optNum(form.max_payload_kg));
  assign("max_towing_kg", optNum(form.max_towing_kg));
  assign("front_brake_type", form.front_brake_type.trim() || null);
  assign("rear_brake_type", form.rear_brake_type.trim() || null);
  assign("brake_size_mm", optNum(form.brake_size_mm));
  assign("tire_size", form.tire_size.trim() || null);
  assign("bolt_pattern", form.bolt_pattern.trim() || null);
  assign("abs_channels", form.abs_channels.trim() || null);
  assign("handbrake_type", form.handbrake_type.trim() || null);
  assign("wheel_offset_mm", optNum(form.wheel_offset_mm));
  assign("engine_oil_capacity_l", optNum(form.engine_oil_capacity_l));
  assign("coolant_capacity_l", form.vehicle_class === "motorcycle" && form.cooling_type.trim().toLowerCase() === "air"
    ? null
    : optNum(form.coolant_capacity_l));
  assign("final_drive", form.final_drive.trim() || null);
  assign("cooling_type", form.cooling_type.trim() || null);
  assign("starter_type", form.starter_type.trim() || null);
  assign("seat_height_mm", optNum(form.seat_height_mm));
  assign("front_tire_size", form.front_tire_size.trim() || null);
  assign("rear_tire_size", form.rear_tire_size.trim() || null);
  assign("front_suspension", form.front_suspension.trim() || null);
  assign("rear_suspension", form.rear_suspension.trim() || null);
  assign("gear_count", optInt(form.gear_count));
  assign("dry_weight_kg", optNum(form.dry_weight_kg));
  assign("wheel_size_front", form.wheel_size_front.trim() || null);
  assign("wheel_size_rear", form.wheel_size_rear.trim() || null);
  return base;
}

function toPatchPayload(form: FormState): Partial<VehicleCatalogRecord> {
  const ps = parseInt(form.production_start_year, 10);
  const peStr = form.production_end_year.trim();
  const pe = peStr === "" ? null : parseInt(peStr, 10);
  const make = resolveMake(form);
  return {
    make,
    model: form.model.trim(),
    vehicle_class: form.vehicle_class,
    production_start_year: Number.isFinite(ps) ? ps : 0,
    production_end_year: pe,
    trim_series: form.trim_series.trim() || null,
    generation: form.generation.trim() || null,
    full_model_code: form.full_model_code.trim() || null,
    catalog_trim: form.catalog_trim.trim() || null,
    emissions_prefix: form.emissions_prefix.trim() || null,
    trim_suffix_code: form.trim_suffix_code.trim() || null,
    chassis_code: form.chassis_code.trim() || null,
    engine_code: form.engine_code.trim() || null,
    engine_type: form.engine_type.trim() || null,
    production_start_month: optMonth(form.production_start_month),
    production_end_month: pe == null ? null : optMonth(form.production_end_month),
    body_type: form.body_type.trim() || null,
    doors: optInt(form.doors),
    length_mm: optNum(form.length_mm),
    width_mm: optNum(form.width_mm),
    height_mm: optNum(form.height_mm),
    wheelbase_mm: optNum(form.wheelbase_mm),
    ground_clearance_mm: optNum(form.ground_clearance_mm),
    engine_displacement_l: optNum(form.engine_displacement_l),
    engine_displacement_cc: optNum(form.engine_displacement_cc),
    engine_configuration: form.engine_configuration.trim() || null,
    fuel_category: form.fuel_category.trim() || null,
    fuel_type: form.fuel_type.trim() || null,
    fuel_grade: form.fuel_grade.trim() || null,
    transmission: form.transmission.trim() || null,
    drivetrain: form.drivetrain.trim() || null,
    horsepower: optNum(form.horsepower),
    torque: optNum(form.torque),
    torque_unit: form.torque_unit.trim() || null,
    fuel_tank_capacity: optNum(form.fuel_tank_capacity),
    fuel_tank_unit: form.fuel_tank_unit.trim() || null,
    fuel_economy_km_per_l: optNum(form.fuel_economy_km_per_l),
    estimated_km_per_refuel: optNum(form.estimated_km_per_refuel),
    seating_capacity: optInt(form.seating_capacity),
    curb_weight_kg: optNum(form.curb_weight_kg),
    gross_vehicle_weight_kg: optNum(form.gross_vehicle_weight_kg),
    max_payload_kg: optNum(form.max_payload_kg),
    max_towing_kg: optNum(form.max_towing_kg),
    front_brake_type: form.front_brake_type.trim() || null,
    rear_brake_type: form.rear_brake_type.trim() || null,
    brake_size_mm: optNum(form.brake_size_mm),
    tire_size: form.tire_size.trim() || null,
    bolt_pattern: form.bolt_pattern.trim() || null,
    abs_channels: form.abs_channels.trim() || null,
    handbrake_type: form.handbrake_type.trim() || null,
    wheel_offset_mm: optNum(form.wheel_offset_mm),
    engine_oil_capacity_l: optNum(form.engine_oil_capacity_l),
    coolant_capacity_l:
      form.vehicle_class === "motorcycle" && form.cooling_type.trim().toLowerCase() === "air"
        ? null
        : optNum(form.coolant_capacity_l),
    final_drive: form.final_drive.trim() || null,
    cooling_type: form.cooling_type.trim() || null,
    starter_type: form.starter_type.trim() || null,
    seat_height_mm: optNum(form.seat_height_mm),
    front_tire_size: form.front_tire_size.trim() || null,
    rear_tire_size: form.rear_tire_size.trim() || null,
    front_suspension: form.front_suspension.trim() || null,
    rear_suspension: form.rear_suspension.trim() || null,
    gear_count: optInt(form.gear_count),
    dry_weight_kg: optNum(form.dry_weight_kg),
    wheel_size_front: form.wheel_size_front.trim() || null,
    wheel_size_rear: form.wheel_size_rear.trim() || null,
  };
}

export type { FormState };
export { emptyForm, recordToForm, toCreatePayload, toPatchPayload, resolveMake, MONTH_OPTIONS };

export type VehicleCatalogEditDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingId: string | null;
  form: FormState;
  setForm: React.Dispatch<React.SetStateAction<FormState>>;
  update: (key: keyof FormState) => (value: string) => void;
  saving: boolean;
  onSave: () => void;
  /** A save failure or a check that stopped the save, shown as a coral line above the buttons. */
  error?: string | null;
  /** Set when the form was opened from a book row: what came from the book, and which fields (BU-ENG-20). */
  bookFill?: BookFillView | null;
  /** Editing a car: the facts its manual gives, by form field. They show their page and can't be typed over. */
  fromManual?: Partial<Record<string, BookFieldMark>>;
  /** A book whose 型式 table prints several variants: the owner picks one; never merged. */
  onChooseBookVariant?: (id: string) => void;
  /** The badge-twin copy is opt-in, off by default. */
  sisterOn?: boolean;
  onSisterChange?: (on: boolean) => void;
};

type SectionId = "car" | "years" | "body" | "engine" | "wheels" | "bike";

const SECTIONS: Array<{ id: SectionId; label: string; icon: string; from: string; to: string; intro: string }> = [
  { id: "car", label: "The car", icon: "directions_car", from: "#6d4aff", to: "#8127cf", intro: IDENTIFICATION_TAB_DESCRIPTION },
  { id: "years", label: "Years", icon: "calendar_month", from: "#6d4aff", to: "#a855f7", intro: PRODUCTION_LIFECYCLE_TAB_DESCRIPTION },
  {
    id: "body",
    label: "Body and size",
    icon: "straighten",
    from: "#f97316",
    to: "#e11d48",
    intro: `${DIMENSIONS_BODY_TAB_DESCRIPTION} ${WEIGHTS_PAYLOAD_TAB_DESCRIPTION}`,
  },
  {
    id: "engine",
    label: "Engine and fuel",
    icon: "bolt",
    from: "#6d4aff",
    to: "#a855f7",
    intro: `${ENGINE_TRANSMISSION_TAB_DESCRIPTION} ${FUEL_SYSTEM_FLUIDS_TAB_DESCRIPTION}`,
  },
  { id: "wheels", label: "Wheels and brakes", icon: "tire_repair", from: "#3b82f6", to: "#8b5cf6", intro: WHEELS_BRAKES_TAB_DESCRIPTION },
  { id: "bike", label: "Motorbike", icon: "two_wheeler", from: "#14b8a6", to: "#6366f1", intro: MOTORCYCLE_TAB_DESCRIPTION },
];

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthShort = (m: string) => {
  const n = parseInt(m, 10);
  return Number.isFinite(n) && n >= 1 && n <= 12 ? MONTH_NAMES[n - 1].slice(0, 3) : "";
};

/** Phone = 767 px and below (the kit's md breakpoint): one tree only, so ids and test ids never repeat. */
function useIsPhone(): boolean {
  const query = "(max-width: 767px)";
  const read = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(query).matches;
  const [phone, setPhone] = useState(read);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const m = window.matchMedia(query);
    const onChange = () => setPhone(m.matches);
    onChange();
    m.addEventListener?.("change", onChange);
    return () => m.removeEventListener?.("change", onChange);
  }, []);
  return phone;
}

const NO_SPIN =
  "[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none";

function joinBits(bits: Array<string | null | undefined | false>): string {
  return bits.map((b) => (b ? String(b).trim() : "")).filter(Boolean).join(" · ");
}

export function VehicleCatalogEditDialog({
  open,
  onOpenChange,
  editingId,
  form,
  setForm,
  update,
  saving,
  onSave,
  error,
  bookFill,
  fromManual = {},
  onChooseBookVariant,
  sisterOn,
  onSisterChange,
}: VehicleCatalogEditDialogProps) {
  const phone = useIsPhone();
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<SectionId>("car");
  const [phoneSection, setPhoneSection] = useState<SectionId | null>(null);
  const [openedWith, setOpenedWith] = useState<string>("");

  const standardModelYears = useMemo(() => standardModelYearRange(), []);
  const startYearDropdownYears = useMemo(
    () => modelYearsForForm(form.production_start_year, standardModelYears),
    [form.production_start_year, standardModelYears],
  );
  const endYearDropdownYears = useMemo(
    () => modelYearsForForm(form.production_end_year, standardModelYears),
    [form.production_end_year, standardModelYears],
  );

  // Each time the form opens: start at the first section and remember the values it opened with ("No changes yet").
  useEffect(() => {
    if (!open) return;
    setOpenedWith(JSON.stringify(form));
    setActive("car");
    setPhoneSection(null);
    panelRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Escape closes (never while saving). Capture phase so a form opened over another overlay closes only itself;
  // a list open inside the form (model picker) handles its own Escape first.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const el = document.activeElement as HTMLElement | null;
      if (el?.closest?.("[data-esc-local]")) return;
      const modals = document.querySelectorAll("[aria-modal=\"true\"]");
      if (modals.length && modals[modals.length - 1] !== panelRef.current) return; // another overlay sits on top
      e.stopPropagation();
      if (!saving) onOpenChange(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, saving, onOpenChange]);

  if (!open) return null;

  const isBike = form.vehicle_class === "motorcycle";
  const sections = SECTIONS.filter((s) => s.id !== "bike" || isBike);
  const shown: SectionId = active === "bike" && !isBike ? "car" : active;
  const make = resolveMake(form);
  const ongoing = form.production_end_year.trim() === "";
  const startNum = parseInt(form.production_start_year, 10);
  const endNum = ongoing ? null : parseInt(form.production_end_year, 10);
  const startError = editingId && !Number.isFinite(startNum) ? "Pick the first year it was built." : null;
  const endError =
    endNum != null && Number.isFinite(endNum) && Number.isFinite(startNum) && endNum < startNum ? `Can't be before ${startNum}.` : null;
  const carName = joinBits([make && form.model.trim() ? `${make} ${form.model.trim()}` : make || form.model.trim()]);
  const years = Number.isFinite(startNum) ? `${startNum}–${ongoing ? "now" : Number.isFinite(endNum ?? NaN) ? endNum : "?"}` : "";
  const subtitle = carName ? [carName, years].filter(Boolean).join(" ") + (form.drivetrain.trim() ? ` · ${form.drivetrain.trim()}` : "") : "";
  const title = editingId ? "Edit details" : "Add a car";
  const primaryLabel = editingId ? "Save changes" : "Create";
  const noChanges = Boolean(editingId) && JSON.stringify(form) === openedWith;
  const close = () => {
    if (!saving) onOpenChange(false);
  };

  const summary = (id: SectionId): string => {
    const f = form;
    switch (id) {
      case "car":
        return joinBits([make, f.model, f.catalog_trim, f.chassis_code]);
      case "years": {
        if (!Number.isFinite(startNum)) return "";
        const from = joinBits([monthShort(f.production_start_month), String(startNum)]).replace(" · ", " ");
        const to = ongoing ? "now" : joinBits([monthShort(f.production_end_month), f.production_end_year]).replace(" · ", " ");
        return `${from} – ${to}`;
      }
      case "body":
        return joinBits([f.body_type, f.doors && `${f.doors} doors`, f.curb_weight_kg && `${f.curb_weight_kg} kg`]);
      case "engine":
        return joinBits([f.engine_code, f.engine_displacement_l && `${f.engine_displacement_l} L`, f.transmission, f.fuel_type || f.fuel_category]);
      case "wheels":
        return joinBits([f.tire_size, [f.front_brake_type, f.rear_brake_type].filter((x) => x.trim()).join(" / ")]);
      case "bike":
        return joinBits([f.final_drive, f.cooling_type, f.gear_count && `${f.gear_count} gears`]);
    }
  };

  const setOngoing = (on: boolean) =>
    setForm((f) => ({
      ...f,
      production_end_year: on ? "" : f.production_end_year || (Number.isFinite(parseInt(f.production_start_year, 10)) ? f.production_start_year : String(new Date().getFullYear())),
      production_end_month: on ? "" : f.production_end_month,
    }));

  const GRID_2 = "grid grid-cols-1 gap-x-6 gap-y-4 md:grid-cols-2";
  const GRID_3 = "grid grid-cols-2 gap-x-4 gap-y-4 md:grid-cols-3 md:gap-x-6";

  const renderSection = (id: SectionId): ReactNode => {
    switch (id) {
      case "car":
        return (
          <div className={GRID_2} data-testid="edit-fields-car">
            <div className="flex flex-col gap-2" role="group" aria-label="Type">
              <FieldHead label="Type" tip={VEHICLE_CLASS_HINT} required mark={bookFill?.marks.vehicle_class} />
              <div className="grid grid-cols-2 gap-3">
                {(["car", "motorcycle"] as const).map((cls) => (
                  <Pill
                    key={cls}
                    on={form.vehicle_class === cls}
                    testId={`edit-type-${cls}`}
                    onClick={() =>
                      setForm((f) => ({
                        ...f,
                        vehicle_class: cls,
                        body_type: cls === "motorcycle" && !f.body_type.trim() ? "Motorcycle" : f.body_type,
                      }))
                    }
                  >
                    <span className="flex w-full items-center justify-center gap-2">
                      <PIcon name={cls === "car" ? "directions_car" : "two_wheeler"} className="text-[18px]" />
                      {cls === "car" ? "Car" : "Motorbike"}
                    </span>
                  </Pill>
                ))}
              </div>
            </div>
            <ChoiceField
              label="Maker"
              tip={IDENTIFICATION_FIELD_HINTS.make}
              required
              mark={bookFill?.marks.makeSelection}
              value={form.makeSelection}
              testId="edit-maker"
              onChange={(v) =>
                setForm((f) => ({
                  ...f,
                  makeSelection: v as MakeSelection,
                  makeOther: v === "Other" ? f.makeOther : "",
                  model: v === f.makeSelection ? f.model : "",
                }))
              }
            >
              {CATALOG_REFERENCE_MAKES.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
              <option value="Other">Another maker</option>
            </ChoiceField>
            {form.makeSelection !== "Other" ? (
              <div className="flex flex-col gap-2">
                <FieldHead
                  label="Model"
                  tip={IDENTIFICATION_FIELD_HINTS.model}
                  required
                  htmlFor="vehicle-catalog-model"
                  mark={bookFill?.marks.model}
                />
                <VehicleModelCombobox
                  id="vehicle-catalog-model"
                  models={MODELS_BY_MAKE[form.makeSelection]}
                  value={form.model}
                  onChange={(v) => setForm((f) => ({ ...f, model: v }))}
                />
              </div>
            ) : (
              <>
                <TextField
                  label="Maker name"
                  required
                  mark={bookFill?.marks.makeOther}
                  value={form.makeOther}
                  onChange={(v) => setForm((f) => ({ ...f, makeOther: v }))}
                  placeholder="e.g. Lexus, BMW"
                  testId="edit-maker-name"
                />
                <TextField
                  label="Model"
                  tip={IDENTIFICATION_FIELD_HINTS.model}
                  required
                  mark={bookFill?.marks.model}
                  value={form.model}
                  onChange={(v) => setForm((f) => ({ ...f, model: v }))}
                  placeholder="Model name"
                  testId="edit-model-name"
                />
              </>
            )}
            <TextField label="Model code" tip={IDENTIFICATION_FIELD_HINTS.fullModelCode} value={form.full_model_code} onChange={update("full_model_code")} placeholder="e.g. DBA-M900A-GBME" mark={bookFill?.marks.full_model_code} />
            <TextField label="Frame code" tip={IDENTIFICATION_FIELD_HINTS.chassisCode} value={form.chassis_code} onChange={update("chassis_code")} placeholder="e.g. M900A" mark={bookFill?.marks.chassis_code} />
            <TextField label="Trim" tip={IDENTIFICATION_FIELD_HINTS.trim} value={form.catalog_trim} onChange={update("catalog_trim")} placeholder="e.g. Custom G" />
            <TextField label="Trim code" tip={IDENTIFICATION_FIELD_HINTS.trimSuffix} value={form.trim_suffix_code} onChange={update("trim_suffix_code")} placeholder="e.g. GBME" />
            <TextField label="Emissions code" tip={IDENTIFICATION_FIELD_HINTS.emissionsPrefix} value={form.emissions_prefix} onChange={update("emissions_prefix")} placeholder="e.g. DBA" />
            <TextField label="Generation" tip={IDENTIFICATION_FIELD_HINTS.generation} value={form.generation} onChange={update("generation")} placeholder="e.g. 1st" mark={bookFill?.marks.generation} />
            <TextField
              label="Update"
              tip={IDENTIFICATION_FIELD_HINTS.seriesFacelift}
              value={form.trim_series}
              onChange={(v) => setForm((f) => ({ ...f, trim_series: v }))}
              placeholder="e.g. Pre-Facelift, Facelift"
              listId={TRIM_SERIES_DATALIST_ID}
              testId="edit-update"
            />
            <datalist id={TRIM_SERIES_DATALIST_ID}>
              {TRIM_SERIES_SUGGESTIONS.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </div>
        );
      case "years":
        return (
          <div className="flex flex-col gap-4" data-testid="edit-fields-years">
            <SubHead>First built</SubHead>
            <div className="grid grid-cols-2 gap-x-4 gap-y-4 md:gap-x-6">
              <ChoiceField
                label="Year"
                tip={PRODUCTION_LIFECYCLE_FIELD_HINTS.productionStartYear}
                required
                mark={bookFill?.marks.production_start_year}
                value={form.production_start_year}
                onChange={(v) => setForm((f) => ({ ...f, production_start_year: v }))}
                error={startError}
                testId="edit-start-year"
              >
                {Number.isFinite(startNum) ? null : <option value="">—</option>}
                {startYearDropdownYears.map((y) => (
                  <option key={y} value={String(y)}>
                    {y}
                  </option>
                ))}
              </ChoiceField>
              <ChoiceField
                label="Month"
                tip={PRODUCTION_LIFECYCLE_FIELD_HINTS.productionStartMonth}
                mark={bookFill?.marks.production_start_month}
                value={form.production_start_month}
                onChange={(v) => setForm((f) => ({ ...f, production_start_month: v }))}
                testId="edit-start-month"
              >
                <option value="">—</option>
                {MONTH_NAMES.map((name, i) => (
                  <option key={name} value={String(i + 1)}>
                    {name}
                  </option>
                ))}
              </ChoiceField>
            </div>
            <SubHead>Last built</SubHead>
            <div className="grid grid-cols-2 gap-x-4 gap-y-4 md:gap-x-6">
              <ChoiceField
                label="Year"
                tip={PRODUCTION_LIFECYCLE_FIELD_HINTS.productionEndYear}
                mark={bookFill?.marks.production_end_year}
                value={form.production_end_year}
                disabled={ongoing}
                onChange={(v) => setForm((f) => ({ ...f, production_end_year: v, production_end_month: v === "" ? "" : f.production_end_month }))}
                error={endError}
                testId="edit-end-year"
              >
                {ongoing ? <option value="">Still being made</option> : null}
                {endYearDropdownYears.map((y) => (
                  <option key={y} value={String(y)}>
                    {y}
                  </option>
                ))}
              </ChoiceField>
              <ChoiceField
                label="Month"
                tip={PRODUCTION_LIFECYCLE_FIELD_HINTS.productionEndMonth}
                mark={bookFill?.marks.production_end_month}
                value={form.production_end_month}
                disabled={ongoing}
                onChange={(v) => setForm((f) => ({ ...f, production_end_month: v }))}
                testId="edit-end-month"
              >
                <option value="">—</option>
                {MONTH_NAMES.map((name, i) => (
                  <option key={name} value={String(i + 1)}>
                    {name}
                  </option>
                ))}
              </ChoiceField>
            </div>
            <SwitchRow label="Still being made" on={ongoing} onChange={setOngoing} testId="edit-still-made" />
          </div>
        );
      case "body":
        return (
          <div className={GRID_3} data-testid="edit-fields-body">
            <EngineCatalogSelect label="Body" hint={DIMENSIONS_BODY_FIELD_HINTS.bodyType} value={form.body_type} onChange={(v) => setForm((f) => ({ ...f, body_type: v }))} options={VEHICLE_BODY_TYPE_OPTIONS} placeholder="Pick a body" />
            <EngineCatalogSelect label="Doors" hint={DIMENSIONS_BODY_FIELD_HINTS.doors} value={form.doors} onChange={(v) => setForm((f) => ({ ...f, doors: v }))} options={VEHICLE_DOOR_COUNT_OPTIONS} placeholder="Pick doors" />
            <TextField label="Seats" tip={WEIGHTS_PAYLOAD_FIELD_HINTS.seatingCapacity} value={form.seating_capacity} onChange={update("seating_capacity")} type="number" />
            <TextField label="Length" tip={DIMENSIONS_BODY_FIELD_HINTS.lengthMm} value={form.length_mm} onChange={update("length_mm")} unit="mm" numeric />
            <TextField label="Width" tip={DIMENSIONS_BODY_FIELD_HINTS.widthMm} value={form.width_mm} onChange={update("width_mm")} unit="mm" numeric />
            <TextField label="Height" tip={DIMENSIONS_BODY_FIELD_HINTS.heightMm} value={form.height_mm} onChange={update("height_mm")} unit="mm" numeric />
            <TextField label="Wheelbase" tip={DIMENSIONS_BODY_FIELD_HINTS.wheelbaseMm} value={form.wheelbase_mm} onChange={update("wheelbase_mm")} unit="mm" numeric />
            <TextField label="Ground clearance" tip={DIMENSIONS_BODY_FIELD_HINTS.groundClearanceMm} value={form.ground_clearance_mm} onChange={update("ground_clearance_mm")} unit="mm" numeric />
            <SubHead>Weights</SubHead>
            <TextField label="Empty weight" tip={WEIGHTS_PAYLOAD_FIELD_HINTS.curbWeightKg} value={form.curb_weight_kg} onChange={update("curb_weight_kg")} unit="kg" numeric />
            <TextField label="Full weight" tip={WEIGHTS_PAYLOAD_FIELD_HINTS.grossVehicleWeightKg} value={form.gross_vehicle_weight_kg} onChange={update("gross_vehicle_weight_kg")} unit="kg" numeric />
            <TextField label="Most it carries" tip={WEIGHTS_PAYLOAD_FIELD_HINTS.maxPayloadKg} value={form.max_payload_kg} onChange={update("max_payload_kg")} unit="kg" numeric />
            <TextField label="Most it tows" tip={WEIGHTS_PAYLOAD_FIELD_HINTS.maxTowingKg} value={form.max_towing_kg} onChange={update("max_towing_kg")} unit="kg" numeric />
          </div>
        );
      case "engine":
        return (
          <div className={GRID_3} data-testid="edit-fields-engine">
            <SubHead>Engine and gearbox</SubHead>
            <TextField label="Engine code" tip={ENGINE_TRANSMISSION_FIELD_HINTS.engineCode} value={form.engine_code} onChange={update("engine_code")} placeholder="e.g. 1KR-FE" mark={bookFill?.marks.engine_code} />
            <TextField label="Engine type" tip={ENGINE_TRANSMISSION_FIELD_HINTS.engineType} value={form.engine_type} onChange={update("engine_type")} placeholder="e.g. N/A, Turbo, Hybrid" />
            <TextField label="Engine size" tip={ENGINE_TRANSMISSION_FIELD_HINTS.engineDisplacementL} value={form.engine_displacement_l} onChange={update("engine_displacement_l")} placeholder="e.g. 1.5" unit="L" numeric mark={bookFill?.marks.engine_displacement_l} />
            <TextField label="Engine size (cc)" tip={ENGINE_TRANSMISSION_FIELD_HINTS.engineDisplacementCc} value={form.engine_displacement_cc} onChange={update("engine_displacement_cc")} placeholder="e.g. 1496" unit="cc" numeric />
            <TextField label="Cylinders" tip={ENGINE_TRANSMISSION_FIELD_HINTS.engineConfiguration} value={form.engine_configuration} onChange={update("engine_configuration")} placeholder="e.g. Inline-4, V6" />
            <TextField label="Power" tip={ENGINE_TRANSMISSION_FIELD_HINTS.horsepower} value={form.horsepower} onChange={update("horsepower")} unit="hp" numeric />
            <TextField label="Torque" tip={ENGINE_TRANSMISSION_FIELD_HINTS.torque} value={form.torque} onChange={update("torque")} unit={form.torque_unit.trim() || undefined} numeric />
            <TextField label="Torque unit" tip={ENGINE_TRANSMISSION_FIELD_HINTS.torqueUnit} value={form.torque_unit} onChange={update("torque_unit")} placeholder="Nm" />
            <EngineCatalogSelect label="Gearbox" hint={ENGINE_TRANSMISSION_FIELD_HINTS.transmission} value={form.transmission} onChange={(v) => setForm((f) => ({ ...f, transmission: v }))} options={VEHICLE_TRANSMISSION_OPTIONS} placeholder="Pick a gearbox" bookMark={bookFill?.marks.transmission} />
            <EngineCatalogSelect label="Drive" hint={ENGINE_TRANSMISSION_FIELD_HINTS.drivetrain} value={form.drivetrain} onChange={(v) => setForm((f) => ({ ...f, drivetrain: v }))} options={VEHICLE_DRIVETRAIN_OPTIONS} placeholder="Pick a drive" bookMark={bookFill?.marks.drivetrain} />
            <SubHead>Fuel and fluids</SubHead>
            <TextField label="Fuel group" tip={FUEL_SYSTEM_FLUIDS_FIELD_HINTS.fuelCategory} value={form.fuel_category} onChange={update("fuel_category")} placeholder="e.g. Gas, Hybrid" mark={bookFill?.marks.fuel_category} />
            <EngineCatalogSelect label="Fuel" hint={FUEL_SYSTEM_FLUIDS_FIELD_HINTS.fuelType} value={form.fuel_type} onChange={(v) => setForm((f) => ({ ...f, fuel_type: v }))} options={VEHICLE_FUEL_TYPE_OPTIONS} placeholder="Pick a fuel" bookMark={bookFill?.marks.fuel_type} />
            <TextField label="Fuel grade" tip={FUEL_SYSTEM_FLUIDS_FIELD_HINTS.fuelGrade} value={form.fuel_grade} onChange={update("fuel_grade")} mark={fromManual.fuel_grade} locked={Boolean(fromManual.fuel_grade)} placeholder="e.g. 87, 90, ULSD" />
            <TextField label="Tank" tip={FUEL_SYSTEM_FLUIDS_FIELD_HINTS.fuelTankCapacity} value={form.fuel_tank_capacity} onChange={update("fuel_tank_capacity")} mark={fromManual.fuel_tank_capacity} locked={Boolean(fromManual.fuel_tank_capacity)} unit={form.fuel_tank_unit.trim() || undefined} numeric />
            <TextField label="Tank unit" tip={FUEL_SYSTEM_FLUIDS_FIELD_HINTS.fuelTankUnit} value={form.fuel_tank_unit} onChange={update("fuel_tank_unit")} placeholder="L" />
            <TextField label="Fuel use" tip={FUEL_SYSTEM_FLUIDS_FIELD_HINTS.fuelEconomyKmPerL} value={form.fuel_economy_km_per_l} onChange={update("fuel_economy_km_per_l")} type="number" unit="km/L" />
            <TextField label="Distance on a full tank" tip={FUEL_SYSTEM_FLUIDS_FIELD_HINTS.estimatedKmPerRefuel} value={form.estimated_km_per_refuel} onChange={update("estimated_km_per_refuel")} type="number" unit="km" />
            <TextField
              label="Engine oil amount"
              tip={`${FUEL_SYSTEM_FLUIDS_FIELD_HINTS.engineOilCapacityL} A note only, not a checked figure.`}
              value={form.engine_oil_capacity_l}
              onChange={update("engine_oil_capacity_l")}
              mark={fromManual.engine_oil_capacity_l}
              locked={Boolean(fromManual.engine_oil_capacity_l)}
              unit="L"
              numeric
            />
            <TextField label="Coolant amount" tip={FUEL_SYSTEM_FLUIDS_FIELD_HINTS.coolantCapacityL} value={form.coolant_capacity_l} onChange={update("coolant_capacity_l")} mark={fromManual.coolant_capacity_l} locked={Boolean(fromManual.coolant_capacity_l)} unit="L" numeric />
          </div>
        );
      case "wheels":
        return (
          <div className={GRID_3} data-testid="edit-fields-wheels">
            <TextField label="Front brakes" tip={WHEELS_BRAKES_FIELD_HINTS.frontBrakeType} value={form.front_brake_type} onChange={update("front_brake_type")} mark={fromManual.front_brake_type} locked={Boolean(fromManual.front_brake_type)} placeholder="e.g. Disc" />
            <TextField label="Rear brakes" tip={WHEELS_BRAKES_FIELD_HINTS.rearBrakeType} value={form.rear_brake_type} onChange={update("rear_brake_type")} mark={fromManual.rear_brake_type} locked={Boolean(fromManual.rear_brake_type)} placeholder="e.g. Drum" />
            <TextField label="Brake size" tip={WHEELS_BRAKES_FIELD_HINTS.brakeSizeMm} value={form.brake_size_mm} onChange={update("brake_size_mm")} unit="mm" numeric />
            <TextField label="Tyre size" tip={WHEELS_BRAKES_FIELD_HINTS.tireSize} value={form.tire_size} onChange={update("tire_size")} mark={fromManual.tire_size} locked={Boolean(fromManual.tire_size)} placeholder="195/65R15" />
            <TextField label="Bolt pattern" tip={WHEELS_BRAKES_FIELD_HINTS.boltPattern} value={form.bolt_pattern} onChange={update("bolt_pattern")} mark={fromManual.bolt_pattern} locked={Boolean(fromManual.bolt_pattern)} placeholder="5x114.3" />
            <TextField label="Wheel offset" tip={WHEELS_BRAKES_FIELD_HINTS.wheelOffsetMm} value={form.wheel_offset_mm} onChange={update("wheel_offset_mm")} placeholder="e.g. 45" unit="mm" numeric />
            <TextField label="ABS" tip={WHEELS_BRAKES_FIELD_HINTS.absChannels} value={form.abs_channels} onChange={update("abs_channels")} placeholder="4-wheel Bosch" />
            <TextField label="Handbrake" tip={WHEELS_BRAKES_FIELD_HINTS.handbrakeType} value={form.handbrake_type} onChange={update("handbrake_type")} placeholder="Rear drum cable" />
          </div>
        );
      case "bike":
        return (
          <div className={GRID_3} data-testid="edit-fields-bike">
            <TextField label="Final drive" tip="Chain, belt, or shaft." value={form.final_drive} onChange={update("final_drive")} />
            <TextField label="Cooling" tip="Air, oil, or liquid. Leave coolant amount empty for air-cooled bikes." value={form.cooling_type} onChange={update("cooling_type")} />
            <TextField label="Starter" tip="Electric, kick, or both." value={form.starter_type} onChange={update("starter_type")} />
            <TextField label="Seat height" tip="Maker's seat height." value={form.seat_height_mm} onChange={update("seat_height_mm")} type="number" unit="mm" />
            <TextField label="Front tyre size" tip="e.g. 2.75-18" value={form.front_tire_size} onChange={update("front_tire_size")} />
            <TextField label="Rear tyre size" tip="e.g. 90/90-18" value={form.rear_tire_size} onChange={update("rear_tire_size")} />
            <TextField label="Front suspension" tip="Fork type / travel." value={form.front_suspension} onChange={update("front_suspension")} />
            <TextField label="Rear suspension" tip="Shock type / travel." value={form.rear_suspension} onChange={update("rear_suspension")} />
            <TextField label="Gears" tip="Number of gearbox ratios." value={form.gear_count} onChange={update("gear_count")} type="number" />
            <TextField label="Dry weight" tip="Dry weight when the empty weight is wet." value={form.dry_weight_kg} onChange={update("dry_weight_kg")} unit="kg" numeric />
            <TextField label="Front wheel size" tip="Front wheel diameter / rim." value={form.wheel_size_front} onChange={update("wheel_size_front")} />
            <TextField label="Rear wheel size" tip="Rear wheel diameter / rim." value={form.wheel_size_rear} onChange={update("wheel_size_rear")} />
          </div>
        );
    }
  };

  const bookBanner = bookFill ? (
    <div className="mb-6 flex flex-col gap-3 rounded-[24px] bg-[var(--pdb-raised)] p-4 md:p-5" data-testid="vehicle-catalog-book-fill">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--pdb-tint)] text-[var(--pdb-accent)]">
          <PIcon name="menu_book" className="text-[20px]" />
        </span>
        <p className="text-[15px] leading-6 text-[var(--pdb-text)]">
          <span className="font-semibold">Filled from “{bookFill.title}”</span>
          {bookFill.pageLabel ? <span className="text-[var(--pdb-muted)]"> · {bookFill.pageLabel}</span> : null}
          <span className="text-[var(--pdb-muted)]"> — check it, change anything, then press Create.</span>
        </p>
      </div>
      {bookFill.marketLabel ? (
        <p className="text-[13px] leading-5 text-[var(--pdb-muted)]">
          {bookFill.marketLabel}
          {bookFill.evidence ? ` · ${bookFill.evidence}` : ""}
        </p>
      ) : null}
      {bookFill.familyLabel ? (
        <p className="text-[13px] leading-5 text-[var(--pdb-muted)]">
          Family: <span className="font-semibold text-[var(--pdb-text)]">{bookFill.familyLabel}</span> — the new car sits beside its badge twin.
        </p>
      ) : null}
      {bookFill.note ? (
        <p className="rounded-[12px] bg-[var(--pdb-warn-bg)] px-3 py-2 text-[13px] leading-5 text-[var(--pdb-warn)]" data-testid="vehicle-catalog-book-note">
          {bookFill.note}
        </p>
      ) : null}
      {bookFill.choices.length ? (
        <div className="flex flex-col gap-2">
          <p className="text-[13px] font-semibold text-[var(--pdb-text)]">
            This book prints more than one variant. Pick the one this car is — they are never merged.
          </p>
          {Array.from(new Set(bookFill.choices.map((choice) => choice.group))).map((group) => (
            <div key={group} className="flex flex-wrap items-center gap-2">
              <span className="text-[12px] font-semibold text-[var(--pdb-muted)]">{group}</span>
              {bookFill.choices
                .filter((choice) => choice.group === group)
                .map((choice) => (
                  <Pill key={choice.id} on={bookFill.chosen.includes(choice.id)} onClick={() => onChooseBookVariant?.(choice.id)}>
                    {choice.label}
                  </Pill>
                ))}
            </div>
          ))}
        </div>
      ) : null}
      {bookFill.sister ? (
        <label className="flex min-h-[48px] cursor-pointer items-start gap-3 rounded-[16px] bg-[var(--pdb-solid)] px-4 py-3">
          <input
            type="checkbox"
            checked={Boolean(sisterOn)}
            onChange={(event) => onSisterChange?.(event.target.checked)}
            className="mt-0.5 h-5 w-5 shrink-0 accent-[#6d4aff]"
            data-testid="vehicle-catalog-book-sister"
          />
          <span className="text-[13px] leading-5 text-[var(--pdb-text)]">
            Copy the {bookFill.sister.count} fields the book doesn't print from <span className="font-semibold">{bookFill.sister.label}</span>. Off by
            default; your edits stay yours.
          </span>
        </label>
      ) : null}
      {bookFill.sister && sisterOn ? (
        <p className="text-[13px] leading-5 text-[var(--pdb-muted)]">
          The fields marked <span className="font-semibold">copied</span> come from {bookFill.sister.label}; change any of them before Create.
        </p>
      ) : null}
    </div>
  ) : null;

  const saveBtn = (wide?: boolean) => (
    <Btn kind="primary" busy={saving} disabled={noChanges} onClick={onSave} className={wide ? "w-full" : ""} data-testid="edit-save">
      {primaryLabel}
    </Btn>
  );
  const errorLine = error ? (
    <div data-testid="edit-error">
      <ErrorLine>{error}</ErrorLine>
    </div>
  ) : null;
  const sectionMeta = (id: SectionId) => SECTIONS.find((s) => s.id === id)!;

  if (phone) {
    const sec = phoneSection && (phoneSection !== "bike" || isBike) ? sectionMeta(phoneSection) : null;
    return (
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="edit-details"
        className="pdb fixed inset-0 z-[70] flex flex-col text-[var(--pdb-text)] outline-none"
        style={{ background: "var(--pdb-hero)" }}
      >
        {sec ? (
          <>
            <div className="flex-1 overflow-y-auto px-4 pb-6 pt-4">
              <div className="flex items-center justify-between gap-2">
                <IconBtn icon="arrow_back" label="Back to sections" onClick={() => setPhoneSection(null)} />
                <div className="flex min-w-0 items-center gap-1">
                  <h2 id={titleId} className="pdb-head truncate text-[20px] font-bold">
                    {sec.label}
                  </h2>
                  <InfoTip text={sec.intro} label={`About ${sec.label}`} />
                </div>
                <IconBtn icon="close" label="Close" onClick={close} disabled={saving} />
              </div>
              <div className="mt-4">{renderSection(sec.id)}</div>
            </div>
            <div className="flex flex-col gap-2 border-t border-[var(--pdb-border)] bg-[var(--pdb-solid)] px-4 pb-[calc(env(safe-area-inset-bottom)+12px)] pt-3">
              <Btn kind="primary" className="w-full" onClick={() => setPhoneSection(null)} data-testid="edit-done">
                Done
              </Btn>
            </div>
          </>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto px-4 pb-6 pt-4">
              <IconBtn icon="close" label="Close" onClick={close} disabled={saving} />
              <h2 id={titleId} className="pdb-head mt-4 text-[32px] font-extrabold leading-tight tracking-tight">
                {title}
              </h2>
              {subtitle.trim() ? <p className="mt-1 text-[15px] text-[var(--pdb-muted)]">{subtitle}</p> : null}
              <div className="mt-6">{bookBanner}</div>
              <div className="flex flex-col gap-3">
                {sections.map((s) => {
                  const line = summary(s.id);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      data-testid={`edit-section-${s.id}`}
                      onClick={() => setPhoneSection(s.id)}
                      className="pdb-glass flex min-h-[72px] w-full items-center gap-4 rounded-[24px] px-4 py-3 text-left"
                    >
                      <Blob from={s.from} to={s.to} icon={s.icon} size={48} />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="pdb-head text-[17px] font-bold">{s.label}</span>
                        <span className="truncate text-[14px] text-[var(--pdb-muted)]">{line || "Nothing yet"}</span>
                      </span>
                      <PIcon name="chevron_right" className="text-[22px] text-[var(--pdb-muted)]" />
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex flex-col gap-2 border-t border-[var(--pdb-border)] bg-[var(--pdb-solid)] px-4 pb-[calc(env(safe-area-inset-bottom)+12px)] pt-3">
              {errorLine}
              {noChanges ? <p className="text-center text-[13px] text-[var(--pdb-muted)]">No changes yet</p> : null}
              {saveBtn(true)}
            </div>
          </>
        )}
      </div>
    );
  }

  const cur = sectionMeta(shown);
  return (
    <div className="pdb fixed inset-0 z-[70] flex items-center justify-center bg-[var(--pdb-overlay)] p-6 backdrop-blur-sm">
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="edit-details"
        className="flex max-h-[92vh] w-full max-w-[960px] flex-col rounded-[32px] bg-[var(--pdb-solid)] text-[var(--pdb-text)] shadow-[0_32px_64px_-16px_rgba(84,39,230,0.35)] outline-none"
      >
        <div className="flex items-start justify-between gap-4 px-8 pt-8">
          <div className="min-w-0">
            <h2 id={titleId} className="pdb-head text-[26px] font-bold leading-8">
              {title}
            </h2>
            {subtitle.trim() ? <p className="mt-1 text-[15px] text-[var(--pdb-muted)]">{subtitle}</p> : null}
          </div>
          <IconBtn icon="close" label="Close" onClick={close} disabled={saving} />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-8 py-6">
          {bookBanner}
          <div className="flex gap-8">
            <nav aria-label="Sections" className="sticky top-0 flex w-[240px] shrink-0 flex-col gap-3 self-start">
              {sections.map((s) => {
                const on = s.id === shown;
                return (
                  <button
                    key={s.id}
                    type="button"
                    aria-current={on ? "true" : undefined}
                    data-testid={`edit-section-${s.id}`}
                    onClick={() => setActive(s.id)}
                    className={`flex min-h-[48px] w-full items-center justify-between gap-2 rounded-[16px] px-5 text-left text-[15px] font-semibold transition ${
                      on
                        ? "bg-gradient-to-r from-[#6d4aff] via-[#5427e6] to-[#8127cf] text-[#ffffff] shadow-[var(--pdb-shadow-raised)]"
                        : "border border-[var(--pdb-border)] bg-[var(--pdb-surface)] text-[var(--pdb-text)] hover:bg-[var(--pdb-raised)]"
                    }`}
                  >
                    {s.label}
                    {on ? <PIcon name="chevron_right" className="text-[20px]" /> : null}
                  </button>
                );
              })}
            </nav>
            <div className="min-w-0 flex-1">
              <div className="mb-2 flex items-center gap-2">
                <h3 className="pdb-head text-[17px] font-bold">{cur.label}</h3>
                <InfoTip text={cur.intro} label={`About ${cur.label}`} />
              </div>
              {renderSection(shown)}
            </div>
          </div>
        </div>
        <div className="flex flex-col gap-3 border-t border-[var(--pdb-border)] px-8 py-5">
          {errorLine}
          <div className="flex items-center justify-end gap-3">
            {noChanges ? <span className="mr-auto text-[13px] text-[var(--pdb-muted)]">No changes yet</span> : null}
            <Btn onClick={close} disabled={saving} data-testid="edit-cancel">
              Cancel
            </Btn>
            {saveBtn()}
          </div>
        </div>
      </div>
    </div>
  );
}

function SubHead({ children }: { children: ReactNode }) {
  return <p className="col-span-full pt-2 text-[14px] font-semibold text-[var(--pdb-muted)]">{children}</p>;
}

function FieldHead({
  label,
  tip,
  required,
  htmlFor,
  mark,
}: {
  label: string;
  tip?: string;
  required?: boolean;
  htmlFor?: string;
  mark?: BookFieldMark | null;
}) {
  return (
    <div className="flex min-h-[44px] flex-wrap items-center gap-2">
      <label htmlFor={htmlFor} className="text-[13px] font-semibold text-[var(--pdb-text)]">
        {label}
        {required ? <span className="text-[var(--pdb-danger)]"> *</span> : null}
      </label>
      {tip ? <InfoTip text={tip} label={`About ${label}`} /> : null}
      <BookMark mark={mark} />
    </div>
  );
}

function TextField({
  label,
  tip,
  value,
  onChange,
  type = "text",
  placeholder,
  mark,
  locked,
  required,
  unit,
  numeric,
  listId,
  testId,
}: {
  label: string;
  tip?: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  placeholder?: string;
  mark?: BookFieldMark | null;
  locked?: boolean;
  required?: boolean;
  /** Unit shown inside the field on the right (mm, kg, L). */
  unit?: string;
  /** Number keyboard on phones; the value stays free text (the payload parses it). */
  numeric?: boolean;
  listId?: string;
  testId?: string;
}) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <FieldHead label={label} tip={tip} required={required} htmlFor={id} mark={mark} />
      <span className="relative block">
        <input
          id={id}
          data-testid={testId}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          type={type}
          readOnly={locked}
          title={locked ? "From the manual. Correct it in Manuals." : undefined}
          inputMode={numeric ? "decimal" : undefined}
          placeholder={placeholder}
          list={listId}
          autoComplete="off"
          className={`${FIELD} ${type === "number" ? NO_SPIN : ""} ${unit ? "pr-16" : ""} ${locked ? "cursor-not-allowed opacity-80" : ""}`}
        />
        {unit ? (
          <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-[13px] font-semibold text-[var(--pdb-muted)]">{unit}</span>
        ) : null}
      </span>
    </div>
  );
}

function ChoiceField({
  label,
  tip,
  value,
  onChange,
  children,
  mark,
  required,
  disabled,
  error,
  testId,
}: {
  label: string;
  tip?: string;
  value: string;
  onChange: (v: string) => void;
  children: ReactNode;
  mark?: BookFieldMark | null;
  required?: boolean;
  disabled?: boolean;
  /** Field-level coral line (e.g. last year before first). */
  error?: string | null;
  testId?: string;
}) {
  const id = useId();
  const errId = `${id}-error`;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <FieldHead label={label} tip={tip} required={required} htmlFor={id} mark={mark} />
      <span className="relative block">
        <select
          id={id}
          data-testid={testId}
          value={value}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errId : undefined}
          onChange={(e) => onChange(e.target.value)}
          className={`${FIELD} cursor-pointer appearance-none pr-12 disabled:cursor-not-allowed ${error ? "border-[var(--pdb-danger)] focus:border-[var(--pdb-danger)]" : ""}`}
        >
          {children}
        </select>
        <PIcon name="expand_more" className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-[20px] text-[var(--pdb-muted)]" />
      </span>
      {error ? (
        <p id={errId} data-testid={testId ? `${testId}-error` : undefined} className="text-[13px] font-semibold text-[var(--pdb-danger)]">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function SwitchRow({ label, on, onChange, testId }: { label: string; on: boolean; onChange: (on: boolean) => void; testId?: string }) {
  return (
    <div className="flex min-h-[56px] items-center justify-between gap-3 rounded-[16px] bg-[var(--pdb-raised)] px-4 py-1">
      <span className="text-[15px] font-semibold text-[var(--pdb-text)]">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        data-testid={testId}
        onClick={() => onChange(!on)}
        className="flex h-12 w-14 shrink-0 items-center justify-center"
      >
        <span className={`relative block h-7 w-12 rounded-full transition ${on ? "bg-[var(--pdb-primary)]" : "bg-[var(--pdb-border)]"}`}>
          <span className={`absolute top-1 block h-5 w-5 rounded-full bg-[#ffffff] shadow transition-all ${on ? "left-6" : "left-1"}`} />
        </span>
      </button>
    </div>
  );
}
