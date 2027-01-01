import { expect, test, type Page } from "@playwright/test";
import { isPhone, sql } from "./placesChecks";
import { ANALYST } from "./twoCarBookletsFixture";

/** Dominion → Manuals → Questions, and ranges ("5 to 7 years"). Run: see playwright.manual-questions.config.ts */
const id = (n: number) => `'0ff00006-0000-4000-8000-${String(n).padStart(12, "0")}'`;
const raw = (n: number) => id(n).slice(1, -1);
const clean = () => `delete from car_fact where vehicle_catalog_id in (select id from vehicle_catalog where make='Qmaker');
  delete from maintenance_task_templates where manual_id=${id(100)}; delete from maintenance_manual where id=${id(100)};
  delete from condition_phrase where printed like '%snow package%'; delete from condition_phrase_try where key like '%snow package%'; delete from car_fact_kind where key in ('snow_package','q_4_doors');
  delete from vehicle_catalog where make='Qmaker'; delete from vehicle_platform where maker='Qmaker'; delete from maintenance_service_categories where code like 'QTEST_%';`;
const load = () => sql(`begin; ${clean()}
  insert into vehicle_platform(id,code,maker,label) values(${id(1)},'Q-1','Qmaker','Uno');
  insert into vehicle_catalog(id,make,model,chassis_code,transmission,drivetrain,engine_type,engine_code,production_start_year,platform_id,market) values
    (${id(11)},'Qmaker','Uno','QA1','CVT','4WD','Petrol','1NR-VE',2021,${id(1)},'JP'),(${id(12)},'Qmaker','Uno','QA2',null,'2WD','Petrol','1NR-VE',2021,${id(1)},'JP');
  insert into maintenance_manual(id,platform_id,market,make,model,title,file_key,file_sha256,page_count,page_from,page_to,status,doc_type) values(${id(100)},${id(1)},'JP','Qmaker','Uno','Qmaker Uno booklet','manuals/q.pdf',repeat('6',64),8,1,8,'waiting_check','schedule');
  insert into maintenance_service_categories(id,kind,code,name,status) select ('0ff00006-0000-4000-8000-'||lpad((200+n)::text,12,'0'))::uuid,'component','QTEST_'||n,(array['Qgear oil','Qwinch grease','Qbrake hose','Qdraft hose'])[n],'active' from generate_series(1,4) n;
  insert into maintenance_task_templates(id,task_name,applies_to,task_code,template_scope,platform_id,component_id,interval_km,interval_months,interval_months_max,interval_is_guide,status,source_type,confidence,manual_id,evidence_page,evidence_url,applicable_vehicle_classes)
  select ('0ff00006-0000-4000-8000-'||lpad((300+v.n)::text,12,'0'))::uuid,v.name,v.remark,'q-'||v.n,'platform',${id(1)},('0ff00006-0000-4000-8000-'||lpad((200+v.n)::text,12,'0'))::uuid,v.km,v.mo,v.mx,v.mx is not null,v.st,'maker_manual','likely',${id(100)},2,'r2:private/manuals/q.pdf',array['car']
  from (values (1,'Gear oil (CVT)','CVT',40000,null::int,null::int,'active'),(2,'Winch grease (With snow package)','With snow package',30000,null,null,'active'),(3,'Brake hose',null,null,60,84,'active'),(4,'Draft hose',null,null,60,84,'draft')) v(n,name,remark,km,mo,mx,st); commit;`);
const due = (car: number, part: number) => sql(`select coalesce((select interval_km::text from mm_car_schedule(${id(car)}) where component_id=${id(200 + part)}),'nothing')`).trim();

const wording = (page: Page) => page.getByRole("article").filter({ hasText: "What does “With snow package” mean?" });
const car = (page: Page, question: string, detail: string) => page.getByRole("article").filter({ hasText: question }).getByRole("listitem").filter({ hasText: detail }).first();
async function open(page: Page) {
  await page.goto("/?page=maintenance-templates&tab=manuals");
  await page.getByTestId("mm-questions-banner").getByRole("button", { name: "Answer" }).click();
  await expect(page.getByTestId("mm-questions")).toBeVisible();
  await expect(wording(page)).toBeVisible();
}
async function fits(page: Page) {
  const bad = await page.evaluate((min) => {
    const out: string[] = [];
    if (document.documentElement.scrollWidth > innerWidth + 1) out.push(`page is ${document.documentElement.scrollWidth} wide`);
    for (const e of document.querySelectorAll<HTMLElement>('[data-testid="mm-questions"] button, [data-testid="mm-questions"] select, [data-testid="mm-questions"] input')) {
      const r = e.getBoundingClientRect();
      if (r.height && (r.height < min - 0.5 || r.right > innerWidth + 1 || r.left < -1)) out.push(`${e.textContent?.slice(0, 30)} ${Math.round(r.height)} ${Math.round(r.right)}`);
    }
    return out;
  }, isPhone(page) ? 48 : 44);
  expect(bad).toEqual([]);
}

