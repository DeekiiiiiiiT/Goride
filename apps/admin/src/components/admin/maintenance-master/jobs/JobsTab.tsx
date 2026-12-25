/**
 * Dominion · Maintenance · Jobs. Look: docs/stitch/jobs-library-dominion screens 1–3 (home, one group, search /
 * empty / error). Content: docs/jobs-section-full-review.md §3. Behaviour kept: fetchJobs once, search on name /
 * code / op code, rows are <li> with a button named "Edit", may-need-pill-<code>, Restore for retired jobs.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { fetchJobs, restoreJob, type Job, type JobGroup, type JobsPayload } from "./jobsApi";
import {
  buildGroupViews,
  groupStats,
  listedIn,
  offeredWords,
  pageCounts,
  whereItSits,
  type GroupView,
  type JobFlag,
  type JobKind,
} from "./jobsModel";
import {
  BTN_GLASS,
  BTN_MAIN,
  BTN_ROW,
  Blob,
  CARD,
  Crumbs,
  FilterPill,
  HEAD,
  JobChips,
  JobDot,
  LIcon,
  Pill,
  ROW,
  SOFT,
  gradient,
  worldOf,
} from "./jobsLook";
import { LibraryCanvas } from "../manuals/library/libraryUi";
import { JobDrawer } from "./JobDrawer";
import { ManageSections } from "./ManageSections";
import { GroupFitsDrawer } from "./GroupFitsDrawer";
import { RetireJobDialog } from "./RetireJobDialog";
import { AddToSectionDialog } from "./AddToSectionDialog";
import { CompareDialog } from "./CompareDialog";

type Props = {
  token: string;
  canWrite: boolean;
  onCountsChanged?: () => void;
  /** The page's round Back arrow asks this first (same idea as Manuals): true = stepped up inside Jobs. */
  registerBack?: (stepUp: (() => boolean) | null, down?: boolean) => void;
};

type View = { kind: "home" } | { kind: "group"; groupId: string } | { kind: "sections"; groupId: string; from: "home" | "group" };
/** One filter pill at a time (Stitch screen 1): type, a to-do flag, or the retired jobs. */
type Filter = "all" | "part" | "service" | "nodesc" | "nosection" | "quick" | "retired";

const HOW_KEY = "dominion.jobs.howJobsWork.dismissed";

function filterParts(f: Filter): { kind: JobKind; flag: JobFlag; status: "active" | "retired" } {
  if (f === "part" || f === "service") return { kind: f, flag: "none", status: "active" };
  if (f === "nodesc" || f === "nosection" || f === "quick") return { kind: "all", flag: f, status: "active" };
  if (f === "retired") return { kind: "all", flag: "none", status: "retired" };
  return { kind: "all", flag: "none", status: "active" };
}

