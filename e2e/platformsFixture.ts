import { sql, sqlFile } from "./placesChecks";

/**
 * Made-up sister cars for the Platforms checks: two families, twelve bodies with several models, 130 single cars,
 * parts and shared parts. TEST COPY only. Every id starts with b1a7f0.
 *   node --experimental-strip-types e2e/platformsFixture.ts --leave    puts them in and leaves them (to look at by hand)
 */
const uid = (kind: number, n: number) => `b1a7f00${kind}-0000-4000-8000-${String(n).padStart(12, "0")}`;
type Car = [make: string, model: string, from: number, to: number | null, drive: string, trim: string];
type Body = { code: string; maker: string; family?: number; cars: Car[] };
const many = (make: string, model: string, from: number, to: number | null, n: number): Car[] =>
  Array.from({ length: n }, (_, i) => [make, model, from, to, i % 2 ? "4WD" : "2WD", ["X", "G", "S", "Custom", "Z", "L"][i % 6] + (i > 5 ? ` ${i}` : "")]);

export const SOURCE = "https://global.toyota/en/newsroom/sister-cars";
export const FAMILY = [uid(1, 1), uid(1, 2)];
const BODIES: Body[] = [
  { code: "M900A", maker: "Toyota", family: 0, cars: [...many("Toyota", "Roomy", 2016, null, 2), ...many("Toyota", "Tank", 2016, 2020, 2)] },
  { code: "M900S", maker: "Daihatsu", family: 0, cars: many("Daihatsu", "Thor", 2016, null, 2) },
  { code: "M900F", maker: "Subaru", family: 0, cars: many("Subaru", "Justy", 2016, null, 1) },
  { code: "M910A", maker: "Toyota", family: 1, cars: [...many("Toyota", "Roomy", 2016, null, 1), ...many("Toyota", "Tank", 2016, 2020, 1)] },
  { code: "M910S", maker: "Daihatsu", family: 1, cars: many("Daihatsu", "Thor", 2016, null, 2) },
  { code: "M910F", maker: "Subaru", family: 1, cars: many("Subaru", "Justy", 2016, null, 1) },
  { code: "ZWR90W", maker: "Toyota", cars: [...many("Toyota", "Noah", 2022, null, 6), ...many("Toyota", "Voxy", 2022, null, 5)] },
  { code: "KSP130", maker: "Toyota", cars: [...many("Toyota", "Vitz", 2010, null, 6), ...many("Toyota", "Yaris", 2011, null, 4)] },
  { code: "ZRR80G", maker: "Toyota", cars: [...many("Toyota", "Esquire", 2014, 2021, 3), ...many("Toyota", "Noah", 2014, 2021, 3), ...many("Toyota", "Voxy", 2014, 2021, 3)] },
  { code: "J10", maker: "Nissan", cars: [...many("Nissan", "Dualis", 2007, 2014, 3), ...many("Nissan", "Qashqai", 2007, 2014, 3)] },
  { code: "TRH200V", maker: "Toyota", cars: [...many("Toyota", "Hiace", 2004, null, 3), ...many("Toyota", "Regiusace", 2004, 2020, 2)] },
  { code: "NZE141", maker: "Toyota", cars: [...many("Toyota", "Corolla", 2006, 2013, 2), ...many("Toyota", "Corolla Axio", 2006, 2012, 3)] },
  { code: "NCP51V", maker: "Toyota", cars: [...many("Toyota", "Probox", 2002, 2014, 2), ...many("Toyota", "Succeed", 2002, 2014, 2)] },
  { code: "312", maker: "Abarth", cars: ["500", "500C", "595", "595C", "695", "Punto Evo Supersport"].flatMap((m) => many("Abarth", m, 2008, null, 1)) },
  { code: "199", maker: "Abarth", cars: [...many("Abarth", "Grande Punto", 2007, 2010, 1), ...many("Abarth", "Punto Evo", 2010, 2014, 1)] },
  { code: "199", maker: "Fiat", cars: [...many("Fiat", "Grande Punto", 2005, 2010, 2), ...many("Fiat", "Punto", 2012, 2018, 1)] },
  // one model each
  { code: "MH34S", maker: "Suzuki", cars: many("Suzuki", "Wagon R", 2012, 2017, 3) },
  { code: "MJ34S", maker: "Mazda", cars: many("Mazda", "Flair", 2012, 2017, 2) },
  { code: "MA15S", maker: "Suzuki", cars: many("Suzuki", "Solio", 2011, 2015, 2) },
  { code: "MB15S", maker: "Mitsubishi", cars: many("Mitsubishi", "Delica D:2", 2011, 2015, 2) },
  { code: "GP5", maker: "Honda", cars: many("Honda", "Fit Hybrid", 2013, 2020, 2) },
  ...Array.from({ length: 125 }, (_, i): Body => {
    const maker = ["Honda", "Nissan", "Mazda", "Subaru", "Suzuki"][i % 5];
    return { code: `T${String(i + 1).padStart(3, "0")}`, maker, cars: many(maker, `Test model ${String(i + 1).padStart(3, "0")}`, 1995 + (i % 28), i % 3 ? 2000 + (i % 25) + 4 : null, 1) };
  }),
];
export const BODY = Object.fromEntries(BODIES.map((b, i) => [`${b.maker} ${b.code}`, uid(2, i + 1)])) as Record<string, string>;
export const SHARED = [uid(6, 1), uid(6, 2), uid(6, 3)];

