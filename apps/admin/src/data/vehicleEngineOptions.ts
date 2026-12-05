/**
 * Fixed picklists for Super Admin motor vehicle catalog — Engine tab.
 * Wording matches the reference UI (including Hybrid(petrol) spacing).
 *
 * BU-ENG-41: the fuel words are the catalogue's own — the ones `vehicle_catalog_derive_powertrain` reads, so the
 * powertrain column is derived from whatever the owner picks. `Electric` is a battery car; a plug-in hybrid is
 * `Hybrid(petrol)` with the engine type `Plug-in Hybrid`; a fuel-cell car is `Hydrogen` with `Fuel Cell`. The old
 * `Electric Vehicles`, `Plug-in Hybrid(petrol)` and `Fuel Cell (hydrogen)` words were read by nothing and left the
 * car's powertrain empty.
 */

export const VEHICLE_FUEL_TYPE_OPTIONS: readonly string[] = [
  "Petrol",
  "Diesel",
  "LPG",
  "CNG",
  "CNG/LNG",
  "Electric",
  "Hybrid(petrol)",
  "Hybrid(diesel)",
  "Hydrogen",
  "Petrol/Electric",
  "Petrol/E85",
];

export const VEHICLE_TRANSMISSION_OPTIONS: readonly string[] = [
  "Automatic",
  "Manual",
  "SEMI AT",
  "Smoother",
  "Inomat",
  "Duonic",
  "Escot",
  "Proshift",
];

export const VEHICLE_DRIVETRAIN_OPTIONS: readonly string[] = [
  "2WD",
  "4WD",
  "4-2",
  "4-4",
  "6-2",
  "6-4",
  "8-4",
];
