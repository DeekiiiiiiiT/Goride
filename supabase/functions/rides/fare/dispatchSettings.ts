/**
 * Global dispatch settings (singleton row) with in-memory cache.
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import type { RidesAdminTables } from "../../_shared/ridesAdminDb.ts";

export type BodyTypeTierMode = "expand" | "strict";

export type DispatchSettings = {
  max_match_waves: number;
  wave_radius_km: number[];
  max_offers_per_wave: number;
  default_driver_offer_timeout_seconds: number;
  driver_location_max_age_minutes: number;
  quote_driver_radius_km: number;
  body_type_filtering_enabled: boolean;
  body_type_tier_mode: BodyTypeTierMode;
  require_body_type_for_offers: boolean;
  independent_only_matching: boolean;
  trip_location_interval_seconds: number;
  pickup_geofence_radius_m: number;
  dropoff_geofence_radius_m: number;
  arrival_dwell_seconds: number;
  max_speed_mps_for_arrival: number;
  auto_en_route_on_accept: boolean;
  auto_arrive_enabled: boolean;
  auto_complete_suggest_enabled: boolean;
  no_show_cancel_minutes: number;
  gps_max_accuracy_m_for_arrival: number;
  no_show_auto_cancel_enabled: boolean;
  max_matching_duration_minutes: number;
  wait_time_grace_minutes: number;
  wait_time_rate_per_min_minor: number;
  wait_time_charge_enabled: boolean;
  wait_time_max_minutes: number;
  pin_verification_enabled: boolean;
  pin_verification_required_for_start: boolean;
  toll_detection_enabled: boolean;
  toll_geofence_radius_m: number;
  /** Min ms between charging the same plaza again on one trip. */
  toll_round_trip_cooldown_ms: number;
  /** When true, also detect tolls crossed while en route to pickup (deadhead). */
  toll_detect_enroute: boolean;
  /** When true, quote API estimates tolls from route polyline vs toll plaza DB. */
  route_toll_estimation_enabled: boolean;
  /** Layer C: Roam take-rate in basis points (0 = 0%). Tips excluded. */
  roam_platform_fee_bps: number;
  updated_at?: string;
  updated_by?: string | null;
};

export const DEFAULT_DISPATCH_SETTINGS: DispatchSettings = {
  max_match_waves: 3,
  wave_radius_km: [5, 15, 35],
  max_offers_per_wave: 8,
  default_driver_offer_timeout_seconds: 15,
  driver_location_max_age_minutes: 10,
  quote_driver_radius_km: 15,
  body_type_filtering_enabled: true,
  body_type_tier_mode: "expand",
  require_body_type_for_offers: true,
  independent_only_matching: true,
  trip_location_interval_seconds: 4,
  pickup_geofence_radius_m: 80,
  dropoff_geofence_radius_m: 100,
  arrival_dwell_seconds: 15,
  max_speed_mps_for_arrival: 4,
  auto_en_route_on_accept: true,
  auto_arrive_enabled: true,
  auto_complete_suggest_enabled: true,
  no_show_cancel_minutes: 5,
  gps_max_accuracy_m_for_arrival: 50,
  no_show_auto_cancel_enabled: false,
  max_matching_duration_minutes: 15,
  wait_time_grace_minutes: 2,
  wait_time_rate_per_min_minor: 50,
  wait_time_charge_enabled: false,
  wait_time_max_minutes: 15,
  pin_verification_enabled: false,
  pin_verification_required_for_start: false,
  toll_detection_enabled: false,
  toll_geofence_radius_m: 100,
  toll_round_trip_cooldown_ms: 300_000,
  toll_detect_enroute: false,
  route_toll_estimation_enabled: false,
  roam_platform_fee_bps: 0,
};

const CACHE_TTL_MS = 30_000;
let cached: { settings: DispatchSettings; at: number } | null = null;

export function invalidateDispatchSettingsCache(): void {
  cached = null;
}

