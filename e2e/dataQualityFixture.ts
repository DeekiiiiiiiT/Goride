import { sql, sqlFile } from "./placesChecks";

/** Made-up cars and parts for the Data quality checks. TEST COPY only. Every id starts with da7a00. */
const uid = (kind: number, n: number) => `da7a00${String(kind).padStart(2, "0")}-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const TAG = "Zq";
const CARS: Array<[make: string, model: string, code: string, from: number, to: number | null]> = [
  ["Suzuki", "Zq Swift", "ZC72S", 2010, 2017], ["Suzuki", "Zq Swift", "ZC83S", 2017, null], ["Mazda", "Zq Demio", "DE3FS", 2007, 2014],
  ["Daihatsu", "Zq Sirion", "M301RS", 2005, 2015], ["Daihatsu", "Zq Materia", "M400S", 2006, 2016], ["Toyota", "Zq Roomy", "M900A", 2016, null], ["Toyota", "Zq Tank", "M900A", 2016, 2020],
  ...["Nissan", "Honda", "Hyundai", "Mitsubishi", "Kia", "Peugeot", "Subaru", "Isuzu", "Mercedes-Benz"].map((make, i): [string, string, string, number, number | null] => [make, `Zq Model ${i}`, `ZQ${i}`, 1999 + i, i % 2 ? null : 2012 + i]),
];
export const CAR = CARS.map((_, i) => uid(1, i + 1));
export const TWINS = { differ: [uid(2, 1), uid(2, 2)], same: [uid(2, 3), uid(2, 4)] };
export const PART = { together: uid(3, 1), mixed: uid(3, 2), site: uid(3, 3) };
export const GONE = [uid(4, 1), uid(4, 2), uid(4, 3)];
export const NOTE = "just need to confirm";
const MANY = 45;

export function clearQuality() {
  sqlFile(`
    delete from public.part_listing where interchange_group_id::text like 'da7a00%';
    delete from public.part_master where interchange_group_id::text like 'da7a00%';
    delete from public.part_interchange_group where id::text like 'da7a00%';
    delete from public.catalog_spec_value where vehicle_catalog_id::text like 'da7a00%';
    delete from public.catalog_not_same_car where car_a::text like 'da7a00%' or car_b::text like 'da7a00%';
    update public.vehicle_catalog set merged_into_id = null where merged_into_id::text like 'da7a00%';
    delete from public.vehicle_catalog where id::text like 'da7a00%';
    delete from public.catalog_sync_job where make_key = 'zqmaker';
    delete from fleet.master_change_log where dataset = 'part_listing' and record_id like 'da7a00%';`);
}
export function seedQuality() {
  clearQuality();
  const car = (id: string, [make, model, code, from, to]: (typeof CARS)[number], extra = "null", fuel = "Petrol") => `('${id}','${make}','${model}','${code}','1KR-FE',${from},${to ?? "null"},'csv_import','JP','active',${extra},'${fuel}')`;
  const group = (id: string, name: string) => `('${id}','ZQ-${id.slice(6, 8)}-${Number(id.slice(-6))}','${name}','chassis')`;
  const part = (g: string, name: string, number: string, i = 0) => `('${uid(5, Number(g.slice(6, 8)) * 1000 + Number(g.slice(-6)) * 10 + i)}',(select id from public.part_category order by id limit 1),'${name}','${number}','Zqparts','${g}','confirmed','https://example.com/part',${g === PART.together ? "(select id from public.maintenance_service_categories where plain_name='Brake pads' limit 1)" : "null"})`;
  let n = 0;
  const fit = (g: string, c: string, reason: string | null, pos = "front", side = "") => `('${uid(6, ++n)}','${g}','${c}','${pos}',${side ? `'${side}'` : "null"},'https://nobody-trusts-this.example/page',${reason ? `'needs_checking','${reason}','owner'` : "null,null,'auto'"})`;
  const many = Array.from({ length: MANY }, (_, i) => uid(7, i + 1));
  sqlFile(`
    insert into public.vehicle_catalog (id,make,model,chassis_code,engine_code,production_start_year,production_end_year,source,market,status,tire_size,fuel_type) values
      ${CARS.map((c, i) => car(CAR[i], c)).join(",\n")},
      ${car(TWINS.differ[0], ["Toyota", "Zq Prius", "MXWH65", 2023, null], "'195/60R17'", "Hybrid")},
      ${car(TWINS.differ[1], ["Toyota", "Zq Prius", "MXWH65X", 2023, null])},
      ${car(TWINS.same[0], ["Toyota", "Zq Dyna", "XZU600", 2014, null])},
      ${car(TWINS.same[1], ["Toyota", "Zq Dyna", "XZU601", 2014, null])};
    update public.vehicle_catalog set chassis_code = 'MXWH65' where id = '${TWINS.differ[1]}';
    update public.vehicle_catalog set chassis_code = 'XZU600W' where id = '${TWINS.same[1]}';
    update public.vehicle_catalog set created_at = now() + interval '1 minute' where id in ('${TWINS.differ[1]}','${TWINS.same[1]}');
    update public.vehicle_catalog set status_reason = 'placeholder_in_use' where id = '${CAR[7]}';
    insert into public.part_interchange_group (id,code,label,fit_scope) values
      ${[group(PART.together, "Zq front brake pad set"), group(PART.mixed, "Zq rear brake shoes"), group(PART.site, "Zq oil filter"), ...GONE.map((g, i) => group(g, i ? "Zq lost brake shoe kit" : "Zq lost brake pad set")), ...many.map((g, i) => group(g, `Zq small part ${i + 1}`))].join(",\n")};
    insert into public.part_master (id,category_id,name,oem_part_number,manufacturer,interchange_group_id,catalog_decision,evidence_url,maintenance_component_id) values
      ${[...[0, 1, 2].map((i) => part(PART.together, "Zq front brake pad set", `ZQPN556${i}`, i)), part(PART.mixed, "Zq rear brake shoes", "ZQ04495-B2480"), part(PART.site, "Zq oil filter", "ZQ04152-40060"), ...many.map((g, i) => part(g, `Zq small part ${i + 1}`, `ZQSMALL${i + 1}`))].join(",\n")};
    insert into public.part_listing (id,interchange_group_id,vehicle_catalog_id,position,side,evidence_url,trust,trust_reason,trust_set_by) values
      ${[
        ...CAR.slice(0, 7).map((c) => fit(PART.together, c, NOTE)),
        fit(PART.mixed, CAR[5], "Custom G only. X and G grades use a different part.", "rear", "left"), fit(PART.mixed, CAR[6], "Maker lists 1KR engine only", "rear"), fit(PART.mixed, CAR[2], null, "rear"),
        fit(PART.site, CAR[5], null, "front"),
        ...GONE.flatMap((g, i) => CAR.slice(0, 4 - i).map((c) => fit(g, c, null))),
        ...many.map((g, i) => fit(g, CAR[i % 7], null)),
      ].join(",\n")};
    insert into public.catalog_sync_job (make_key,why,attempts,last_error,run_after) values ('zqmaker','test',4,'secret technical text',now() + interval '1 hour');`);
}
export const overview = () => JSON.parse(sql("select public.vehicle_quality_overview()"));
export const trustOf = (group: string) => sql(`select string_agg(distinct trust || ':' || coalesce(trust_reason, ''), ' | ') from public.part_listing where interchange_group_id = '${group}'`);
export const fitsOf = (group: string) => Number(sql(`select count(*) from public.part_listing where interchange_group_id = '${group}'`));
if (process.argv[2] === "--leave") { seedQuality(); console.log(JSON.stringify(overview().fix)); }
if (process.argv[2] === "--clear") clearQuality();