export function JobsTab({ token, canWrite, onCountsChanged, registerBack }: Props) {
  const [data, setData] = useState<JobsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [view, setView] = useState<View>({ kind: "home" });
  const [drawer, setDrawer] = useState<{ mode: "add"; groupId?: string } | { mode: "edit"; job: Job } | null>(null);
  const [retiring, setRetiring] = useState<Job | null>(null);
  const [fitsGroupId, setFitsGroupId] = useState<string | null>(null);
  const [placing, setPlacing] = useState<Job | null>(null);
  const [comparing, setComparing] = useState(false);
  const [howHidden, setHowHidden] = useState(() => {
    try {
      return window.localStorage.getItem(HOW_KEY) === "1";
    } catch {
      return false;
    }
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await fetchJobs(token));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Couldn't load jobs");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const go = useCallback((v: View) => {
    setView(v);
    setSearch("");
    setFilter("all");
    window.scrollTo({ top: 0 });
  }, []);

  // Back steps up: Manage sections → group page (or home) → Jobs home → leaves Jobs.
  useEffect(() => {
    if (!registerBack) return;
    registerBack(() => {
      if (view.kind === "sections") {
        go(view.from === "group" ? { kind: "group", groupId: view.groupId } : { kind: "home" });
        return true;
      }
      if (view.kind === "group") {
        go({ kind: "home" });
        return true;
      }
      if (search.trim() || filter !== "all") {
        setSearch("");
        setFilter("all");
        return true;
      }
      return false;
    }, view.kind !== "home");
    return () => registerBack(null);
  }, [registerBack, view, search, filter, go]);

  const groupsShown = useMemo(
    () =>
      (data?.groups ?? []).filter(
        (g) => data!.jobs.some((j) => j.homeGroupId === g.id) || data!.sectionGroups.some((sg) => sg.groupId === g.id),
      ),
    [data],
  );
  const groupName = useMemo(() => new Map((data?.groups ?? []).map((g) => [g.id, g.name])), [data]);
  const counts = useMemo(() => (data ? pageCounts(data) : null), [data]);

  const onRestore = async (job: Job) => {
    try {
      await restoreJob(token, job.id);
      toast.success(`${job.name} restored`);
      void load();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Couldn't restore");
    }
  };

  const rowActions: RowActions = {
    canWrite,
    onEdit: (job) => setDrawer({ mode: "edit", job }),
    onRestore: (job) => void onRestore(job),
    onPlace: (job) => setPlacing(job),
  };

  if (view.kind === "sections" && data) {
    return (
      <ManageSections
        key={view.groupId}
        token={token}
        canWrite={canWrite}
        data={data}
        groupId={view.groupId}
        onGroupChange={(groupId) => setView({ ...view, groupId })}
        onBack={() => go(view.from === "group" ? { kind: "group", groupId: view.groupId } : { kind: "home" })}
        onHome={() => go({ kind: "home" })}
        onChanged={load}
      />
    );
  }

  const firstSectionedGroup = groupsShown.find((g) => data?.sectionGroups.some((sg) => sg.groupId === g.id))?.id ?? groupsShown[0]?.id;
  const group = view.kind === "group" ? data?.groups.find((g) => g.id === view.groupId) ?? null : null;
  const searching = search.trim().length > 0;
  const fp = filterParts(filter);

  return (
    <LibraryCanvas testId="jobs-library">
      {/* Screens 1 / 3 header */}
      {view.kind === "home" ? (
        <HomeHero
          canWrite={canWrite}
          compact={searching || filter !== "all"}
          disabled={!data}
          onAdd={() => setDrawer({ mode: "add" })}
          onManage={() => firstSectionedGroup && go({ kind: "sections", groupId: firstSectionedGroup, from: "home" })}
        />
      ) : null}

      {/* Screen 2 header */}
      {group && data ? (
        <GroupHero
          group={group}
          data={data}
          canWrite={canWrite}
          onHome={() => go({ kind: "home" })}
          onAdd={() => setDrawer({ mode: "add", groupId: group.id })}
          onManage={() => go({ kind: "sections", groupId: group.id, from: "group" })}
          onFits={() => setFitsGroupId(group.id)}
        />
      ) : null}

      {loading && !data ? <Skeleton /> : null}
      {error ? <ErrorCard onRetry={() => void load()} /> : null}

      {data && counts && !error && view.kind === "home" && !searching && filter === "all" ? (
        <>
          <TodoTiles
            data={data}
            counts={counts}
            onWrite={() => setFilter("nodesc")}
            onCompare={() => setComparing(true)}
            onShowUnsectioned={() => setFilter("nosection")}
          />
          {!howHidden ? (
            <HowJobsWork
              onDone={() => {
                setHowHidden(true);
                try {
                  window.localStorage.setItem(HOW_KEY, "1");
                } catch {
                  /* private mode: just hide it */
                }
              }}
            />
          ) : null}
        </>
      ) : null}

      {data && counts && !error ? (
        <Toolbar
          search={search}
          onSearch={setSearch}
          filter={filter}
          onFilter={setFilter}
          counts={counts}
          showRetired
          showPills={!group}
        />
      ) : null}

      {data && !error && view.kind === "home" && !searching && filter === "all" ? (
        <section className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {groupsShown.map((g) => (
            <GroupTile key={g.id} group={g} data={data} onOpen={() => go({ kind: "group", groupId: g.id })} />
          ))}
        </section>
      ) : null}

      {data && !error && view.kind === "home" && (searching || filter !== "all") ? (
        <Results
          data={data}
          search={search}
          filter={filter}
          views={buildGroupViews(data, { status: fp.status, groupId: "all", search, kind: fp.kind, flag: fp.flag })}
          groupName={groupName}
          actions={rowActions}
          onOpenGroup={(id) => go({ kind: "group", groupId: id })}
          onClear={() => {
            setSearch("");
            setFilter("all");
          }}
        />
      ) : null}

      {data && !error && group ? (
        <GroupBody
          key={group.id}
          data={data}
          view={buildGroupViews(data, { status: "active", groupId: group.id, search, kind: fp.kind, flag: fp.flag })[0] ?? null}
          filtering={searching || filter !== "all"}
          groupName={groupName}
          actions={rowActions}
          onAddJobs={() => go({ kind: "sections", groupId: group.id, from: "group" })}
          onClear={() => {
            setSearch("");
            setFilter("all");
          }}
          search={search}
        />
      ) : null}

      {drawer && data ? (
        <JobDrawer
          token={token}
          data={data}
          mode={drawer.mode}
          job={drawer.mode === "edit" ? drawer.job : null}
          presetGroupId={drawer.mode === "add" ? drawer.groupId : undefined}
          canWrite={canWrite}
          onClose={() => setDrawer(null)}
          onSaved={() => {
            setDrawer(null);
            void load();
          }}
          onOpenJob={(job) => setDrawer({ mode: "edit", job })}
          onRetire={(job) => setRetiring(job)}
          onItemsChanged={() => {
            void load();
            onCountsChanged?.();
          }}
        />
      ) : null}

      {fitsGroupId && data && data.groups.find((g) => g.id === fitsGroupId) ? (
        <GroupFitsDrawer
          token={token}
          data={data}
          group={data.groups.find((g) => g.id === fitsGroupId)!}
          canWrite={canWrite}
          onClose={() => setFitsGroupId(null)}
          onSaved={() => {
            setFitsGroupId(null);
            void load();
          }}
        />
      ) : null}

      {retiring && data ? (
        <RetireJobDialog
          token={token}
          data={data}
          job={retiring}
          onClose={() => setRetiring(null)}
          onRetired={() => {
            setRetiring(null);
            setDrawer(null);
            void load();
            onCountsChanged?.();
          }}
        />
      ) : null}

      {placing && data ? (
        <AddToSectionDialog
          token={token}
          data={data}
          job={placing}
          onClose={() => setPlacing(null)}
          onAdded={() => {
            setPlacing(null);
            void load();
          }}
        />
      ) : null}

      {comparing && data ? (
        <CompareDialog
          token={token}
          data={data}
          canWrite={canWrite}
          onClose={() => setComparing(false)}
          onRetire={(job) => setRetiring(job)}
          onChanged={() => void load()}
        />
      ) : null}
    </LibraryCanvas>
  );
}