function parseNumericArray(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [...DEFAULT_DISPATCH_SETTINGS.wave_radius_km];
  const nums = raw.map((v) => Number(v)).filter((n) => Number.isFinite(n) && n > 0);
  return nums.length ? nums : [...DEFAULT_DISPATCH_SETTINGS.wave_radius_km];
}

function normalizeRadii(radii: number[], maxWaves: number): number[] {
  if (!radii.length) return [...DEFAULT_DISPATCH_SETTINGS.wave_radius_km];
  const out = radii.slice(0, Math.max(maxWaves, radii.length));
  while (out.length < maxWaves) {
    out.push(out[out.length - 1] ?? radii[radii.length - 1] ?? 35);
  }
  return out.slice(0, maxWaves);
}

export function rowToDispatchSettings(row: Record<string, unknown>): DispatchSettings {
  const maxWaves = Math.min(
    5,
    Math.max(1, Number(row.max_match_waves ?? DEFAULT_DISPATCH_SETTINGS.max_match_waves)),
  );
  const rawRadii = parseNumericArray(row.wave_radius_km);
  const tierMode = row.body_type_tier_mode === "strict" ? "strict" : "expand";

  return {
    max_match_waves: maxWaves,
    wave_radius_km: normalizeRadii(rawRadii, maxWaves),
    max_offers_per_wave: Math.min(
      20,
      Math.max(1, Number(row.max_offers_per_wave ?? DEFAULT_DISPATCH_SETTINGS.max_offers_per_wave)),
    ),
    default_driver_offer_timeout_seconds: Math.min(
      120,
      Math.max(
        5,
        Number(
          row.default_driver_offer_timeout_seconds ??
            DEFAULT_DISPATCH_SETTINGS.default_driver_offer_timeout_seconds,
        ),
      ),
    ),
    driver_location_max_age_minutes: Math.min(
      30,
      Math.max(
        1,
        Number(
          row.driver_location_max_age_minutes ??
            DEFAULT_DISPATCH_SETTINGS.driver_location_max_age_minutes,
        ),
      ),
    ),
    quote_driver_radius_km: Math.min(
      50,
      Math.max(
        1,
        Number(row.quote_driver_radius_km ?? DEFAULT_DISPATCH_SETTINGS.quote_driver_radius_km),
      ),
    ),
    body_type_filtering_enabled: row.body_type_filtering_enabled !== false,
    body_type_tier_mode: tierMode,
    require_body_type_for_offers: row.require_body_type_for_offers !== false,
    independent_only_matching: row.independent_only_matching !== false,
    trip_location_interval_seconds: Math.min(
      30,
      Math.max(2, Number(row.trip_location_interval_seconds ?? DEFAULT_DISPATCH_SETTINGS.trip_location_interval_seconds)),
    ),
    pickup_geofence_radius_m: Math.min(
      500,
      Math.max(20, Number(row.pickup_geofence_radius_m ?? DEFAULT_DISPATCH_SETTINGS.pickup_geofence_radius_m)),
    ),
    dropoff_geofence_radius_m: Math.min(
      500,
      Math.max(20, Number(row.dropoff_geofence_radius_m ?? DEFAULT_DISPATCH_SETTINGS.dropoff_geofence_radius_m)),
    ),
    arrival_dwell_seconds: Math.min(
      120,
      Math.max(0, Number(row.arrival_dwell_seconds ?? DEFAULT_DISPATCH_SETTINGS.arrival_dwell_seconds)),
    ),
    max_speed_mps_for_arrival: Math.min(
      20,
      Math.max(0, Number(row.max_speed_mps_for_arrival ?? DEFAULT_DISPATCH_SETTINGS.max_speed_mps_for_arrival)),
    ),
    auto_en_route_on_accept: row.auto_en_route_on_accept !== false,
    auto_arrive_enabled: row.auto_arrive_enabled !== false,
    auto_complete_suggest_enabled: row.auto_complete_suggest_enabled !== false,
    no_show_cancel_minutes: Math.min(
      60,
      Math.max(0, Number(row.no_show_cancel_minutes ?? DEFAULT_DISPATCH_SETTINGS.no_show_cancel_minutes)),
    ),
    gps_max_accuracy_m_for_arrival: Math.min(
      200,
      Math.max(10, Number(row.gps_max_accuracy_m_for_arrival ?? DEFAULT_DISPATCH_SETTINGS.gps_max_accuracy_m_for_arrival)),
    ),
    no_show_auto_cancel_enabled: row.no_show_auto_cancel_enabled === true,
    max_matching_duration_minutes: Math.min(
      120,
      Math.max(
        2,
        Number(
          row.max_matching_duration_minutes ??
            DEFAULT_DISPATCH_SETTINGS.max_matching_duration_minutes,
        ),
      ),
    ),
    wait_time_grace_minutes: Math.min(
      10,
      Math.max(
        0,
        Number(row.wait_time_grace_minutes ?? DEFAULT_DISPATCH_SETTINGS.wait_time_grace_minutes),
      ),
    ),
    wait_time_rate_per_min_minor: Math.max(
      0,
      Number(row.wait_time_rate_per_min_minor ?? DEFAULT_DISPATCH_SETTINGS.wait_time_rate_per_min_minor),
    ),
    wait_time_charge_enabled: row.wait_time_charge_enabled === true,
    wait_time_max_minutes: Math.min(
      60,
      Math.max(
        1,
        Number(row.wait_time_max_minutes ?? DEFAULT_DISPATCH_SETTINGS.wait_time_max_minutes),
      ),
    ),
    pin_verification_enabled: row.pin_verification_enabled === true,
    pin_verification_required_for_start: row.pin_verification_required_for_start === true,
    toll_detection_enabled: row.toll_detection_enabled === true,
    toll_geofence_radius_m: Math.min(
      500,
      Math.max(
        50,
        Number(row.toll_geofence_radius_m ?? DEFAULT_DISPATCH_SETTINGS.toll_geofence_radius_m),
      ),
    ),
    toll_round_trip_cooldown_ms: Math.min(
      3_600_000,
      Math.max(
        0,
        Number(
          row.toll_round_trip_cooldown_ms ??
            DEFAULT_DISPATCH_SETTINGS.toll_round_trip_cooldown_ms,
        ),
      ),
    ),
    toll_detect_enroute: row.toll_detect_enroute === true,
    route_toll_estimation_enabled: row.route_toll_estimation_enabled === true,
    roam_platform_fee_bps: Math.max(
      0,
      Math.floor(
        Number(row.roam_platform_fee_bps ?? DEFAULT_DISPATCH_SETTINGS.roam_platform_fee_bps) || 0,
      ),
    ),
    updated_at: typeof row.updated_at === "string" ? row.updated_at : undefined,
    updated_by: typeof row.updated_by === "string" ? row.updated_by : null,
  };
}

