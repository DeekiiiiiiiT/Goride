import { describe, expect, it } from "vitest";
import { buildGroupViews, jobMatches, groupStats, listedIn, moveId, pageCounts, searchSections, sectionHoldingJob, sectionsOfJob, whereItSits } from "./jobsModel";
import type { Job, JobSectionGroup, JobsPayload } from "./jobsApi";

const job = (id: string, name: string, homeGroupId: string, extra: Partial<Job> = {}): Job => ({
  id,
  code: id,
  opCode: null,
  name,
  description: "d",
  iconKey: "wrench",
  isPart: false,
  defaultAction: "replace",
  homeGroupId,
  status: "active",
  used: false,
  alsoDo: [],
  suggestedBy: [],
  items: [],
  ...extra,
});

const data: JobsPayload = {
  groups: [
    { id: "eng", code: "sys_engine", name: "Engine", iconKey: "gears" },
    { id: "fil", code: "sys_filters", name: "Filters", iconKey: "filter" },
  ],
  sectionGroups: [
    {
      id: "g2",
      groupId: "eng",
      code: "eng_g_top_end",
      name: "Top end",
      sortOrder: 20,
      sections: [{ id: "s3", sectionGroupId: "g2", groupId: "eng", code: "top", name: "Cylinder Head", description: "x", iconKey: "gears", sortOrder: 10, jobIds: ["hg"] }],
    },
    {
      id: "g1",
      groupId: "eng",
      code: "eng_g_external",
      name: "External",
      sortOrder: 10,
      sections: [
        { id: "s2", sectionGroupId: "g1", groupId: "eng", code: "fuel", name: "Fuel System", description: "x", iconKey: "droplet", sortOrder: 20, jobIds: [] },
        { id: "s1", sectionGroupId: "g1", groupId: "eng", code: "air", name: "Air Intake", description: "x", iconKey: "wind", sortOrder: 10, jobIds: ["af", "tb"] },
      ],
    },
  ],
  jobs: [
    job("af", "Engine Air Filter", "fil", { isPart: true }),
    job("ff", "Fuel filter", "fil", { isPart: true }),
    job("tb", "Throttle Body Cleaning", "eng", { defaultAction: "clean" }),
    job("hg", "Head Gasket", "eng", { isPart: true }),
    job("fpt", "Fuel Pressure Test", "eng", { defaultAction: "inspect" }),
    job("old", "Old Job", "eng", { status: "retired" }),
  ],
  supplies: [],
  units: [],
  lookAlikes: [],
};

describe("Jobs list grouping", () => {
  const views = buildGroupViews(data, { status: "active", groupId: "all", search: "" });
  const engine = views.find((v) => v.group.id === "eng")!;

  it("orders section groups and sections by sort order", () => {
    expect(engine.sectionGroups.map((sg) => sg.name)).toEqual(["External", "Top end"]);
    expect(engine.sectionGroups[0].sections.map((s) => s.name)).toEqual(["Air Intake", "Fuel System"]);
  });

  it("shows a job from another group inside an Engine section", () => {
    expect(engine.sectionGroups[0].sections[0].jobs.map((j) => j.name)).toEqual(["Engine Air Filter", "Throttle Body Cleaning"]);
  });

  it("puts home jobs that are in no section under 'other'", () => {
    expect(engine.unsectioned.map((j) => j.name)).toEqual(["Fuel Pressure Test"]);
  });

  it("keeps retired jobs out of the active view and in the retired view", () => {
    expect(engine.homeJobs.some((j) => j.id === "old")).toBe(false);
    const retired = buildGroupViews(data, { status: "retired", groupId: "eng", search: "" });
    expect(retired[0].homeJobs.map((j) => j.id)).toEqual(["old"]);
  });

  it("counts sections per group", () => {
    expect(engine.sectionCount).toBe(3);
    expect(views.find((v) => v.group.id === "fil")!.sectionCount).toBe(0);
  });

  it("search narrows to matching jobs and hides empty groups", () => {
    const v = buildGroupViews(data, { status: "active", groupId: "all", search: "gasket" });
    expect(v.map((x) => x.group.name)).toEqual(["Engine"]);
  });
});

describe("Jobs helpers", () => {
  it("says where a job from another group is listed", () => {
    expect(listedIn(data, "af")).toEqual([{ groupName: "Engine", sectionName: "Air Intake" }]);
    expect(listedIn(data, "tb")).toEqual([]);
  });

  it("finds the section that already holds a job in a group (once-per-group rule)", () => {
    expect(sectionHoldingJob(data.sectionGroups, "eng", "tb")?.name).toBe("Air Intake");
    expect(sectionHoldingJob(data.sectionGroups, "eng", "fpt")).toBeNull();
  });

  it("lists the sections a job sits in (retire dialog)", () => {
    expect(sectionsOfJob(data, "hg").map((s) => s.name)).toEqual(["Cylinder Head"]);
  });

  it("moves ids up and down, unchanged at the ends", () => {
    expect(moveId(["a", "b", "c"], "b", -1)).toEqual(["b", "a", "c"]);
    expect(moveId(["a", "b", "c"], "c", 1)).toEqual(["a", "b", "c"]);
  });
});