type RowActions = {
  canWrite: boolean;
  onEdit: (job: Job) => void;
  onRestore: (job: Job) => void;
  onPlace: (job: Job) => void;
};

/* ---------------------------------------------------------------- Screen 1 */

function HomeHero({ canWrite, compact, disabled, onAdd, onManage }: { canWrite: boolean; compact: boolean; disabled: boolean; onAdd: () => void; onManage: () => void }) {
  return (
    <section className={`${CARD} relative flex items-center justify-between gap-8 overflow-hidden ${compact ? "p-6" : "p-8"}`}>
      <div
        className="pointer-events-none absolute -right-16 -top-16 h-96 w-96 rounded-full blur-3xl"
        style={{ background: "radial-gradient(circle, rgba(168,85,247,0.24) 0%, rgba(244,63,94,0.16) 50%, rgba(255,255,255,0) 75%)" }}
      />
      <div className={`relative z-10 ${compact ? "flex w-full flex-wrap items-center justify-between gap-4" : "max-w-xl"}`}>
        <div>
          <h1 className={`${HEAD} text-[40px] font-extrabold leading-[48px] tracking-[-0.02em]`}>Jobs</h1>
          {!compact ? <p className={`mb-6 mt-2 text-[15px] ${SOFT}`}>Everything a mechanic can log on a car.</p> : null}
        </div>
        <div className={`flex items-center gap-3 ${compact ? "flex-row-reverse" : ""}`}>
          {canWrite ? (
            <button type="button" className={BTN_MAIN} onClick={onAdd} disabled={disabled}>
              <LIcon name="add" className="text-[20px]" />
              Add job
            </button>
          ) : null}
          <button type="button" className={BTN_GLASS} onClick={onManage} disabled={disabled}>
            <LIcon name="dashboard_customize" className="text-[20px]" />
            Manage sections
          </button>
        </div>
      </div>
      {!compact ? (
        <div className="relative z-10 hidden h-44 w-72 shrink-0 items-center justify-center md:flex" aria-hidden>
          <div className="absolute right-8 top-2 h-28 w-40 rotate-6 rounded-2xl opacity-90 shadow-lg" style={{ background: "linear-gradient(135deg,#22d3ee 0%,#3b82f6 100%)" }} />
          <div className="absolute right-14 top-6 h-28 w-40 -rotate-3 rounded-2xl opacity-95 shadow-lg" style={{ background: "linear-gradient(135deg,#fb923c 0%,#f43f5e 100%)" }} />
          <div className="relative flex h-32 w-44 flex-col items-center justify-center gap-2 rounded-2xl border border-[#ffffff]/60 shadow-xl" style={{ background: "linear-gradient(135deg,#6d4aff 0%,#a855f7 100%)" }}>
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#ffffff]/20 text-[#ffffff] backdrop-blur-md">
              <span className="material-symbols-outlined" style={{ fontSize: 32 }}>build</span>
            </div>
            <div className="h-2 w-20 rounded-full bg-[#ffffff]/40" />
          </div>
          <div className="absolute right-4 top-1 flex h-9 w-9 animate-pulse items-center justify-center rounded-full bg-[#ffffff] text-[#6d4aff] shadow-md">
            <LIcon name="auto_awesome" className="text-[20px]" />
          </div>
        </div>
      ) : null}
    </section>
  );
}

function TodoTiles({
  data,
  counts,
  onWrite,
  onCompare,
  onShowUnsectioned,
}: {
  data: JobsPayload;
  counts: ReturnType<typeof pageCounts>;
  onWrite: () => void;
  onCompare: () => void;
  onShowUnsectioned: () => void;
}) {
  const byId = new Map(data.jobs.map((j) => [j.id, j]));
  const firstPair = data.lookAlikes[0];
  const unsectionedGroups = data.groups.filter((g) => groupStats(data, g.id).sections > 0 && groupStats(data, g.id).unsectioned > 0);
  return (
    <section className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-4">
      <Tile icon="build" from="#6d4aff" to="#a855f7" title={`${counts.active} active jobs`} line={`${counts.parts} parts · ${counts.services} services`} />
      <Tile
        icon="edit_note"
        from="#eab308"
        to="#f97316"
        glow="rgba(234,179,8,0.22)"
        title={counts.noDescription ? `${counts.noDescription} have no description` : "Every job is described"}
        line={counts.noDescription ? "Mechanics see nothing when they tap ⓘ" : "Mechanics see a sentence when they tap ⓘ"}
        button={counts.noDescription ? { label: "Write them", onClick: onWrite } : undefined}
      />
      <Tile
        icon="filter_none"
        from="#f43f5e"
        to="#f97316"
        title={data.lookAlikes.length ? `${data.lookAlikes.length} look-alike pair${data.lookAlikes.length === 1 ? "" : "s"}` : "No look-alike jobs"}
        line={
          firstPair
            ? `e.g. ${byId.get(firstPair.aId)?.name ?? ""} and ${byId.get(firstPair.bId)?.name ?? ""}`
            : "No two jobs look like the same work"
        }
        button={data.lookAlikes.length ? { label: "Compare", onClick: onCompare } : undefined}
      />
      <Tile
        icon="folder_off"
        from="#0ea5e9"
        to="#6366f1"
        title={counts.notInSection ? `${counts.notInSection} not in a section` : "Every job is in a section"}
        line={
          counts.notInSection
            ? `They sit at the bottom of ${unsectionedGroups.map((g) => g.name).join(", ")} in the apps`
            : "Groups with sections have every job placed"
        }
        button={counts.notInSection ? { label: "Show them", onClick: onShowUnsectioned } : undefined}
      />
    </section>
  );
}