export function clearPlatforms() {
  const mine = `(select id from public.vehicle_platform where id::text like 'b1a7f0%' or parent_id::text like 'b1a7f0%' or id in (select parent_id from public.vehicle_platform where id::text like 'b1a7f0%'))`;
  sqlFile(`
    delete from public.platform_component_link where platform_a_id in ${mine} or platform_b_id in ${mine};
    delete from public.part_listing where interchange_group_id::text like 'b1a7f0%';
    delete from public.part_interchange_group where id::text like 'b1a7f0%';
    delete from public.maintenance_manual where file_key like 'test/platforms%';
    delete from public.vehicle_catalog where id::text like 'b1a7f0%';
    create temp table gone as select id from ${mine} m;
    update public.vehicle_platform set parent_id = null where id in (select id from gone);
    delete from public.vehicle_platform where id in (select id from gone);`);
}

export function seedPlatforms() {
  clearPlatforms();
  let n = 0;
  const cars = BODIES.flatMap((b, i) => b.cars.map(([make, model, from, to, drive, trim]) =>
    `('${uid(3, ++n)}','${make}','${model}','${b.code}','${trim}','1KR-FE',${from},${to ?? "null"},'${drive}','csv_import','JP','active','${uid(2, i + 1)}')`));
  // Parts: 161 for the first family, 38 for the second, spread over their cars.
  const parts = [[161, 1, 7], [38, 8, 12]].flatMap(([total, first, last], f) => Array.from({ length: total }, (_, k) => ({ g: uid(4, f * 1000 + k + 1), car: uid(3, first + (k % (last - first + 1))) })));
  sqlFile(`
    insert into public.vehicle_platform (id,code,maker,label,family_evidence_url,notes) values
      ('${FAMILY[0]}','ROOMY-TANK-THOR-JUSTY-2WD-FAMILY','family','Roomy / Tank / Thor / Justy · 2WD','${SOURCE}','Sister family'),
      ('${FAMILY[1]}','ROOMY-TANK-THOR-JUSTY-4WD-FAMILY','family','Roomy / Tank / Thor / Justy · 4WD','${SOURCE}','Sister family');
    insert into public.vehicle_platform (id,code,maker,label,parent_id,family_evidence_url) values
      ${BODIES.map((b, i) => `('${uid(2, i + 1)}','${b.code}','${b.maker}','${b.maker} ${b.code}',${b.family == null ? "null,null" : `'${FAMILY[b.family]}','${SOURCE}'`})`).join(",\n")};
    insert into public.vehicle_catalog (id,make,model,chassis_code,catalog_trim,engine_code,production_start_year,production_end_year,drivetrain,source,market,status,platform_id) values
      ${cars.join(",\n")};
    insert into public.part_interchange_group (id,code,label,fit_scope) values ${parts.map((p, k) => `('${p.g}','PLATFORMS-${k}','Test part ${k}','chassis')`).join(",")};
    insert into public.part_listing (interchange_group_id,vehicle_catalog_id,evidence_url) values ${parts.map((p) => `('${p.g}','${p.car}','https://example.com/part')`).join(",")};
    insert into public.platform_component_link (id,platform_a_id,platform_b_id,scope,maintenance_component_id,position,side,platform_a_year_from,platform_a_year_to,platform_b_year_from,platform_b_year_to,evidence_url,note) values
      ('${SHARED[0]}','${BODY["Toyota ZRR80G"]}','${BODY["Toyota ZWR90W"]}','component',(select id from public.maintenance_service_categories where plain_name='Brake pads' limit 1),'front',null,2016,2021,null,null,'https://www.brembo.com/en/pads/p83',null),
      ('${SHARED[1]}','${BODY["Toyota ZWR90W"]}','${BODY["Toyota ZRR80G"]}','system',(select id from public.maintenance_service_categories where plain_name='Brake caliper' limit 1),'rear','both',2022,null,null,null,'https://parts.example.com/caliper','Same bracket and bolts'),
      ('${SHARED[2]}','${BODY["Toyota ZRR80G"]}','${BODY["Toyota KSP130"]}','component',(select id from public.maintenance_service_categories where plain_name='Cabin filter' limit 1),null,null,null,null,null,null,'from a friend',null);
    insert into public.part_match_conflict (conflict_type,platform_component_link_id) values ('system_link','${SHARED[1]}');`);
}
export const groupsNow = () => sql(`select count(*) filter (where (g->>'sisters')::boolean) || '|' || count(*) filter (where not (g->>'sisters')::boolean) from jsonb_array_elements(public.admin_sister_groups()->'groups') g`).split("|").map(Number);
export const PART_TYPE = { pads: "Brake pads", caliper: "Brake caliper" };
if (process.argv[2] === "--leave") { seedPlatforms(); console.log("Sister groups | single cars:", groupsNow().join(" | ")); }
if (process.argv[2] === "--clear") clearPlatforms();