test.beforeEach(() => { load(); });
test.afterAll(() => { sql(clean()); });

test("01 the library says there are questions, and the page fits the screen", async ({ page }) => {
  await open(page);
  await expect(car(page, "Which gearbox", "QA2")).toContainText("Gear oil (CVT): every 40,000 km");
  await fits(page);
  await wording(page).getByRole("button", { name: "Only some cars" }).click();
  await wording(page).getByLabel("What decides it?").selectOption("+");
  await fits(page);
  await page.getByRole("button", { name: "Library" }).click();
  await expect(page.getByTestId("mm-questions-banner")).toBeVisible();
});

test("02 one answer puts the line on the car's schedule, and it can be taken back", async ({ page }) => {
  expect([due(11, 1), due(12, 1)]).toEqual(["40000", "nothing"]);
  await open(page);
  await car(page, "Which gearbox", "QA2").getByRole("button", { name: "CVT", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "1 service line sorted" })).toBeVisible();
  expect(due(12, 1)).toBe("40000");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Answer taken back.")).toBeVisible();
  await expect(car(page, "Which gearbox", "QA2")).toBeVisible();
  expect(due(12, 1)).toBe("nothing");
});

test("03 words about every car", async ({ page }) => {
  expect(due(11, 2)).toBe("nothing");
  await open(page);
  await wording(page).getByRole("button", { name: "Every car" }).click();
  await wording(page).getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("“With snow package” is explained.")).toBeVisible();
  await expect(wording(page)).toHaveCount(0);
  expect([due(11, 2), due(12, 2)]).toEqual(["30000", "30000"]);
  await page.reload();
  await expect(wording(page)).toHaveCount(0);
});