function Tile({
  icon,
  from,
  to,
  glow,
  title,
  line,
  button,
}: {
  icon: string;
  from: string;
  to: string;
  glow?: string;
  title: string;
  line: string;
  button?: { label: string; onClick: () => void };
}) {
  return (
    <div className={`${CARD} relative flex flex-col justify-between gap-4 overflow-hidden p-6`}>
      {glow ? <div className="pointer-events-none absolute -right-6 -top-6 h-28 w-28 rounded-full blur-2xl" style={{ background: glow }} /> : null}
      <div className="relative z-10 flex items-start justify-between gap-2">
        <Blob world={{ from, to, icon }} size={48} iconSize={24} />
        {button ? (
          <button
            type="button"
            onClick={button.onClick}
            className="min-h-[44px] rounded-full border border-[#c9c4d9]/60 bg-[#ffffff]/90 px-4 text-[12px] font-semibold text-[#1a1837] transition hover:bg-[#ffffff]"
          >
            {button.label}
          </button>
        ) : null}
      </div>
      <div className="relative z-10">
        <div className={`${HEAD} text-[22px] font-bold leading-[30px] tracking-[-0.01em]`}>{title}</div>
        <div className={`mt-1 text-[13px] ${SOFT}`}>{line}</div>
      </div>
    </div>
  );
}

function HowJobsWork({ onDone }: { onDone: () => void }) {
  const steps = [
    { icon: "category", from: "#6d4aff", to: "#a855f7", text: "Group — Engine" },
    { icon: "view_agenda", from: "#0ea5e9", to: "#6366f1", text: "Section — Air Intake & Induction" },
    { icon: "build_circle", from: "#10b981", to: "#0ea5e9", text: "Job — Throttle Body Cleaning" },
    { icon: "auto_awesome", from: "#f43f5e", to: "#f97316", text: "May need — cleaner, gasket" },
  ];
  return (
    <section className={`${CARD} flex flex-wrap items-center justify-between gap-4 px-6 py-4`} aria-label="How jobs work">
      <div className="flex flex-wrap items-center gap-3">
        {steps.map((s, i) => (
          <span key={s.text} className="flex items-center gap-3">
            {i > 0 ? <LIcon name="arrow_forward" className="text-[18px] text-[#797588]" /> : null}
            <span className="flex items-center gap-2.5">
              <Blob world={{ from: s.from, to: s.to, icon: s.icon }} size={32} iconSize={16} />
              <span className="text-[13px] font-semibold">{s.text}</span>
            </span>
          </span>
        ))}
      </div>
      <button
        type="button"
        onClick={onDone}
        className="min-h-[44px] rounded-full border border-[#c9c4d9]/60 bg-[#ffffff]/90 px-5 text-[13px] font-semibold transition hover:bg-[#ffffff] active:scale-95"
      >
        Got it
      </button>
    </section>
  );
}

