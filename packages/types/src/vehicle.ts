export type VehicleStatus = 'Active' | 'Maintenance' | 'Inactive' | 'Decommissioned';
export type ServiceStatus = 'OK' | 'Due Soon' | 'Overdue';

/**
 * Catalog readiness — orthogonal to operational `VehicleStatus`.
 *
 * - `matched`: linked to a `vehicle_catalog` row; the vehicle is allowed to
 *   transition to Active and accept operational writes (trips, fuel, toll,
 *   maintenance, equipment, driver assignment).
 * - `pending_catalog`: no catalog match yet — a request sits in
 *   `vehicle_catalog_pending_requests` waiting for platform admin approval.
 * - `needs_info`: admin has asked the fleet for more details before approving.
 *
 * Server invariant: when `catalogStatus !== 'matched'`, the vehicle is
 * forced to `status = 'Inactive'` and operational writes are blocked.
 */
export type VehicleCatalogStatus = 'matched' | 'pending_catalog' | 'needs_info';

export type TollProvider = 'JRC' | 'T-Tag' | 'Other';
export type TollTagStatus = 'Active' | 'Inactive' | 'Lost' | 'Damaged' | 'Retired';

export interface TollTag {
  id: string;
  provider: TollProvider;
  tagNumber: string;
  status: TollTagStatus;
  assignedVehicleId?: string;
  assignedVehicleName?: string; // Denormalized for easier display
  dateAdded?: string; // Date added to inventory/fleet
  providerBalance?: number;       // Phase 5: Manually entered balance from provider portal
  providerBalanceDate?: string;   // Phase 5: When the provider balance was last checked
  lowBalanceThreshold?: number;   // Per-tag alert. Falls back to the fleet default, then J$500.
  /** Server sum of the tag ledger. Missing means Unknown — never treat as J$0. */
  lastCalculatedBalance?: number | null;
  lastBalanceSyncedAt?: string;
  /** Fleet default applied when this tag has no override. */
  resolvedLowBalanceThreshold?: number;
  balanceStale?: boolean;
  topupRequestedAt?: string | null;
  retiredAt?: string;
  retiredReason?: string;
  notes?: string;
  updatedAt?: string;
  /** @deprecated Tag view is now tag-only (Option A); tag-vs-cash utilization is no longer computed or shown. Retained for backward compat with stored records. */
  lastUtilizationPercent?: number; // Phase 7: Cached tag utilization % for list-view badges
  assignmentHistory?: Array<{     // Phase 8: Tag assignment audit trail
    vehicleId: string;
    vehicleName: string;
    assignedAt: string;            // ISO date
    unassignedAt?: string;         // ISO date (undefined = currently assigned)
    assignedBy?: string;           // Admin name/ID (future use)
  }>;
  createdAt: string;
}

export interface VehicleDocument {
  id: string;
  name: string;
  type: string;
  status: 'Verified' | 'Pending' | 'Expired' | 'Rejected';
  expiryDate: string;
  uploadDate: string;
  url?: string;
  metadata?: {
    // Valuation / identity
    valuationDate?: string;
    marketValue?: string;
    forcedSaleValue?: string;
    modelYear?: string;
    chassisNumber?: string;
    engineNumber?: string;
    color?: string;
    odometer?: string;
    // Registration
    laNumber?: string;
    plateNumber?: string;
    mvid?: string;
    controlNumber?: string;
    // Fitness certificate
    make?: string;
    model?: string;
    year?: string;
    bodyType?: string;
    ccRating?: string;
    // Insurance / upload form extras
    issueDate?: string;
    idv?: string;
    policyPremium?: string;
    excessDeductible?: string;
    depreciationRate?: string;
    authorizedDrivers?: string;
    limitationsUse?: string;
    policyNumber?: string;
  };
}