export function dispatchSettingsDto(settings: DispatchSettings) {
  return { ...settings };
}

export function getWaveRadiusKm(settings: DispatchSettings, wave: number): number {
  const idx = Math.min(Math.max(wave, 1) - 1, settings.wave_radius_km.length - 1);
  return settings.wave_radius_km[idx] ?? settings.wave_radius_km[settings.wave_radius_km.length - 1];
}

export function driverLocationMaxAgeMs(settings: DispatchSettings): number {
  return settings.driver_location_max_age_minutes * 60 * 1000;
}

export async function loadDispatchSettings(
  db: SupabaseClient,
  tables: Pick<RidesAdminTables, "dispatch_settings">,
): Promise<DispatchSettings> {
  const now = Date.now();
  if (cached && now - cached.at < CACHE_TTL_MS) return cached.settings;

  const { data, error } = await db
    .from(tables.dispatch_settings)
    .select("*")
    .eq("id", 1)
    .maybeSingle();

  if (error || !data) {
    console.error("dispatch_settings_load_failed, using the built-in settings:", error?.message ?? "no row");
    cached = { settings: { ...DEFAULT_DISPATCH_SETTINGS }, at: now };
    return cached.settings;
  }

  const settings = rowToDispatchSettings(data as Record<string, unknown>);
  cached = { settings, at: now };
  return settings;
}
