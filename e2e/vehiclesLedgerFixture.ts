import { sql, sqlFile } from "./placesChecks";

/** Made-up Daihatsu cars and two made-up manuals, for the "one ledger" checks. TEST COPY only. */
const id = (n: number) => `1ed9e700-0000-4000-8000-00000000000${n}`;
export const CAR = { backed: id(1), years: id(2), placeholder: id(3), used: id(4), noManual: id(5), twinKeep: id(6), twinDrop: id(7) };
export const ROOMY = "a7e5ca70-0000-4000-8000-000000000001";
const BOOK = { tanto: id(8), roomy: id(9) };

export function clearLedger() {
  sqlFile(`
    update fleet.vehicles set vehicle_catalog_id = '${ROOMY}' where vehicle_catalog_uuid = '${CAR.used}';
    delete from public.catalog_not_same_car where car_a::text like '1ed9e700%' or car_b::text like '1ed9e700%';
    delete from public.maintenance_manual_spec_row where manual_id in ('${BOOK.tanto}','${BOOK.roomy}');
    delete from public.catalog_spec_value where vehicle_catalog_id::text like '1ed9e700%' or (vehicle_catalog_id = '${ROOMY}' and spec_key = 'fuel_grade');
    delete from public.maintenance_manual where id in ('${BOOK.tanto}','${BOOK.roomy}');
    update public.vehicle_catalog set merged_into_id = null where id::text like '1ed9e700%';
    delete from public.vehicle_catalog where id::text like '1ed9e700%';
    delete from public.vehicle_platform where code = 'LA600S' and maker = 'Daihatsu';
    select public.catalog_sync_run(20);`);
}

const car = (carId: string, model: string, frame: string, engine: string, from: number, to: number, fuel = "Petrol") =>
  `('${carId}','Daihatsu','${model}','${frame}','${engine}',${from},${to},'csv_import','JP','active','${fuel}','87','155/65R14')`;
const book = (bookId: string, title: string, make: string, model: string, codes: string, from: number, to: number, platform: string, status: string) =>
  `insert into public.maintenance_manual (id,title,make,model,model_codes,market,year_from,year_to,status,platform_id,doc_type,file_sha256,file_key,page_count,page_from,page_to)
   values ('${bookId}','${title}','${make}','${model}','{${codes}}','JP',${from},${to},'${status}',(select id from public.vehicle_platform where code='${platform}' limit 1),'owners_manual',encode(sha256('${bookId}'),'hex'),'test/${bookId}',10,1,10);`;

/** The cars are in, the Tanto's manual is still waiting: nobody has a badge yet. */
export function seedLedger() {
  clearLedger();
  sqlFile(`
    insert into public.vehicle_platform (code,maker,label) values ('LA600S','Daihatsu','Daihatsu Tanto LA600S');
    insert into public.vehicle_platform (code,maker,label) select 'M900A','Toyota','Toyota Roomy M900A' where not exists (select 1 from public.vehicle_platform where code='M900A');
    insert into public.vehicle_catalog (id,make,model,chassis_code,engine_code,production_start_year,production_end_year,source,market,status,fuel_type,fuel_grade,tire_size) values
      ${[
        car(CAR.backed, "Tanto", "LA600S", "KF-VE", 2013, 2019),
        car(CAR.years, "Tanto", "LA610S", "KF-VE", 2005, 2007),
        car(CAR.placeholder, "Tanto", "LA999S", "KF-VE", 2014, 2018),
        car(CAR.used, "Tanto", "LA998S", "KF-VE", 2014, 2018),
        car(CAR.noManual, "Mira", "LA300S", "KF-VE", 2011, 2017),
        car(CAR.twinKeep, "Wake", "LA700S", "KF-VE", 2014, 2022),
        car(CAR.twinDrop, "Wake", "LA701S", "KF-VE", 2014, 2022, "Hybrid(petrol)"), // renamed below: the database refuses a double on the way in
      ].join(",\n")};
    update public.vehicle_catalog set chassis_code = 'LA700S' where id = '${CAR.twinDrop}';
    update fleet.vehicles set vehicle_catalog_id = '${CAR.used}' where id = (select id from fleet.vehicles where vehicle_catalog_id = '${ROOMY}' order by id desc limit 1);
    ${book(BOOK.tanto, "Tanto owner''s manual (made up)", "Daihatsu", "Tanto", "LA600S,LA610S", 2013, 2019, "LA600S", "waiting_check")}
    insert into public.maintenance_manual_spec_row (manual_id,evidence_page,kind,key,value,version_ids,status) values
      ('${BOOK.tanto}',4,'fuel','fuel_grade','"90"',array['${CAR.backed}']::uuid[],'active');
    insert into public.catalog_spec_value (spec_key,scope,vehicle_catalog_id,value,evidence_url,trust,trust_route) values
      ('fuel_grade','variant','${CAR.backed}','90','manual:made-up','confirmed','maker_document')
      on conflict (spec_key,vehicle_catalog_id) where scope = 'variant' do update set value='90', evidence_url='manual:made-up', trust='confirmed', trust_route='maker_document';
    ${book(BOOK.roomy, "Roomy owner''s manual (made up)", "Toyota", "Roomy", "M900A,M910A", 2016, 2025, "M900A", "checked")}
    insert into public.maintenance_manual_spec_row (manual_id,evidence_page,kind,key,value,version_ids,status) values
      ('${BOOK.roomy}',4,'fuel','fuel_grade','"90"',array['${ROOMY}']::uuid[],'active');`);
  work();
}

/** What the two-minute job does, without the wait. */
function work() {
  sqlFile(`delete from public.maintenance_manual_car_match where vehicle_catalog_id in (select id from public.vehicle_catalog where make in ('Daihatsu','Toyota'));
    select public.catalog_sync_run(20);`);
}
export function approveTanto() {
  sql(`update public.maintenance_manual set status='checked', checked_at=now() where id='${BOOK.tanto}'`);
  work();
}
if (process.argv[2] === "--leave") { seedLedger(); approveTanto(); }