export interface Vehicle {
  id: string; // Internal UUID or Plate if used as ID
  licensePlate: string;
  vin: string;
  make: string;
  model: string;
  year: string;
  /** Linked platform motor catalog row (KV); set after admin approval or auto match. */
  vehicle_catalog_id?: string;
  /**
   * Catalog readiness state. Server-managed: set by `POST /vehicles` and the
   * Super Admin approve flows. Defaults to `'pending_catalog'` for any vehicle
   * created without an auto/explicit catalog match.
   */
  catalogStatus?: VehicleCatalogStatus;
  /** Optional hints for resolving catalog when multiple variants share make/model/year */
  vehicle_catalog_trim_hint?: string;
  /** `car` | `motorcycle` — seeded onto pending `proposed_vehicle_class`. */
  vehicle_catalog_class_hint?: string;
  /** Market trim / grade; matches `vehicle_catalog.catalog_trim`. */
  vehicle_catalog_catalog_trim_hint?: string;
  vehicle_catalog_full_model_code_hint?: string;
  vehicle_catalog_emissions_prefix_hint?: string;
  vehicle_catalog_trim_suffix_hint?: string;
  vehicle_catalog_generation_hint?: string;
  vehicle_catalog_chassis_hint?: string;
  vehicle_catalog_drivetrain_hint?: string;
  vehicle_catalog_fuel_type_hint?: string;
  vehicle_catalog_fuel_category_hint?: string;
  vehicle_catalog_fuel_grade_hint?: string;
  vehicle_catalog_transmission_hint?: string;
  /** 1–12; narrows catalog resolution when multiple variants share the same model year */
  vehicle_catalog_production_month_hint?: number;
  /** @deprecated Prefer vehicle_catalog_production_month_hint */
  vehicle_manufacture_month?: number;
  vehicle_catalog_engine_code_hint?: string;
  vehicle_catalog_engine_type_hint?: string;
  color?: string;
  /** @deprecated Old per-vehicle AI image link (expired after a year). Use `picture`. */
  image?: string;
  /** One of the 16 standard colours (audit §3.2), from the fleet row. */
  colorStandard?: string | null;
  /** Shared studio picture status + media URL (audit §3.6). Sent by the vehicle list API. */
  picture?: {
    status: "ready" | "queued" | "generating" | "paused" | "limited" | "failed" | "none" | string;
    url: string | null;
  };

  status: VehicleStatus;
  currentDriverId?: string;
  currentDriverName?: string;

  /**
   * Possession lifecycle (assignment ≠ physical custody).
   * Forced Vehicle Handover proof requires `handed_over`; success sets `in_custody`.
   */
  custodyStatus?: 'none' | 'assigned' | 'handed_over' | 'in_custody';
  handedOverAt?: string;
  handedOverBy?: string;
  custodyConfirmedAt?: string;
  custodyConfirmedBy?: string;

  /**
   * Platforms this vehicle is used on. Empty/missing → treat as rideshare-only (legacy).
   * Dual-tagged vehicles appear on both Fleet Vehicles tabs.
   */
  serviceLines?: Array<'rideshare' | 'rush_delivery' | 'rental'>;

  /** Uber Vehicles API id — set by Settings → Uber Fleet sync. */
  uberVehicleId?: string;
  uberOwnerId?: string;
  uberComplianceStatus?: string;
  uberAssignedDriverIds?: string[];
  uberLastSyncedAt?: string;

  /** Who had this vehicle over time — used to attribute fuel fills on shared cars. */
  driverAssignmentHistory?: Array<{
    driverId: string;
    driverName: string;
    assignedAt: string;
    unassignedAt?: string;
    assignedBy?: string;
  }>;
  
  // Snapshot Metrics (Computed from daily metrics)
  metrics: {
      todayEarnings: number;
      utilizationRate: number; // 0-100
      totalLifetimeEarnings: number;
      odometer: number;
      fuelLevel: number; // 0-100 (Mocked for now)
      healthScore: number; // 0-100
      // Phase 5: Expanded Efficiency Metrics
      onlineHours?: number;
      onTripHours?: number;
      roiScore?: number;
      maintenanceStatus?: string;
  };

  // Maintenance
  serviceStatus: ServiceStatus;
  nextServiceDate?: string;
  nextServiceType?: string; // e.g. "Oil Change"
  daysToService?: number;
  
  // Documents Expiry & Details
  insuranceExpiry?: string;
  
  // Fitness Certificate
  fitnessExpiry?: string;
  fitnessIssueDate?: string;
  bodyType?: string;
  engineNumber?: string;
  ccRating?: string;
  /**
   * Jamaica fitness / permit classification (Expense Hub Fitness rules).
   * Private | Motorcycle | Commercial | PPV | Trailer
   */
  usageCategory?: 'Private' | 'Motorcycle' | 'Commercial' | 'PPV' | 'Trailer';
  /** Jamaica plate class colour: White (private), Green (commercial), Red (PPV). */
  plateClass?: 'White' | 'Green' | 'Red';
  /** True when commercial vehicle is on first registration (brand-new fitness tier). */
  fitnessFirstRegistration?: boolean;
  
  // Registration Certificate
  registrationExpiry?: string;
  registrationIssueDate?: string;
  controlNumber?: string;
  
  // Documents URLs
  fitnessCertificateUrl?: string;
  registrationCertificateUrl?: string;
  
  // Registration Details
  mvid?: string;
  laNumber?: string;
  
