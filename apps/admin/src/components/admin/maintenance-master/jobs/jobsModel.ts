/** Pure helpers for the Dominion Jobs screens (testable without React). */
import type { Job, JobGroup, JobSection, JobSectionGroup, JobsPayload } from "./jobsApi";

export type GroupView = {
  group: JobGroup;
  /** Jobs whose home is this group (active or retired per the filter). */
  homeJobs: Job[];
  sectionGroups: Array<Omit<JobSectionGroup, "sections"> & { sections: Array<JobSection & { jobs: Job[] }> }>;
  /** Home jobs of this group that sit in none of its sections. */
  unsectioned: Job[];
  sectionCount: number;
};

const bySortThenName = <T extends { sortOrder: number; name: string }>(a: T, b: T) =>
  a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);

export function jobMatches(job: Job, q: string): boolean {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  return (
    job.name.toLowerCase().includes(s) ||
    job.code.toLowerCase().includes(s) ||
    String(job.opCode ?? "").toLowerCase().includes(s) ||
    (job.alsoCalled ?? []).some((n) => n.toLowerCase().includes(s)) ||
    (job.alsoCalledBuiltIn ?? []).some((n) => n.toLowerCase().includes(s))
  );
}

/** Parts, services or both (the Jobs page's type filter). */
export type JobKind = "all" | "part" | "service";
export function kindMatches(job: Job, kind: JobKind): boolean {
  return kind === "all" || (kind === "part" ? job.isPart : !job.isPart);
}

/**
 * Plain words for which cars a group's jobs are offered to (Stitch screens 1–2): "petrol, diesel and hybrid".
 * No fit set = every car.
 */
