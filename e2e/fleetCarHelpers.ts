import { lit, sql } from "./partnersCheckHelpers";

/** Made-up Fleet cars for the "car Roam doesn't have" checks, on the TEST COPY only. Each run has its own model name, and takes its own away after. */
export const letters = () => Array.from({ length: 5 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join("");
export const testOrg = () => sql(`select organization_id from fleet.vehicles where id = 'tc_car_09'`);
/** A car in the test fleet that isn't matched. With a request to Roam, unless `sent` is false. */
export function fleetCar(plate: string, model: string, o: { year?: number | null; trim?: string; facts?: Record<string, unknown>; sent?: boolean } = {}): string {
  const org = testOrg(), year = o.year === undefined ? 2020 : o.year;
  sql(`insert into fleet.vehicles (id, organization_id, license_plate, legacy_kv_id, year, make, model, status, color, color_standard, custody_status, service_lines, payload_json)
    values (${lit(plate)}, ${lit(org)}, ${lit(plate)}, ${lit(`vehicle:${plate}`)}, ${year ?? "null"}, 'TOYOTA', ${lit(model)}, 'Inactive', 'White', 'white', 'none', array['rideshare'],
      ${lit(JSON.stringify({ id: plate, organizationId: org, licensePlate: plate, make: "TOYOTA", model, year: String(year ?? ""), status: "Inactive", color: "White", vin: "ZQ900A-0612345", ccRating: "996", catalogStatus: "pending_catalog", serviceLines: ["rideshare"] }))}::jsonb)`);
  if (o.sent === false) return "";
  return sql(`with q as (insert into public.vehicle_catalog_pending_requests (organization_id, fleet_vehicle_id, proposed_make, proposed_model, proposed_year, proposed_trim_series, status, source, proposed_vehicle_class, proposed_facts)
    values (${lit(org)}, ${lit(plate)}, 'TOYOTA', ${lit(model)}, ${year ?? "null"}, ${o.trim ? lit(o.trim) : "null"}, 'pending', 'manual', 'car', ${lit(JSON.stringify(o.facts ?? { frame: "ZQ900A", cc: 996 }))}::jsonb) returning id) select id from q`).split("\n")[0];
}
export const jobOf = (request: string) => sql(`select id from public.catalog_research_job where pending_request_id = ${lit(request)}`);
/** "matched Toyota Zq G" or "pending_catalog": what the fleet's own car says now. */
export const carNow = (plate: string) => sql(`select concat_ws(' ', v.payload_json ->> 'catalogStatus', c.make, coalesce(c.catalog_trim, c.trim_series), v.status) from fleet.vehicles v left join public.vehicle_catalog c on c.id::text = v.payload_json ->> 'vehicle_catalog_id' where v.id = ${lit(plate)}`);
export const requestsOf = (plate: string) => sql(`select string_agg(status, ',' order by created_at) from public.vehicle_catalog_pending_requests where fleet_vehicle_id = ${lit(plate)}`);
export function clear(model: string) {
  sql(`delete from public.vehicle_catalog_pending_requests where upper(proposed_model) = upper(${lit(model)}); delete from fleet.vehicles where upper(model) = upper(${lit(model)});
    delete from public.catalog_research_job where origin = 'fleet' and upper(group_key) like upper(${lit(`vehicle:toyota:${model}:%`)}); delete from public.vehicle_catalog where upper(model) = upper(${lit(model)});`);
}