test("04 words that need a new question, which is then asked about each car", async ({ page }) => {
  await open(page);
  const w = wording(page);
  await w.getByRole("button", { name: "Only some cars" }).click();
  await w.getByLabel("What decides it?").selectOption("+");
  await expect(w.getByRole("button", { name: "Save" })).toBeDisabled();
  await w.getByLabel("Ask it as a yes or no question").fill("Does it have the snow package?");
  await w.getByRole("button", { name: "Yes", exact: true }).click();
  await w.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "Does it have the snow package?" })).toBeVisible();
  await car(page, "Does it have the snow package?", "QA1").getByRole("button", { name: "Yes", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Qmaker Uno: Yes" })).toBeVisible();
  await car(page, "Does it have the snow package?", "QA2").getByRole("button", { name: "No", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Qmaker Uno: No" })).toBeVisible();
  expect([due(11, 2), due(12, 2)]).toEqual(["30000", "nothing"]);
});

test("05 an answer that is not saved keeps the question; a list that does not load can be tried again", async ({ page }) => {
  await open(page);
  await page.route("**/questions/car", (r) => r.fulfill({ status: 500, json: { error: "That didn't work. Please try again." } }));
  await car(page, "Which gearbox", "QA2").getByRole("button", { name: "CVT", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "That didn't work" })).toBeVisible();
  await expect(car(page, "Which gearbox", "QA2").getByRole("button", { name: "CVT", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Library" }).click();
  let down = false;
  await page.route("**/maintenance-manuals/questions", (r) => (down ? r.abort() : r.continue()));
  await page.reload();
  await expect(page.getByTestId("mm-questions-banner")).toBeVisible();
  down = true;
  await page.getByTestId("mm-questions-banner").getByRole("button", { name: "Answer" }).click();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  down = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(wording(page)).toBeVisible();
});

test("06 nothing left to answer", async ({ page }) => {
  await open(page);
  await page.route("**/maintenance-manuals/questions", (r) => r.fulfill({ json: { facts: [], wordings: [], kinds: [], count: 0, answered: true } }));
  await car(page, "Which gearbox", "QA2").getByRole("button", { name: "CVT", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Nothing to answer" })).toBeVisible();
});

test("07 a range is shown whole on the car's schedule", async ({ page }) => {
  await page.goto(`/?page=maintenance-templates&car=${raw(11)}`);
  await expect(page.getByText("60 to 84 months").first()).toBeVisible();
});

test("08 a range can be corrected on the draft", async ({ page }) => {
  await page.goto(`/?page=maintenance-templates&tab=manuals&book=${raw(100)}`);
  await expect(page.getByText("60 to 84 months, as a guide").first()).toBeVisible();
  const body = { latest: "96" };
  await page.getByRole("button", { name: /Edit/ }).first().click();
  const drawer = page.getByTestId("mm-edit-manual-row");
  await expect(drawer.getByLabel("Latest months")).toHaveValue("84");
  await drawer.getByLabel("Latest months").fill("48");
  await drawer.getByRole("switch", { name: "The manual gives one figure" }).click();
  await drawer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(drawer.getByRole("alert")).toContainText("must be bigger than the first one");
  await drawer.getByLabel("Latest months").fill(body.latest);
  await drawer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("60 to 96 months, as a guide").first()).toBeVisible();
  expect(sql(`select interval_months||' '||interval_months_max from maintenance_task_templates where id=${id(304)}`).trim()).toBe("60 96");
});

const given = (page: Page) => page.getByTestId("mm-answers-given");
test("10 an answer given earlier is listed and can be asked again", async ({ page }) => {
  sql(`select car_fact_set(array[${id(12)}]::uuid[],'gearbox','manual')`);
  sql(`select condition_phrase_set('With snow package','words',null,'book')`);
  await page.goto("/?page=maintenance-templates&tab=manuals");
  // Nothing is asked now: the library keeps a way to the answers.
  await page.getByRole("button", { name: "Answers about your cars" }).click();
  await expect(page.getByRole("heading", { name: "Nothing to answer" })).toBeVisible();
  await given(page).getByRole("button", { name: "Answers given" }).click();
  const row = given(page).getByRole("listitem").filter({ hasText: "Qmaker Uno" });
  await expect(row).toContainText("Which gearbox does it have? Manual");
  await fits(page);
  expect([due(12, 1), due(12, 2)]).toEqual(["nothing", "30000"]);
  await row.getByRole("button", { name: /Ask again/ }).click();
  await expect(page.getByRole("status").filter({ hasText: "Qmaker Uno is asked again." })).toBeInViewport();
  await expect(car(page, "Which gearbox", "QA2")).toBeVisible();
  const words = given(page).getByRole("listitem").filter({ hasText: "With snow package" });
  await expect(words).toContainText("Worked out by Roam");
  await words.getByRole("button", { name: /Ask again/ }).click();
  await expect(page.getByRole("status").filter({ hasText: "“With snow package” is asked again." })).toBeInViewport();
  await expect(wording(page)).toBeVisible();
  await expect(words).toHaveCount(0);
  expect(due(12, 2)).toBe("nothing");
});

test("11 a question may start with a number, and the explanation can be undone", async ({ page }) => {
  await open(page);
  const w = wording(page);
  await w.getByRole("button", { name: "Only some cars" }).click();
  await w.getByLabel("What decides it?").selectOption("+");
  await w.getByLabel("Ask it as a yes or no question").fill("Does it have 4 doors?");
  await w.getByRole("button", { name: "Yes", exact: true }).click();
  await w.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "Does it have 4 doors?" })).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(wording(page)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Does it have 4 doors?" })).toHaveCount(0);
});

test.describe("someone who can only look", () => {
  test.use({ storageState: ANALYST });
  test("09 sees the questions but cannot answer", async ({ page }) => {
    await open(page);
    await expect(car(page, "Which gearbox", "QA2").getByRole("button", { name: "CVT", exact: true })).toBeDisabled();
    await expect(page.getByText("Only an owner can answer these.")).toBeVisible();
    sql(`select condition_phrase_set('With snow package','words',null,'owner')`);
    await given(page).getByRole("button", { name: "Answers given" }).click();
    await expect(given(page).getByRole("button", { name: "Ask again: “With snow package”" })).toBeDisabled();
  });
});