describe("Jobs page (8 Dec redesign)", () => {
  it("type filter keeps only parts or only services, and hides groups left empty", () => {
    const parts = buildGroupViews(data, { status: "active", groupId: "all", search: "", kind: "part" });
    const eng = parts.find((v) => v.group.id === "eng")!;
    expect(eng.homeJobs.map((j) => j.name)).toEqual(["Head Gasket"]);
    expect(eng.unsectioned).toEqual([]);
    const services = buildGroupViews(data, { status: "active", groupId: "all", search: "", kind: "service" });
    expect(services.map((v) => v.group.id)).toEqual(["eng"]);
  });

  it("group tile counts: active home jobs, parts vs services, and jobs not in a section", () => {
    expect(groupStats(data, "eng")).toEqual({ jobs: 3, parts: 1, services: 2, sections: 3, inSections: 2, unsectioned: 1, described: 3 });
    // Filters' jobs sit in an Engine section, not a Filters one: both count as not in a section of their own group.
    expect(groupStats(data, "fil")).toEqual({ jobs: 2, parts: 2, services: 0, sections: 0, inSections: 0, unsectioned: 2, described: 2 });
  });

  it("pills: no description, not in a section (only groups with sections), quick picks, retired", () => {
    const d: JobsPayload = {
      ...data,
      jobs: data.jobs.map((j) =>
        j.id === "fpt" ? { ...j, description: " ", quickJobEligible: true } : j.id === "tb" ? { ...j, quickJobEligible: true } : j,
      ),
    };
    expect(pageCounts(d)).toEqual({ active: 5, parts: 3, services: 2, noDescription: 1, notInSection: 1, quickPicks: 2, retired: 1 });
    const nis = buildGroupViews(d, { status: "active", groupId: "all", search: "", flag: "nosection" });
    expect(nis.flatMap((v) => v.homeJobs.map((j) => j.id))).toEqual(["fpt"]);
    const nod = buildGroupViews(d, { status: "active", groupId: "all", search: "", flag: "nodesc" });
    expect(nod.flatMap((v) => v.homeJobs.map((j) => j.id))).toEqual(["fpt"]);
  });

  it("where it sits: home group › section, or null", () => {
    expect(whereItSits(data, data.jobs.find((j) => j.id === "tb")!)).toBe("Engine › Air Intake");
    expect(whereItSits(data, data.jobs.find((j) => j.id === "fpt")!)).toBeNull();
    expect(whereItSits(data, data.jobs.find((j) => j.id === "af")!)).toBeNull();
  });
});

describe("jobMatches", () => {
  it("finds a job by one of its other names", () => {
    const j = { id: "eaf", code: "eaf", opCode: null, name: "Engine Air Filter", alsoCalled: ["air cleaner element"] } as unknown as Job;
    expect(jobMatches(j, "cleaner")).toBe(true);
    expect(jobMatches(j, "brake")).toBe(false);
  });
});

describe("searchSections (Sections page search)", () => {
  const j = (id: string, name: string, extra: Partial<Job> = {}): Job =>
    ({ id, code: id, opCode: null, name, description: "d", iconKey: "wrench", isPart: true, defaultAction: "replace", homeGroupId: "g1", status: "active", used: false, alsoDo: [], suggestedBy: [], items: [], alsoCalled: [], ...extra }) as Job;
  const jobs = [j("a", "Oil Pickup Strainer", { alsoCalled: ["sump strainer"] }), j("b", "Fuel pump"), j("c", "Oil pump"), j("d", "Spark Plugs")];
  const sgs = [
    { id: "sg1", groupId: "g1", name: "Engine", sortOrder: 0, sections: [
      { id: "s1", name: "Crankshaft & Rotating Assembly", description: "Bottom end", iconKey: "wrench", sortOrder: 0, jobIds: ["a", "c"] },
      { id: "s2", name: "Fuel System", description: "Fuel parts", iconKey: "wrench", sortOrder: 1, jobIds: ["b"] },
    ] },
  ] as unknown as JobSectionGroup[];

  it("returns no filter when the search box is empty", () => {
    expect(searchSections(sgs, jobs, "g1", "  ").hits).toBeNull();
  });
  it("finds the section holding a job, by name or other name", () => {
    expect([...searchSections(sgs, jobs, "g1", "strainer").hits!.get("sg1")!]).toEqual(["s1"]);
    expect([...searchSections(sgs, jobs, "g1", "SUMP").hits!.get("sg1")!]).toEqual(["s1"]);
  });
  it("finds sections by their own name, and every section a job word hits", () => {
    expect([...searchSections(sgs, jobs, "g1", "fuel").hits!.get("sg1")!]).toEqual(["s2"]);
    expect([...searchSections(sgs, jobs, "g1", "pump").hits!.get("sg1")!]).toEqual(["s1", "s2"]);
  });
  it("lists matching jobs that are in no section", () => {
    const r = searchSections(sgs, jobs, "g1", "spark");
    expect(r.hits!.size).toBe(0);
    expect(r.unplaced.map((x) => x.name)).toEqual(["Spark Plugs"]);
  });
});