  // Toll Configuration
  /** The day it left the fleet, and why: sold, written_off or gave_back. Its records stay. */
  leftFleetOn?: string | null;
  leftFleetWhy?: string | null;
  /** Roam Tracking: GPS tracker ID (IMEI or phone app ID). One per vehicle across all companies. */
  gpsTrackerId?: string | null;
  tollTagId?: string;       // The visible Tag Number (e.g. "212100200451")
  tollTagUuid?: string;     // Link to the TollTag entity ID
  tollTagProvider?: string; // e.g. "JRC", "T-Tag"
  tollBalance?: number;     // Estimated running balance
  /** Super Admin Toll Info class id (class1…class4). */
  tollClassId?: string;
  /** True after backfill default until manager confirms. */
  tollClassNeedsReview?: boolean;

  // Fuel Configuration
  /** @deprecated Prefer Driver.fuelScenarioId — kept for dual-read cutover only. */
  fuelScenarioId?: string;
  fuelSettings?: {
      fuelType: 'Gasoline_87' | 'Gasoline_91' | 'Gasoline_93' | 'Diesel' | 'Electric' | 'Hybrid';
      efficiencyCity: number; // L/100km or MPG
      efficiencyHighway: number; // L/100km or MPG
      tankCapacity: number; // Liters/Gallons
  };

  // Attached Documents
  documents?: VehicleDocument[];

  // Specifications
  specifications?: {
      engineType?: string;
      engineSize?: string;
      transmission?: string;
      driveType?: string;
      kerbWeight?: string;
      aerodynamicAids?: string;
      fuelEconomy?: string; // Storing as string to allow "24.6 km/L" format if user prefers, or mapped to numeric
      tankCapacity?: string; // Display string
      estimatedRangeMin?: number;
      estimatedRangeMax?: number;
      
      // Descriptions (keeping these for display if needed, but the form might just capture values)
      engineDescription?: string;
      transmissionDescription?: string;
      driveTypeDescription?: string;
      weightDescription?: string;
      aeroDescription?: string;
  };
}

export type OdometerSource = 'Service Log' | 'Manual Update' | 'Fuel Log' | 'Trip Import' | 'Baseline';
export type OdometerType = 'Hard' | 'Calculated';

export interface OdometerReading {
  id: string;
  vehicleId: string;
  driverId?: string;
  driverName?: string;
  date: string; // ISO string
  value: number; // The odometer reading in km
  odometer?: number;
  type: OdometerType;
  source: OdometerSource | UnifiedOdometerSource | 'Weekly Check-in' | 'Vehicle Handover' | 'Fuel Receipt';
  notes?: string;
  referenceId?: string; // ID of the service log, document, or trip batch
  imageUrl?: string; // Photo of the odometer
  isVerified: boolean;
  isAnchorPoint?: boolean;
  isManagerVerified?: boolean;
  verifiedBy?: string; // Manager Name
  verifiedAt?: string;
  createdAt: string;
}

export interface MileageReport {
    vehicleId: string;
    periodStart: string;
    periodEnd: string;
    startOdometer: number;
    endOdometer: number;
    totalDistance: number;
    platformDistance: number;      // RideShare km (full: On Trip + Enroute + Open + Unavailable)
    personalDistance: number;      // Legacy: totalDistance - platformDistance (kept for backward compat)
    personalPercentage: number;   // Legacy: kept for backward compat
    anomalyDetected: boolean;
    anomalyReason?: string;
    tripCount: number;
    // 3-way attribution (new fields, all optional for backward compat)
    rideShareDistance?: number;    // Same as platformDistance (explicit name)
    adjustedPersonalDistance?: number;  // From MileageAdjustments with type='Personal'
    companyMiscDistance?: number;  // From MileageAdjustments with type='Company_Misc' or 'Maintenance'
    unaccountedDistance?: number;  // totalDistance - (rideShare + adjustedPersonal + companyMisc)
}

// Phase 1: Unified Restoration Types

export type UnifiedOdometerSource = 'manual' | 'fuel' | 'service' | 'checkin';

export interface UnifiedOdometerEntry extends Omit<OdometerReading, 'source' | 'referenceId'> {
  source: UnifiedOdometerSource;
  referenceId: string; // Required for unified entries to track origin
  metaData?: Record<string, any>;
}

export function isUnifiedOdometerEntry(entry: any): entry is UnifiedOdometerEntry {
  return (
    entry &&
    typeof entry === 'object' &&
    'source' in entry &&
    'value' in entry &&
    'date' in entry &&
    ['manual', 'fuel', 'service', 'checkin'].includes(entry.source)
  );
}