export function offeredWords(group: Pick<JobGroup, "fitsPowertrains" | "fitsFuels">, joiner: "and" | "comma" = "and"): string {
  const pts = group.fitsPowertrains ?? null;
  const fuels = group.fitsFuels ?? null;
  if (!pts && !fuels) return "all cars";
  const words: string[] = [];
  const add = (w: string) => {
    if (!words.includes(w)) words.push(w);
  };
  const FUEL_WORD: Record<string, string> = { petrol: "petrol", diesel: "diesel", cng: "CNG", hydrogen: "hydrogen", electric: "electric" };
  const PT_WORD: Record<string, string> = { mhev: "hybrid", hev: "hybrid", phev: "hybrid", erev: "range-extender", bev: "electric", fcev: "hydrogen" };
  for (const pt of pts ?? ["ice"]) {
    if (pt === "ice") {
      for (const f of fuels ?? ["petrol", "diesel"]) if (f !== "electric" && f !== "hydrogen") add(FUEL_WORD[f] ?? f);
    } else if (PT_WORD[pt]) add(PT_WORD[pt]);
  }
  if (!words.length) return "no cars";
  if (joiner === "comma" || words.length === 1) return words.join(", ");
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/** Extra filter pills on the Jobs page (Stitch screen 1): No description · Not in a section · Quick picks. */
export type JobFlag = "none" | "nodesc" | "nosection" | "quick";

export function hasDescription(job: Job): boolean {
  return Boolean(String(job.description ?? "").trim());
}

/** Home jobs of a group that has sections but sit in none of them ("12 not in a section"). */
export function notInSectionIds(data: JobsPayload): Set<string> {
  const out = new Set<string>();
  for (const g of data.groups) {
    const sgs = data.sectionGroups.filter((sg) => sg.groupId === g.id);
    const sections = sgs.flatMap((sg) => sg.sections);
    if (!sections.length) continue;
    const inSections = new Set(sections.flatMap((s) => s.jobIds));
    for (const j of data.jobs) if (j.homeGroupId === g.id && !inSections.has(j.id)) out.add(j.id);
  }
  return out;
}

export function flagMatches(job: Job, flag: JobFlag, notInSection: Set<string>): boolean {
  if (flag === "nodesc") return !hasDescription(job);
  if (flag === "nosection") return notInSection.has(job.id);
  if (flag === "quick") return job.quickJobEligible === true;
  return true;
}

export type PageCounts = {
  active: number;
  parts: number;
  services: number;
  noDescription: number;
  notInSection: number;
  quickPicks: number;
  retired: number;
};

/** Numbers on the home tiles and pills: active jobs only, except Retired. */
export function pageCounts(data: JobsPayload): PageCounts {
  const active = data.jobs.filter((j) => j.status === "active");
  const nis = notInSectionIds(data);
  return {
    active: active.length,
    parts: active.filter((j) => j.isPart).length,
    services: active.filter((j) => !j.isPart).length,
    noDescription: active.filter((j) => !hasDescription(j)).length,
    notInSection: active.filter((j) => nis.has(j.id)).length,
    quickPicks: active.filter((j) => j.quickJobEligible === true).length,
    retired: data.jobs.length - active.length,
  };
}

/** "Engine › Air Intake & Induction" for a job in one of its home group's sections, else null. */
export function whereItSits(data: JobsPayload, job: Job): string | null {
  const groupName = data.groups.find((g) => g.id === job.homeGroupId)?.name ?? "";
  for (const sg of data.sectionGroups) {
    if (sg.groupId !== job.homeGroupId) continue;
    for (const s of sg.sections) if (s.jobIds.includes(job.id)) return `${groupName} › ${s.name}`;
  }
  return null;
}

export type GroupStats = {
  jobs: number;
  parts: number;
  services: number;
  sections: number;
  inSections: number;
  unsectioned: number;
  /** Active home jobs with a description (tile bar "38 of 51 described"). */
  described: number;
};

/** Counts for one group's tile: active home jobs, and how many sit in one of the group's own sections. */
export function groupStats(data: JobsPayload, groupId: string): GroupStats {
  const jobs = data.jobs.filter((j) => j.homeGroupId === groupId && j.status === "active");
  const sgs = data.sectionGroups.filter((sg) => sg.groupId === groupId);
  const inGroupSections = new Set(sgs.flatMap((sg) => sg.sections.flatMap((s) => s.jobIds)));
  const inSections = jobs.filter((j) => inGroupSections.has(j.id)).length;
  return {
    jobs: jobs.length,
    parts: jobs.filter((j) => j.isPart).length,
    services: jobs.filter((j) => !j.isPart).length,
    sections: sgs.reduce((n, sg) => n + sg.sections.length, 0),
    inSections,
    unsectioned: jobs.length - inSections,
    described: jobs.filter(hasDescription).length,
  };
}

/** Build one view per home group for the Jobs list (DM1). */
export function buildGroupViews(
  data: JobsPayload,
  opts: { status: "active" | "retired"; groupId: string | "all"; search: string; kind?: JobKind; flag?: JobFlag },
): GroupView[] {
  const jobsById = new Map(data.jobs.map((j) => [j.id, j]));
  const kind = opts.kind ?? "all";
  const flag = opts.flag ?? "none";
  const nis = flag === "nosection" ? notInSectionIds(data) : new Set<string>();
  const visible = (j: Job) =>
    j.status === opts.status && jobMatches(j, opts.search) && kindMatches(j, kind) && flagMatches(j, flag, nis);
  const filtering = Boolean(opts.search.trim()) || kind !== "all" || flag !== "none";

  return data.groups
    .filter((g) => opts.groupId === "all" || g.id === opts.groupId)
    .map((group) => {
      const homeJobs = data.jobs
        .filter((j) => j.homeGroupId === group.id && visible(j))
        .sort((a, b) => a.name.localeCompare(b.name));
      const sectionGroups = data.sectionGroups
        .filter((sg) => sg.groupId === group.id)
        .sort(bySortThenName)
        .map((sg) => ({
          ...sg,
          sections: [...(sg.sections ?? [])].sort(bySortThenName).map((s) => ({
            ...s,
            jobIds: s.jobIds ?? [],
            jobs: (s.jobIds ?? [])
              .map((id) => jobsById.get(id))
              .filter((j): j is Job => Boolean(j) && visible(j!)),
          })),
        }));
      const sectionedIds = new Set(sectionGroups.flatMap((sg) => sg.sections.flatMap((s) => s.jobIds)));
      const unsectioned = homeJobs.filter((j) => !sectionedIds.has(j.id));
      const sectionCount = sectionGroups.reduce((n, sg) => n + sg.sections.length, 0);
      return { group, homeJobs, sectionGroups, unsectioned, sectionCount };
    })
    .filter((v) => !filtering || v.homeJobs.length > 0 || v.sectionGroups.some((sg) => sg.sections.some((s) => s.jobs.length)));
}

/** "Listed in Engine · Air Intake & Induction" lines for a job shown outside its home group. */
export function listedIn(data: JobsPayload, jobId: string): Array<{ groupName: string; sectionName: string }> {
  const groupName = new Map(data.groups.map((g) => [g.id, g.name]));
  const out: Array<{ groupName: string; sectionName: string }> = [];
  const job = data.jobs.find((j) => j.id === jobId);
  for (const sg of data.sectionGroups) {
    if (job && sg.groupId === job.homeGroupId) continue;
    for (const s of sg.sections) {
      if (s.jobIds.includes(jobId)) out.push({ groupName: groupName.get(sg.groupId) ?? "", sectionName: s.name });
    }
  }
  return out;
}

/** Which section of a group already holds a job (once-per-group rule). */
export function sectionHoldingJob(sectionGroups: JobSectionGroup[], groupId: string, jobId: string): JobSection | null {
  for (const sg of sectionGroups) {
    if (sg.groupId !== groupId) continue;
    for (const s of sg.sections) if (s.jobIds.includes(jobId)) return s;
  }
  return null;
}

/** Sections a job sits in (any group) — for the retire dialog. */
export function sectionsOfJob(data: JobsPayload, jobId: string): JobSection[] {
  return data.sectionGroups.flatMap((sg) => sg.sections.filter((s) => s.jobIds.includes(jobId)));
}

/** Move an id up or down in a list; returns a new list (unchanged at the ends). */
export function moveId(ids: string[], id: string, dir: -1 | 1): string[] {
  const i = ids.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= ids.length) return ids;
  const next = [...ids];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

export type SectionSearch = {
  /** Hit section ids per section group; null when not searching. */
  hits: Map<string, Set<string>> | null;
  /** This group's active jobs that match but sit in none of its sections. */
  unplaced: Job[];
};

/**
 * Sections page search: a section is a hit when its name or description matches, its section group's name matches,
 * or a job in it matches (by name or other names). Also returns matching jobs of the group that are in no section.
 */
export function searchSections(sectionGroups: JobSectionGroup[], jobs: Job[], groupId: string, query: string): SectionSearch {
  const q = query.trim().toLowerCase();
  if (!q) return { hits: null, unplaced: [] };
  const byId = new Map(jobs.map((j) => [j.id, j]));
  const hits = new Map<string, Set<string>>();
  const placed = new Set<string>();
  for (const sg of sectionGroups) {
    if (sg.groupId !== groupId) continue;
    for (const s of sg.sections) {
      s.jobIds.forEach((id) => placed.add(id));
      const own = s.name.toLowerCase().includes(q) || (s.description ?? "").toLowerCase().includes(q) || sg.name.toLowerCase().includes(q);
      const jobHit = s.jobIds.some((id) => {
        const j = byId.get(id);
        return j ? jobMatches(j, q) : false;
      });
      if (own || jobHit) {
        if (!hits.has(sg.id)) hits.set(sg.id, new Set());
        hits.get(sg.id)!.add(s.id);
      }
    }
  }
  const unplaced = jobs
    .filter((j) => j.homeGroupId === groupId && j.status === "active" && !placed.has(j.id) && jobMatches(j, q))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { hits, unplaced };
}