function Toolbar({
  search,
  onSearch,
  filter,
  onFilter,
  counts,
  showRetired,
  showPills = true,
}: {
  search: string;
  onSearch: (s: string) => void;
  filter: Filter;
  onFilter: (f: Filter) => void;
  counts: ReturnType<typeof pageCounts>;
  showRetired: boolean;
  /** The group page has its section-group tabs instead of filter pills. */
  showPills?: boolean;
}) {
  const pills: Array<{ f: Filter; label: string; dot?: string; hide?: boolean }> = [
    { f: "all", label: `All ${counts.active}` },
    { f: "part", label: `Parts ${counts.parts}` },
    { f: "service", label: `Services ${counts.services}` },
    { f: "nodesc", label: `No description ${counts.noDescription}`, dot: "#eab308", hide: !counts.noDescription },
    { f: "nosection", label: `Not in a section ${counts.notInSection}`, hide: !counts.notInSection },
    { f: "quick", label: `Quick picks ${counts.quickPicks}` },
    { f: "retired", label: `Retired ${counts.retired}`, hide: !showRetired || !counts.retired },
  ];
  return (
    <section className="flex flex-wrap items-center justify-between gap-4">
      <div className="relative min-w-[280px] max-w-md flex-1">
        <LIcon name="search" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[20px] text-[#797588]" />
        <input
          type="search"
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          placeholder="Search jobs, codes…"
          aria-label="Search jobs"
          className="min-h-[48px] w-full rounded-[16px] border border-[#ffffff]/70 bg-[#ffffff]/80 py-3 pl-11 pr-12 text-[15px] backdrop-blur-xl placeholder:text-[#797588] focus:border-[#6d4aff] focus:outline-none focus:ring-2 focus:ring-[#6d4aff]/20"
        />
        {search ? (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => onSearch("")}
            className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-[#e9e5ff] text-[#484556] hover:bg-[#e3dfff]"
          >
            <LIcon name="close" className="text-[18px]" />
          </button>
        ) : null}
      </div>
      {showPills ? (
        <div className="flex flex-wrap items-center gap-2">
          {pills
            .filter((p) => !p.hide || filter === p.f)
            .map((p) => (
              <FilterPill key={p.f} on={filter === p.f} dot={p.dot} onClick={() => onFilter(p.f)}>
                {p.label}
              </FilterPill>
            ))}
        </div>
      ) : null}
    </section>
  );
}

function GroupTile({ group, data, onOpen }: { group: JobGroup; data: JobsPayload; onOpen: () => void }) {
  const w = worldOf(group);
  const s = groupStats(data, group.id);
  const pct = s.jobs ? Math.round((s.described / s.jobs) * 100) : 100;
  const missing = s.jobs - s.described;
  const hv = data.jobs.some((j) => j.homeGroupId === group.id && j.status === "active" && j.isHighVoltage);
  const limited = Boolean(group.fitsPowertrains || group.fitsFuels);
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Open ${group.name}`}
      className={`${CARD} group relative flex flex-col justify-between gap-5 overflow-hidden p-7 text-left transition hover:-translate-y-0.5 hover:shadow-[0_24px_48px_-16px_rgba(109,74,255,0.28)]`}
    >
      <div className="pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full blur-2xl" style={{ background: `${w.from}29` }} />
      <div className="relative z-10 flex w-full items-start justify-between">
        <div className="flex items-center gap-4">
          <Blob world={w} />
          <div>
            <h2 className={`${HEAD} text-[17px] font-bold leading-6`}>{group.name}</h2>
            <p className={`text-[13px] ${SOFT}`}>
              {s.jobs} job{s.jobs === 1 ? "" : "s"} · {s.sections ? `${s.sections} section${s.sections === 1 ? "" : "s"}` : "one list in the apps"}
            </p>
          </div>
        </div>
        <LIcon name="chevron_right" className="text-[#797588] group-hover:text-[#1a1837]" />
      </div>
      <div className="relative z-10 flex w-full flex-col gap-2">
        <div className={`flex justify-between text-[12px] font-semibold ${SOFT}`}>
          <span>
            {s.described} of {s.jobs} described
          </span>
          <span>{pct}%</span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#e9e5ff]">
          <div className="h-full rounded-full" style={{ width: `${pct}%`, background: gradient(w, 90) }} />
        </div>
      </div>
      <div className="relative z-10 flex flex-wrap gap-2">
        {limited ? <Pill tone="violet">Offered to: {offeredWords(group, "comma")}</Pill> : null}
        {hv ? <Pill tone="coral" icon="bolt">High-voltage</Pill> : null}
        {s.sections && s.unsectioned ? <Pill tone="aqua">{s.unsectioned} not in a section</Pill> : null}
        {missing > 0 ? <Pill tone="coral">{missing} need a description</Pill> : s.jobs ? <Pill tone="aqua">All described</Pill> : null}
      </div>
    </button>
  );
}

/* ---------------------------------------------------------------- Screen 3 */

function Results({
  data,
  search,
  filter,
  views,
  groupName,
  actions,
  onOpenGroup,
  onClear,
}: {
  data: JobsPayload;
  search: string;
  filter: Filter;
  views: GroupView[];
  groupName: Map<string, string>;
  actions: RowActions;
  onOpenGroup: (id: string) => void;
  onClear: () => void;
}) {
  // A job shows once, under its home group (search results list each job where it lives).
  const cards = views
    .map((v) => ({ v, jobs: v.homeJobs }))
    .filter((x) => x.jobs.length > 0);
  const total = cards.reduce((n, c) => n + c.jobs.length, 0);
  const q = search.trim();
  if (!total) return <EmptySearch q={q} onClear={onClear} />;
  return (
    <div className="space-y-6">
      {filter === "retired" ? (
        <div className="flex items-start gap-3 rounded-[20px] border border-[#eab308]/40 bg-[#fff3d6] p-4 text-[14px] text-[#7c4a03]">
          <LIcon name="info" className="text-[20px]" />
          Restore doesn&apos;t put a job back in sections or &apos;also do&apos; links — add them again.
        </div>
      ) : null}
      <p className={`px-2 text-[14px] ${SOFT}`}>
        {total} job{total === 1 ? "" : "s"} {q ? <>match &ldquo;{q}&rdquo;</> : "shown"}
      </p>
      {cards.map(({ v, jobs }) => (
        <section key={v.group.id} className={`${CARD} p-6 lg:p-8`}>
          <header className="mb-5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <Blob world={worldOf(v.group)} />
              <div>
                <h2 className={`${HEAD} text-[22px] font-bold leading-[30px]`}>{v.group.name}</h2>
                <p className={`text-[14px] ${SOFT}`}>
                  {jobs.length} job{jobs.length === 1 ? "" : "s"}
                </p>
              </div>
            </div>
            <button type="button" className={BTN_ROW} onClick={() => onOpenGroup(v.group.id)}>
              Open group
            </button>
          </header>
          <ul className="flex flex-col gap-3">
            {jobs.map((job) => (
              <JobRow key={job.id} job={job} data={data} actions={actions} showWhere />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function EmptySearch({ q, onClear }: { q: string; onClear: () => void }) {
  return (
    <div className={`${CARD} flex flex-col items-center p-10 text-center`}>
      <div className="relative mb-4 h-20 w-24" aria-hidden>
        <span className="absolute left-0 top-0 h-9 w-9 rounded-xl bg-[#e5deff]" />
        <span className="absolute left-11 top-0 h-9 w-9 rounded-xl bg-[#a2eeff]" />
        <span className="absolute left-0 top-11 h-9 w-9 rounded-xl bg-[#ffdad2]" />
        <span className="absolute left-10 top-9 flex h-11 w-11 items-center justify-center rounded-full bg-[#ffffff] text-[#5427e6] shadow-md">
          <LIcon name="search" className="text-[22px]" />
        </span>
      </div>
      <p className={`${HEAD} text-[22px] font-bold`}>{q ? <>No job matches &ldquo;{q}&rdquo;</> : "No jobs here"}</p>
      <p className={`mt-1 text-[15px] ${SOFT}`}>{q ? "Check the spelling, or choose another group." : "Choose another filter."}</p>
      <button type="button" className={`${BTN_GLASS} mt-5`} onClick={onClear}>
        {q ? "Clear search" : "Show all jobs"}
      </button>
    </div>
  );
}

function ErrorCard({ onRetry }: { onRetry: () => void }) {
  return (
    <div className={`${CARD} flex flex-col items-center p-10 text-center`} role="alert">
      <span className="mb-4 flex h-20 w-20 items-center justify-center rounded-full bg-[#ffdad2] text-[#f97316]">
        <span className="material-symbols-outlined" style={{ fontSize: 36 }}>cloud_off</span>
      </span>
      <p className={`${HEAD} text-[22px] font-bold`}>Couldn&apos;t load jobs</p>
      <p className={`mt-1 text-[15px] ${SOFT}`}>Check your connection and try again.</p>
      <button type="button" className={`${BTN_GLASS} mt-5`} onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

function Skeleton() {
  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3" aria-busy="true" aria-label="Loading jobs">
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <div key={i} className={`${CARD} animate-pulse p-7`}>
          <div className="flex items-center gap-4">
            <div className="h-14 w-14 rounded-full bg-[#e9e5ff]" />
            <div className="space-y-2">
              <div className="h-4 w-32 rounded-full bg-[#e9e5ff]" />
              <div className="h-3 w-24 rounded-full bg-[#f0ebff]" />
            </div>
          </div>
          <div className="mt-6 h-1.5 w-full rounded-full bg-[#f0ebff]" />
        </div>
      ))}
    </div>
  );
}

/* ---------------------------------------------------------------- Screen 2 */

function GroupHero({
  group,
  data,
  canWrite,
  onHome,
  onAdd,
  onManage,
  onFits,
}: {
  group: JobGroup;
  data: JobsPayload;
  canWrite: boolean;
  onHome: () => void;
  onAdd: () => void;
  onManage: () => void;
  onFits: () => void;
}) {
  const w = worldOf(group);
  const s = groupStats(data, group.id);
  return (
    <>
      <Crumbs parts={[{ label: "Jobs", onClick: onHome }, { label: group.name }]} />
      <section
        className="flex flex-wrap items-center justify-between gap-6 rounded-[24px] p-8 text-[#ffffff] shadow-[0_24px_48px_-16px_rgba(84,39,230,0.45)]"
        style={{ background: gradient(w) }}
      >
        <div className="flex items-start gap-5">
          <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border-2 border-[#ffffff]/60 bg-[#ffffff]/15 backdrop-blur-md">
            <span className="material-symbols-outlined" style={{ fontSize: 34, fontVariationSettings: "'FILL' 1" }}>{w.icon}</span>
          </span>
          <div className="flex flex-col gap-2">
            <h1 className={`${HEAD} text-[40px] font-extrabold leading-[48px] tracking-[-0.02em]`}>{group.name}</h1>
            <p className="text-[15px] text-[#ffffff]/90">
              {s.jobs} job{s.jobs === 1 ? "" : "s"}
              {s.sections ? ` · ${s.sections} section${s.sections === 1 ? "" : "s"}` : " · one list in the apps"} · {s.parts} part{s.parts === 1 ? "" : "s"},{" "}
              {s.services} service{s.services === 1 ? "" : "s"}
            </p>
            <div className="mt-1 inline-flex w-fit flex-wrap items-center gap-3 rounded-full border border-[#ffffff]/30 bg-[#ffffff]/15 py-1.5 pl-4 pr-1.5 backdrop-blur-md">
              <span className="text-[13px] font-semibold">Offered to: {offeredWords(group)}{offeredWords(group).endsWith("cars") ? "" : " cars"}</span>
              <button
                type="button"
                onClick={onFits}
                aria-label={`Change which cars get ${group.name} jobs`}
                className="min-h-[36px] rounded-full bg-[#ffffff] px-4 text-[12px] font-semibold text-[#5427e6] transition hover:bg-[#e5deff] active:scale-95"
              >
                Change
              </button>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onManage}
            className="min-h-[48px] rounded-[16px] border border-[#ffffff]/35 bg-[#ffffff]/15 px-5 text-[14px] font-semibold backdrop-blur-md transition hover:bg-[#ffffff]/25 active:scale-95"
          >
            Manage sections
          </button>
          {canWrite ? (
            <button
              type="button"
              onClick={onAdd}
              className="min-h-[48px] rounded-[16px] bg-[#ffffff] px-6 text-[14px] font-semibold text-[#5427e6] shadow-lg transition hover:bg-[#e5deff] active:scale-95"
            >
              + Add job
            </button>
          ) : null}
        </div>
      </section>
    </>
  );
}

const UNSECTIONED_TAB = "__not_in_a_section";

function GroupBody({
  data,
  view,
  filtering,
  groupName,
  actions,
  onAddJobs,
  onClear,
  search,
}: {
  data: JobsPayload;
  view: GroupView | null;
  filtering: boolean;
  groupName: Map<string, string>;
  actions: RowActions;
  onAddJobs: () => void;
  onClear: () => void;
  search: string;
}) {
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const [showAll, setShowAll] = useState(false);
  const [tab, setTab] = useState<string | null>(null);
  if (!view || (filtering && view.homeJobs.length === 0 && !view.sectionGroups.some((sg) => sg.sections.some((s) => s.jobs.length)))) {
    return <EmptySearch q={search.trim()} onClear={onClear} />;
  }
  const hasSections = view.sectionGroups.some((sg) => sg.sections.length > 0);
  const firstSgId = view.sectionGroups[0]?.id;
  // One tab per section group (plus "Not in a section"); searching or a filter pill shows every match at once.
  const tabbed = hasSections && !filtering;
  const tabs = tabbed
    ? [
        ...view.sectionGroups.filter((sg) => sg.sections.length > 0).map((sg) => ({ id: sg.id, label: sg.name, count: sg.sections.length, unit: "section" })),
        ...(view.unsectioned.length ? [{ id: UNSECTIONED_TAB, label: "Not in a section", count: view.unsectioned.length, unit: "job" }] : []),
      ]
    : [];
  const activeTab = tabs.some((t) => t.id === tab) ? tab : (tabs[0]?.id ?? null);
  const isOpen = (sectionId: string, sgId: string, hasJobs: boolean) => {
    if (filtering) return hasJobs;
    if (closed.has(sectionId)) return false;
    if (opened.has(sectionId)) return true;
    return tabbed || sgId === firstSgId;
  };
  const toggle = (id: string, open: boolean) => {
    const c = new Set(closed);
    const o = new Set(opened);
    if (open) {
      c.add(id);
      o.delete(id);
    } else {
      o.add(id);
      c.delete(id);
    }
    setClosed(c);
    setOpened(o);
  };
  const unsectioned = view.unsectioned;
  const shownUnsectioned = showAll || filtering || tabbed ? unsectioned : unsectioned.slice(0, 6);

  return (
    <div className="space-y-8">
      {tabbed && tabs.length > 1 ? (
        <div
          role="tablist"
          aria-label={`${view.group.name} section groups`}
          className="flex flex-wrap gap-2 rounded-[20px] border border-[#ffffff]/70 bg-[#ffffff]/70 p-2 shadow-[0_12px_32px_-16px_rgba(84,39,230,0.25)] backdrop-blur-xl"
        >
          {tabs.map((t) => {
            const on = t.id === activeTab;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setTab(t.id)}
                className={`flex min-h-[44px] items-center gap-2 rounded-[14px] px-4 text-[14px] font-semibold transition active:scale-95 ${
                  on ? "bg-[#6d4aff] text-[#ffffff] shadow-md" : "text-[#484556] hover:bg-[#f0ebff]"
                }`}
              >
                {t.id === UNSECTIONED_TAB ? (
                  <span aria-hidden className="material-symbols-outlined text-[18px]">inbox</span>
                ) : null}
                {t.label}
                <span className={`rounded-full px-2 py-0.5 text-[12px] ${on ? "bg-[#ffffff]/25" : "bg-[#e9e5ff] text-[#5427e6]"}`}>
                  {t.count}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}

      {view.sectionGroups.map((sg) => {
        if (tabbed && sg.id !== activeTab) return null;
        const sections = filtering ? sg.sections.filter((s) => s.jobs.length) : sg.sections;
        if (!sections.length) return null;
        return (
          <section key={sg.id} className="flex flex-col gap-4">
            <div className="flex items-baseline gap-3">
              <h2 className={`${HEAD} text-[22px] font-bold leading-[30px]`}>{sg.name}</h2>
              <span className={`text-[15px] ${SOFT}`}>
                {sg.sections.length} section{sg.sections.length === 1 ? "" : "s"}
              </span>
            </div>
            <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
              {sections.map((s) => {
                const open = isOpen(s.id, sg.id, s.jobs.length > 0);
                return (
                  <div key={s.id} className={`${CARD} flex flex-col gap-5 p-6`}>
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex items-start gap-3.5">
                        <Blob world={{ from: "#6d4aff", to: "#5427e6", icon: sectionIcon(s.iconKey) }} size={44} iconSize={22} fill />
                        <div className="flex flex-col gap-1">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <h3 className={`${HEAD} text-[17px] font-bold`}>{s.name}</h3>
                            <Pill tone="violet">
                              {s.jobs.length} job{s.jobs.length === 1 ? "" : "s"}
                            </Pill>
                          </div>
                          {s.description ? <p className={`text-[13px] ${SOFT}`}>{s.description}</p> : null}
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label={open ? `Collapse ${s.name}` : `Expand ${s.name}`}
                        aria-expanded={open}
                        onClick={() => toggle(s.id, open)}
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#f6f2ff] text-[#484556] transition hover:bg-[#f0ebff]"
                      >
                        <LIcon name={open ? "expand_less" : "expand_more"} className="text-[20px]" />
                      </button>
                    </div>
                    {open ? (
                      s.jobs.length ? (
                        <ul className="flex flex-col gap-2.5">
                          {s.jobs.map((job) => (
                            <JobRow
                              key={job.id}
                              job={job}
                              data={data}
                              actions={actions}
                              fromGroup={job.homeGroupId !== view.group.id ? groupName.get(job.homeGroupId) : undefined}
                            />
                          ))}
                        </ul>
                      ) : (
                        <div className="flex items-center justify-between gap-3 rounded-[16px] border border-dashed border-[#c9c4d9] p-4">
                          <span className={`text-[14px] ${SOFT}`}>No jobs in this section yet</span>
                          {actions.canWrite ? (
                            <button type="button" className={BTN_ROW} onClick={onAddJobs}>
                              <LIcon name="add" className="text-[18px]" />
                              Add jobs
                            </button>
                          ) : null}
                        </div>
                      )
                    ) : null}
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}

      {unsectioned.length > 0 && (!tabbed || activeTab === UNSECTIONED_TAB) ? (
        hasSections ? (
          <section
            className="flex flex-col gap-5 rounded-[24px] border border-[#a2eeff]/70 bg-[#ffffff]/80 p-6 shadow-[0_20px_48px_-16px_rgba(14,165,233,0.30)] backdrop-blur-xl"
            data-testid="not-in-a-section"
          >
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#a2eeff] text-[#004e5a]">
                  <LIcon name="inbox" fill className="text-[20px]" />
                </span>
                <h2 className={`${HEAD} text-[22px] font-bold leading-[30px]`}>
                  Not in a section yet · {unsectioned.length} job{unsectioned.length === 1 ? "" : "s"}
                </h2>
              </div>
              <p className={`pl-12 text-[15px] ${SOFT}`}>
                These show at the bottom of {view.group.name} in the apps. Put each one where a mechanic would look for it.
              </p>
            </div>
            <ul className="flex flex-col gap-2.5">
              {shownUnsectioned.map((job) => (
                <JobRow key={job.id} job={job} data={data} actions={actions} placeable />
              ))}
            </ul>
            {unsectioned.length > shownUnsectioned.length ? (
              <div className="flex items-center justify-between">
                <span className={`text-[13px] ${SOFT}`}>{unsectioned.length - shownUnsectioned.length} more</span>
                <button type="button" className={BTN_ROW} onClick={() => setShowAll(true)}>
                  Show all
                </button>
              </div>
            ) : null}
          </section>
        ) : (
          <section className={`${CARD} flex flex-col gap-5 p-6`}>
            <div className="flex items-center gap-3">
              <Blob world={worldOf(view.group)} size={44} iconSize={22} />
              <div>
                <h2 className={`${HEAD} text-[22px] font-bold leading-[30px]`}>
                  {unsectioned.length} job{unsectioned.length === 1 ? "" : "s"}
                </h2>
                <p className={`text-[14px] ${SOFT}`}>One list in the apps, A to Z.</p>
              </div>
            </div>
            <ul className="flex flex-col gap-2.5">
              {unsectioned.map((job) => (
                <JobRow key={job.id} job={job} data={data} actions={actions} />
              ))}
            </ul>
          </section>
        )
      ) : null}
    </div>
  );
}

function JobRow({
  job,
  data,
  actions,
  fromGroup,
  showWhere,
  placeable,
}: {
  job: Job;
  data: JobsPayload;
  actions: RowActions;
  fromGroup?: string;
  showWhere?: boolean;
  placeable?: boolean;
}) {
  const retired = job.status === "retired";
  const where = showWhere ? whereItSits(data, job) : null;
  // Shown inside the other group's section already ("From Filters"), so the "also listed" line would repeat it.
  const elsewhere = fromGroup ? [] : listedIn(data, job.id);
  const hasSections = data.sectionGroups.some((sg) => sg.groupId === job.homeGroupId && sg.sections.length > 0);
  return (
    <li className={ROW}>
      <div className="flex min-w-0 items-center gap-3">
        <JobDot iconKey={job.iconKey} tone={job.isPart ? "violet" : "aqua"} />
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`truncate text-[15px] font-semibold ${retired ? "line-through opacity-70" : ""}`}>{job.name}</span>
            {showWhere ? <JobChips job={job} fromGroup={fromGroup} /> : null}
            {showWhere && !where && hasSections && !retired ? <Pill tone="sky">Not in a section</Pill> : null}
          </div>
          {!showWhere ? <JobChips job={job} fromGroup={fromGroup} /> : null}
          {where ? (
            <span className={`flex items-center gap-1.5 text-[13px] ${SOFT}`}>
              <LIcon name="folder" className="text-[16px]" />
              {where}
            </span>
          ) : null}
          {elsewhere.length ? (
            <span className={`flex items-center gap-1.5 text-[12px] ${SOFT}`}>
              <LIcon name="info" className="text-[14px]" />
              Also listed in {elsewhere.map((w) => `${w.groupName} › ${w.sectionName}`).join(", ")}
            </span>
          ) : null}
        </div>
      </div>
      {actions.canWrite ? (
        <div className="flex shrink-0 items-center gap-2">
          {retired ? (
            <button type="button" className={BTN_ROW} onClick={() => actions.onRestore(job)}>
              <LIcon name="restore" className="text-[18px]" />
              Restore
            </button>
          ) : (
            <>
              {placeable ? (
                <button type="button" className={BTN_ROW} onClick={() => actions.onPlace(job)}>
                  Add to a section
                </button>
              ) : null}
              <button type="button" className={BTN_ROW} onClick={() => actions.onEdit(job)}>
                Edit
              </button>
            </>
          )}
        </div>
      ) : null}
    </li>
  );
}

export function sectionIcon(iconKey: string): string {
  const map: Record<string, string> = {
    wind: "air",
    droplet: "water_drop",
    spark: "bolt",
    belt: "cable",
    oil: "oil_barrel",
    thermometer: "thermometer",
    gears: "settings",
    wrench: "build",
    filter: "filter_alt",
    gauge: "speed",
  };
  return map[iconKey] ?? "category";
}
