import { sql, sqlFile } from "./placesChecks";

/**
 * Made-up cars for Pending catalog (docs/plans/dominion-pending-catalog.md). TEST COPY only.
 * Each screen size has its own set, so the three can run at the same time. Every id starts with c4a9.
 */
export type Set_ = ReturnType<typeof setFor>;
const NAMES = ["Manual", "Schedule", "Page", "Parts", "Gaps", "Unknown", "Electric", "Nobody", "Halfway"] as const;
export function setFor(project: string) {
  const n = project === "phone" ? 1 : project === "tablet" ? 2 : 3;
  const u = (k: number) => `c4a9000${n}-0000-4000-8000-${String(k).padStart(12, "0")}`;
  const tag = ["", "Zqpa", "Zqta", "Zqda"][n];
  return { n, u, tag, car: (name: (typeof NAMES)[number]) => u(101 + NAMES.indexOf(name)), model: (name: (typeof NAMES)[number]) => `${tag} ${name}`, like: `c4a9000${n}%` };
}
const kindOf = (code: string) => `(select id from public.maintenance_service_categories where op_code = '${code}' order by id limit 1)`;
export const gapsOf = (car: string) => sql(`select coalesce(string_agg(what, ' ' order by what), '') from public.car_job_gap where vehicle_catalog_id = '${car}'`);
export const jobOf = (car: string) => JSON.parse(sql(`select public.car_job('${car}')`));
export const partOf = (car: string, code: string) => (jobOf(car).parts as Array<{ code: string; state: string }>).find((p) => p.code === code)?.state;

export function clearCars(s: Set_) {
  const mine = (column: string) => `${column}::text like '${s.like}'`;
  sqlFile(`
    delete from fleet.vehicles where id like '${s.tag.toLowerCase()}-%';
    delete from public.maintenance_task_templates where ${mine("manual_id")} or ${mine("vehicle_catalog_id")} or ${mine("platform_id")};
    delete from public.maintenance_manual_spec_row where ${mine("manual_id")};
    delete from public.maintenance_manual where ${mine("id")} or ${mine("platform_id")};
    delete from public.catalog_research_job where ${mine("vehicle_catalog_id")};
    delete from public.part_listing where ${mine("vehicle_catalog_id")};
    delete from public.part_master where ${mine("id")};
    delete from public.part_interchange_group where ${mine("id")};
    delete from public.catalog_spec_value where ${mine("vehicle_catalog_id")};
    delete from public.catalog_component_applicability where ${mine("vehicle_catalog_id")} or ${mine("platform_id")};
    delete from public.car_catalogue_section where ${mine("vehicle_catalog_id")};
    delete from public.car_catalogue_page where ${mine("vehicle_catalog_id")};
    delete from public.catalogue_section where ${mine("id")};
    delete from public.vehicle_catalog where ${mine("id")};
    delete from public.vehicle_platform where ${mine("id")};`);
}

export function seedCars(s: Set_) {
  clearCars(s);
  const { u, car, model } = s;
  const cars: Array<[(typeof NAMES)[number], string | null, string | null]> = [["Manual", "ice", "petrol"], ["Schedule", "ice", "petrol"], ["Page", "hev", "petrol"], ["Parts", "ice", "petrol"], ["Gaps", "ice", "petrol"], ["Unknown", null, null], ["Electric", "bev", "electric"], ["Nobody", "ice", "petrol"], ["Halfway", "ice", "petrol"]];
  let b = 0;
  const books: string[] = [], rules: string[] = [];
  const book = (name: (typeof NAMES)[number], type: string, from = [2016, 11], to = [2020, 8], status = "checked") => {
    const id = u(300 + ++b), i = NAMES.indexOf(name);
    books.push(`('${id}','${u(201 + i)}','JP','${model(name)} ${type === "schedule" ? "service schedule" : "owner''s manual"}','cj/${s.n}/${b}','${(s.n * 1000 + b).toString(16).padStart(64, "0")}',10,1,10,array[1,2,3,4,5,6,7,8,9,10],'${status}','${type}','Toyota','${model(name)}',array['${model(name)}'],${from[0]},${from[1]},${to[0]},${to[1]})`);
    if (type === "schedule") for (const code of ["ENG-OIL", "FILT-AIR"]) rules.push(`('Change ${code} ${s.n}-${b}','platform','${u(201 + i)}',${kindOf(code)},'${id}',1,'https://example.com/b','maker_manual',10000,'active','confirmed')`);
    return id;
  };
  book("Schedule", "owners_manual");
  for (const name of ["Page", "Parts"] as const) { book(name, "owners_manual"); book(name, "schedule"); }
  book("Halfway", "owners_manual", [2016, 11], [2017, 12]);
  const part = (i: number, code: string, number: string, trust: string) => ({ group: `('${u(400 + i)}','CJ${s.n}-${i}','body')`, master: `('${u(500 + i)}',(select id from public.part_category order by id limit 1),'${model("Parts")} ${code}','${number}','Toyota','oem','${u(400 + i)}',${kindOf(code)},'${trust === "confirmed" ? "confirmed" : "pending"}','https://example.com/p')`, listing: `('${u(400 + i)}','${car("Parts")}','https://example.com/l','${trust}')` });
  const parts = [part(1, "FILT-OF", `90915-ZQ${s.n}01`, "confirmed"), part(2, "FILT-AIR", `17801-ZQ${s.n}02`, "confirmed"), part(3, "BRK-PADS", `04465-ZQ${s.n}03`, "needs_checking")];
  sqlFile(`
    insert into public.vehicle_platform (id, code, label) values ${NAMES.map((name, i) => `('${u(201 + i)}','${s.tag}-${i}','${model(name)}')`).join(",")};
    insert into public.vehicle_catalog (id, make, model, chassis_code, engine_code, engine_displacement_cc, production_start_year, production_start_month, production_end_year, production_end_month, platform_id, powertrain, fuel, market, vehicle_class, powertrain_status, source)
    values ${cars.map(([name, p, f], i) => `('${car(name)}','Toyota','${model(name)}','ZQ${s.n}0${i}A','1KR-FE',996,2016,11,2020,8,'${u(201 + i)}',${p ? `'${p}'` : "null"},${f ? `'${f}'` : "null"},'JP','car','${p ? "confirmed" : "needs_check"}','csv_import')`).join(",")};
    insert into fleet.vehicles (id, legacy_kv_id, organization_id, vehicle_catalog_id, status, created_at)
    select '${s.tag.toLowerCase()}-' || v.k, '${s.tag.toLowerCase()}-' || v.k, 'zq-company', v.c, 'Active', now() - interval '900 days' + interval '1 day' * v.k
    from (values ${NAMES.filter((n) => n !== "Nobody").map((name, i) => `(${i + 1},'${car(name)}')`).join(",")}) v(k, c);
    insert into public.maintenance_manual (id, platform_id, market, title, file_key, file_sha256, page_count, page_from, page_to, pages, status, doc_type, make, model, models, year_from, month_from, year_to, month_to) values ${books.join(",")};
    insert into public.maintenance_task_templates (task_name, template_scope, platform_id, component_id, manual_id, evidence_page, evidence_url, source_type, interval_km, status, confidence) values ${rules.join(",")};
    insert into public.car_catalogue_page (id, vehicle_catalog_id, site, grade, source_url, fingerprint, exact_frame, uploaded_by) values ('${u(601)}','${car("Parts")}','amayama.com','ZQ-A','https://www.amayama.com/en/genuine-catalogs/zq','cj${s.n}',true,(select id from auth.users order by id limit 1));
    insert into public.catalogue_section (id, maker_norm, number, name, name_key, chapter) values ('${u(611)}','zq${s.n}','8401','Wiper blade','wiper blade ${s.n}','body'),('${u(612)}','zq${s.n}','1603','Thermostat and water outlet','thermostat ${s.n}','engine');
    insert into public.car_catalogue_section (page_id, section_id, vehicle_catalog_id, source_url, sort_order) values ('${u(601)}','${u(611)}','${car("Parts")}','https://www.amayama.com/en/genuine-catalogs/zq/wiper',1),('${u(601)}','${u(612)}','${car("Parts")}',null,2);
    insert into public.part_interchange_group (id, code, fit_scope) values ${parts.map((p) => p.group).join(",")};
    insert into public.part_master (id, category_id, name, oem_part_number, manufacturer, part_kind, interchange_group_id, maintenance_component_id, catalog_decision, evidence_url) values ${parts.map((p) => p.master).join(",")};
    insert into public.part_listing (interchange_group_id, vehicle_catalog_id, evidence_url, trust) values ${parts.map((p) => p.listing).join(",")};
    insert into public.catalog_spec_value (spec_key, scope, vehicle_catalog_id, value, trust, evidence_url) values ('engine_oil_grade','variant','${car("Parts")}','0W-20','confirmed','https://example.com/s'),('engine_oil_capacity_with_filter_l','variant','${car("Parts")}','3.1','confirmed','https://example.com/s');
    select public.close_car_job_gap('${car("Gaps")}', w, null) from unnest(array['manual','schedule','main_page','ENG-OIL','FILT-OF','FILT-AIR','HVAC-CABIN','ENG-SPARK','BELT-SERP','ENG-THERM','BRK-PADS','BRK-ROTOR','SUS-SHOCK','LGT-WIPER']) w;`);
}
/** A question about one of the car's parts, or about a car nobody has. */
export const ask = (s: Set_, name: (typeof NAMES)[number], code: string) => sql(`insert into public.catalog_research_job (job_type, group_key, vehicle_catalog_id, maintenance_component_id, state, origin) values ('part','cj${s.n}:${code}','${s.car(name)}',${kindOf(code)},'needs_review','owner_fill') returning id`).split("\n")[0];
