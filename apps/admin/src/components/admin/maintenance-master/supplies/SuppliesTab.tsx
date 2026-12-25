/**
 * Supplies — home, filters, On no job, Retired (Stitch docs/stitch/supplies-library-dominion Screens 1, 2, 7).
 * Content: docs/supplies-section-full-review.md §3 (S1–S17). Same colourful look as the Jobs library (jobsLook.tsx).
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { fetchJobs, restoreSupply, type Job, type JobsPayload, type Supply } from "../jobs/jobsApi";
import { BTN_GLASS, BTN_MAIN, CARD, HEAD, LIcon, Pill, SOFT, gradient, type World } from "../jobs/jobsLook";
import { LibraryCanvas } from "../manuals/library/libraryUi";
import { JobDrawer } from "../jobs/JobDrawer";
import { SupplyDrawer, type SupplyDrawerTab } from "./SupplyDrawer";
import { AddToJobDialog } from "./AddToJobDialog";
import {
  SUPPLY_FAMILIES,
  familyCards,
  familyOf,
  filterSupplies,
  isFamilyKey,
  jobsOfSupply,
  supplyStats,
  supplySymbol,
  usedOnCounts,
  type SupplyFamily,
  type SupplyFilter,
} from "./supplyModel";

type Props = {
  token: string;
  canWrite: boolean;
  onCountsChanged?: () => void;
  /** Page back arrow: clears search / filter first (same idea as Jobs). */
  registerBack?: (stepUp: (() => boolean) | null, down?: boolean) => void;
};

const HOW_KEY = "mm-supplies-how-dismissed";
/** Rows shown per family card before "Show all N" (Stitch Screen 1). */
const CARD_ROWS = 8;
const ROW_BTN =
  "inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-[12px] border border-[#5427e6]/20 bg-[#ffffff]/90 px-4 text-[13px] font-semibold text-[#5427e6] transition hover:bg-[#e5deff]/50 disabled:cursor-not-allowed disabled:opacity-50";
const ROW_MAIN =
  "inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-[12px] bg-gradient-to-r from-[#6d4aff] to-[#8127cf] px-4 text-[13px] font-semibold text-[#ffffff] shadow-[0_8px_20px_-6px_rgba(109,74,255,0.5)] transition hover:brightness-105 disabled:opacity-50";

export function SuppliesTab({ token, canWrite, onCountsChanged, registerBack }: Props) {
  const [data, setData] = useState<JobsPayload | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<SupplyFilter>("all");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [howOpen, setHowOpen] = useState(() => {
    try {
      return localStorage.getItem(HOW_KEY) !== "1";
    } catch {
      return true;
    }
  });
  const [drawer, setDrawer] = useState<{ supply: Supply | null; tab: SupplyDrawerTab } | null>(null);
  const [addTo, setAddTo] = useState<Supply | null>(null);
  const [jobOpen, setJobOpen] = useState<Job | null>(null);
  const [clash, setClash] = useState<{ id: string; message: string } | null>(null);
  const [restoring, setRestoring] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError("");
    try {
      setData(await fetchJobs(token));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Couldn't load supplies.");
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  // Back arrow: clear search / filter first, then leave Supplies.
  useEffect(() => {
    if (!registerBack) return;
    registerBack(() => {
      if (query.trim() || filter !== "all") {
        setQuery("");
        setFilter("all");
        return true;
      }
      return false;
    });
    return () => registerBack(null);
  }, [registerBack, query, filter]);

  const supplies = useMemo(() => data?.supplies ?? [], [data]);
  const used = useMemo(() => (data ? usedOnCounts(data) : new Map<string, number>()), [data]);
  const stats = useMemo(() => supplyStats(supplies, used), [supplies, used]);
  const rows = useMemo(() => filterSupplies(supplies, used, filter, query), [supplies, used, filter, query]);
  const cards = useMemo(() => familyCards(rows, used), [rows, used]);
  const unitById = useMemo(() => new Map((data?.units ?? []).map((u) => [u.id, u])), [data]);

  const refresh = () => {
    void load();
    onCountsChanged?.();
  };

  const restore = async (s: Supply) => {
    setRestoring(s.id);
    setClash(null);
    try {
      await restoreSupply(token, s.id);
      toast.success(`${s.name} restored`);
      refresh();
    } catch (e: unknown) {
      setClash({ id: s.id, message: e instanceof Error ? e.message : "Couldn't restore this supply." });
    } finally {
      setRestoring(null);
    }
  };

  const dismissHow = () => {
    setHowOpen(false);
    try {
      localStorage.setItem(HOW_KEY, "1");
    } catch {
      /* private mode: strip comes back next visit */
    }
  };

  const openEdit = (s: Supply, tab: SupplyDrawerTab = "details") => setDrawer({ supply: s, tab });
  const rowProps = (s: Supply) => ({
    supply: s,
    jobs: used.get(s.id) ?? 0,
    unit: s.unitCode,
    canWrite,
    onEdit: () => openEdit(s),
    onUsedOn: () => openEdit(s, "usedon"),
    onAddToJob: () => setAddTo(s),
  });

  const loading = !data && !error;

  return (
    <LibraryCanvas testId="supplies-tab">
      {/* Hero (Screen 1) */}
      <section className={`${CARD} relative flex flex-col items-start justify-between gap-8 overflow-hidden p-8 md:flex-row md:items-center`}>
        <div
          className="pointer-events-none absolute -right-16 -top-16 h-96 w-96 rounded-full opacity-25 blur-[80px]"
          style={{ background: "linear-gradient(135deg, #22d3ee 0%, #6d4aff 100%)" }}
        />
        <div className="relative z-10 max-w-xl">
          <h2 className={`${HEAD} text-[40px] font-extrabold leading-[48px] tracking-[-0.02em]`}>Supplies</h2>
          <p className={`mt-2 text-[17px] ${SOFT}`}>Cleaners, greases and fluids a mechanic may use on a job.</p>
          {canWrite ? (
            <button type="button" className={`${BTN_MAIN} mt-6 h-12 px-6`} disabled={!data} onClick={() => setDrawer({ supply: null, tab: "details" })}>
              <LIcon name="add" className="text-[20px]" />
              Add supply
            </button>
          ) : null}
        </div>
        <HeroArt />
      </section>

      {/* Four tiles */}
      {data ? (
        <section className="grid grid-cols-1 gap-6 sm:grid-cols-2 xl:grid-cols-4">
          <Tile world={{ from: "#6d4aff", to: "#8127cf", icon: "cleaning_services" }} hint={(() => { const n = SUPPLY_FAMILIES.filter((f) => stats.byFamily[f.key] > 0).length; return `In ${n} famil${n === 1 ? "y" : "ies"}`; })()} big={`${stats.active} active supplies`} />
          <Tile
            world={{ from: "#f59e0b", to: "#f97316", icon: "warning" }}
            hint="Mechanics never see these"
            big={`${stats.onNoJob} on no job`}
            amber={stats.onNoJob > 0}
            action={
              stats.onNoJob > 0 ? (
                <button type="button" className={`${ROW_BTN} min-h-[40px]`} onClick={() => setFilter("no_job")}>
                  Show them
                </button>
              ) : null
            }
          />
          <Tile
            world={{ from: "#f97316", to: "#fb923c", icon: "star" }}
            hint={stats.mostUsed ? `Most used · on ${stats.mostUsed.jobs} jobs` : "Most used"}
            big={stats.mostUsed?.name ?? "—"}
          />
          <Tile
            world={{ from: "#10b981", to: "#14b8a6", icon: "check_circle" }}
            hint="Supplies mechanics ticked while logging"
            big={`${stats.timesLogged} ${stats.timesLogged === 1 ? "time" : "times"} logged`}
          />
        </section>
      ) : null}

      {/* How supplies work */}
      {howOpen ? (
        <section className={`${CARD} flex flex-col items-start justify-between gap-4 rounded-[20px] px-6 py-4 lg:flex-row lg:items-center`}>
          <div className="flex flex-wrap items-center gap-3">
            <span className="mr-1 text-[14px] font-semibold text-[#5427e6]">How supplies work</span>
            <HowStep icon="science" tone="bg-[#e5deff] text-[#5427e6]">Supply — Brake Cleaner</HowStep>
            <LIcon name="arrow_forward" className="text-[18px] text-[#797588]" />
            <HowStep icon="build" tone="bg-[#a2eeff]/70 text-[#004e5a]">On a job's May need — Brake pads · Usually</HowStep>
            <LIcon name="arrow_forward" className="text-[18px] text-[#797588]" />
            <HowStep icon="visibility" tone="bg-[#ffdad2] text-[#a7391e]">Mechanic sees it while logging</HowStep>
            <LIcon name="arrow_forward" className="text-[18px] text-[#797588]" />
            <HowStep icon="task_alt" tone="bg-[#f0ebff] text-[#5427e6]">Saved in the service log</HowStep>
          </div>
          <button type="button" className={`${ROW_BTN} min-h-[40px]`} onClick={dismissHow}>
            Got it
          </button>
        </section>
      ) : null}

      {/* Search + pills */}
      <section className="flex flex-col gap-4">
        <div className="relative w-full">
          <LIcon name="search" className="pointer-events-none absolute left-4 top-1/2 z-10 -translate-y-1/2 text-[20px] text-[#797588]" />
          <input
            type="search"
            aria-label="Search supplies"
            placeholder="Search supplies…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className={`h-12 w-full rounded-[16px] border border-[#cac4d9] bg-[#ffffff]/90 pl-12 pr-4 text-[15px] text-[#1a1837] backdrop-blur-xl placeholder:text-[#797588] focus:outline-none focus:ring-2 focus:ring-[#6d4aff]/30`}
          />
        </div>
        {data ? (
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Show">
            <Chip on={filter === "all"} onClick={() => setFilter("all")}>
              All {stats.active}
            </Chip>
            {SUPPLY_FAMILIES.map((f) =>
              stats.byFamily[f.key] > 0 ? (
                <Chip key={f.key} on={filter === f.key} onClick={() => setFilter(f.key)}>
                  {f.short} {stats.byFamily[f.key]}
                </Chip>
              ) : null,
            )}
            <Chip on={filter === "no_job"} tone="amber" dot={filter === "no_job" ? undefined : "#f59e0b"} onClick={() => setFilter("no_job")}>
              On no job {stats.onNoJob}
            </Chip>
            <Chip on={filter === "retired"} tone="slate" onClick={() => setFilter("retired")}>
              Retired {stats.retired}
            </Chip>
          </div>
        ) : null}
      </section>

      {/* Body */}
      {error ? (
        <ErrorCard onRetry={() => void load()} message={error} />
      ) : loading ? (
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-2" aria-busy="true" aria-label="Loading supplies">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className={`${CARD} h-72 animate-pulse`} />
          ))}
        </section>
      ) : rows.length === 0 && query.trim() ? (
        <EmptySearch query={query} canWrite={canWrite} onClear={() => setQuery("")} onAdd={() => setDrawer({ supply: null, tab: "details" })} />
      ) : filter === "retired" ? (
        <>
          <div className="flex items-center gap-3 rounded-[16px] border border-[#fecdd3] bg-[#fff1f2]/80 px-5 py-3.5 text-[14px] text-[#9f1239]">
            <LIcon name="info" className="text-[20px]" />
            Restoring a supply puts it back on the May need lists it was on. Past service logs always keep it.
          </div>
          <section className={`${CARD} p-8`}>
            <h3 className={`${HEAD} mb-5 text-[24px] font-bold`}>
              {rows.length} retired {rows.length === 1 ? "supply" : "supplies"}
            </h3>
            {rows.length === 0 ? (
              <p className={`text-[15px] ${SOFT}`}>No retired supplies.</p>
            ) : (
              <ul className="space-y-3">
                {rows.map((s) => {
                  const was = data ? jobsOfSupply(data, s.id) : [];
                  return (
                    <li key={s.id} className="space-y-3">
                      <div
                        className="flex items-center justify-between gap-4 rounded-[20px] border border-[#c9c4d9]/30 bg-[#ffffff]/80 p-5"
                        data-testid={`supply-row-${s.code}`}
                      >
                        <div className="flex min-w-0 items-center gap-4">
                          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#f1f5f9] text-[#475569]">
                            <LIcon name={supplySymbol(s.iconKey)} className="text-[22px]" />
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-[17px] font-semibold">{s.name}</div>
                            <div className="mt-1 flex flex-wrap items-center gap-2">
                              <FamilyChip family={familyOf(s)} />
                              <Pill tone="plain">{s.unitCode}</Pill>
                              <Pill tone="plain">Retired</Pill>
                            </div>
                            <div className={`mt-1.5 text-[14px] ${SOFT}`}>
                              {was.length === 0
                                ? "Was on no job."
                                : `Was on ${was.length} job${was.length === 1 ? "" : "s"}: ${was.map((j) => j.name).join(", ")}`}
                            </div>
                          </div>
                        </div>
                        {canWrite ? (
                          <button
                            type="button"
                            className={BTN_GLASS}
                            disabled={restoring === s.id}
                            aria-label={`Restore ${s.name}`}
                            onClick={() => void restore(s)}
                          >
                            <LIcon name="history" className="text-[18px]" />
                            {restoring === s.id ? "Restoring…" : "Restore"}
                          </button>
                        ) : null}
                      </div>
                      {clash?.id === s.id ? (
                        <div role="alert" className="flex items-center justify-between gap-3 rounded-[16px] border border-[#fecdd3] bg-[#fff1f2] px-5 py-4">
                          <span className="flex items-center gap-3 text-[14px] font-medium text-[#9f1239]">
                            <LIcon name="error" className="text-[20px]" />
                            {clash.message}
                          </span>
                          <button
                            type="button"
                            aria-label="Dismiss notice"
                            onClick={() => setClash(null)}
                            className="flex h-11 w-11 items-center justify-center rounded-full text-[#9f1239] hover:bg-[#ffe4e6]"
                          >
                            <LIcon name="close" className="text-[20px]" />
                          </button>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      ) : filter === "no_job" ? (
        <section className={`${CARD} p-8 shadow-[0_20px_48px_-16px_rgba(245,158,11,0.35)]`}>
          <h3 className={`${HEAD} text-[24px] font-bold`}>
            {rows.length === 0
              ? "Every supply is on a job"
              : `${rows.length} ${rows.length === 1 ? "supply is" : "supplies are"} on no job`}
          </h3>
          <p className={`mt-1 text-[15px] ${SOFT}`}>
            {rows.length === 0
              ? "Mechanics can see every supply while logging."
              : "Mechanics never see these. Add each one to the jobs that use it, or retire it."}
          </p>
          <ul className="mt-6 divide-y divide-[#c9c4d9]/25">
            {rows.map((s) => (
              <SupplyRow key={s.id} {...rowProps(s)} showFamily />
            ))}
          </ul>
        </section>
      ) : (
        <section className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
          {cards.map(({ family, rows: famRows }) => {
            const all = expanded.has(family.key) || isFamilyKey(filter) || !!query.trim();
            const shown = all ? famRows : famRows.slice(0, CARD_ROWS);
            return (
              <div key={family.key} className={`${CARD} flex flex-col gap-5 p-7`} data-testid={`supply-family-${family.key}`}>
                <div className="flex items-center gap-3.5">
                  <span
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[#ffffff] shadow-md"
                    style={{ background: gradient({ from: family.from, to: family.to, icon: family.icon }) }}
                  >
                    <LIcon name={family.icon} fill className="text-[24px]" />
                  </span>
                  <div>
                    <h3 className={`${HEAD} text-[19px] font-bold`}>{family.label}</h3>
                    <p className={`text-[14px] ${SOFT}`}>
                      {famRows.length} {famRows.length === 1 ? "supply" : "supplies"}
                    </p>
                  </div>
                </div>
                <ul className="flex flex-col gap-2.5">
                  {shown.map((s) => (
                    <SupplyRow key={s.id} {...rowProps(s)} />
                  ))}
                </ul>
                {!all && famRows.length > CARD_ROWS ? (
                  <button
                    type="button"
                    className={`${ROW_BTN} w-full`}
                    onClick={() => setExpanded((prev) => new Set(prev).add(family.key))}
                  >
                    Show all {famRows.length}
                  </button>
                ) : null}
              </div>
            );
          })}
        </section>
      )}

      {drawer && data ? (
        <SupplyDrawer
          token={token}
          data={data}
          supply={drawer.supply}
          initialTab={drawer.tab}
          initialFamily={isFamilyKey(filter) ? filter : undefined}
          canWrite={canWrite}
          onClose={() => setDrawer(null)}
          onSaved={() => {
            setDrawer(null);
            refresh();
          }}
          onChanged={refresh}
          onRetired={(s, hidden) => {
            setDrawer(null);
            toast.success(
              hidden > 0 ? `${s.name} retired — hidden from May need on ${hidden} job${hidden === 1 ? "" : "s"}` : `${s.name} retired`,
            );
            refresh();
          }}
          onOpenJob={(job) => {
            setDrawer(null);
            setJobOpen(job);
          }}
          onAddToJob={(s) => setAddTo(s)}
        />
      ) : null}

      {addTo && data ? (
        <AddToJobDialog
          token={token}
          data={data}
          supply={addTo}
          unitLabel={unitById.get(addTo.unitId)}
          onClose={() => setAddTo(null)}
          onAdded={() => {
            setAddTo(null);
            refresh();
          }}
        />
      ) : null}

      {jobOpen && data ? (
        <JobDrawer
          token={token}
          data={data}
          mode="edit"
          job={jobOpen}
          canWrite={canWrite}
          onClose={() => setJobOpen(null)}
          onSaved={() => {
            setJobOpen(null);
            refresh();
          }}
          onOpenJob={(job) => setJobOpen(job)}
        />
      ) : null}
    </LibraryCanvas>
  );
}

function SupplyRow({
  supply: s,
  jobs,
  unit,
  canWrite,
  showFamily,
  onEdit,
  onUsedOn,
  onAddToJob,
}: {
  supply: Supply;
  jobs: number;
  unit: string;
  canWrite: boolean;
  showFamily?: boolean;
  onEdit: () => void;
  onUsedOn: () => void;
  onAddToJob: () => void;
}) {
  const fam = familyOf(s);
  return (
    <li
      className={
        showFamily
          ? "flex items-center justify-between gap-3 py-4"
          : "flex items-center justify-between gap-3 rounded-[16px] bg-[#ffffff]/60 px-4 py-3 transition hover:bg-[#f6f2ff]/80"
      }
      data-testid={`supply-row-${s.code}`}
    >
      <div className="flex min-w-0 items-center gap-3">
        <span
          className={`flex shrink-0 items-center justify-center rounded-full ${showFamily ? "h-12 w-12" : "h-9 w-9"}`}
          style={{ background: fam.tint, color: fam.ink }}
        >
          <LIcon name={supplySymbol(s.iconKey)} className={showFamily ? "text-[22px]" : "text-[18px]"} />
        </span>
        <div className="min-w-0">
          <div className={`truncate font-semibold ${showFamily ? "text-[17px]" : "text-[15px]"}`}>{s.name}</div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {showFamily ? <FamilyChip family={fam} /> : null}
            <Pill tone="plain">{unit}</Pill>
            {jobs > 0 ? (
              <button
                type="button"
                onClick={onUsedOn}
                aria-label={`${s.name} is on ${jobs} job${jobs === 1 ? "" : "s"}`}
                className="inline-flex items-center gap-1 rounded-full bg-[#e5deff] px-2.5 py-0.5 text-[12px] font-semibold leading-5 text-[#5427e6] transition hover:bg-[#d9cfff]"
              >
                <LIcon name="link" className="text-[13px]" />
                {jobs} {jobs === 1 ? "job" : "jobs"}
              </button>
            ) : (
              <span className="inline-flex items-center rounded-full bg-[#fff3d6] px-2.5 py-0.5 text-[12px] font-semibold leading-5 text-[#b45309]">
                On no job yet
              </span>
            )}
          </div>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <button type="button" className={ROW_BTN} onClick={onEdit} aria-label={`${canWrite ? "Edit" : "View"} ${s.name}`}>
          {canWrite ? "Edit" : "View"}
        </button>
        {jobs === 0 && canWrite ? (
          <button type="button" className={ROW_MAIN} onClick={onAddToJob} aria-label={`Add ${s.name} to a job`}>
            Add to a job
          </button>
        ) : null}
      </div>
    </li>
  );
}

export function FamilyChip({ family }: { family: SupplyFamily }) {
  return (
    <span
      className="inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12px] font-semibold leading-5"
      style={{ background: family.tint, color: family.ink }}
    >
      {family.label}
    </span>
  );
}

function Chip({
  on,
  tone = "violet",
  dot,
  onClick,
  children,
}: {
  on: boolean;
  tone?: "violet" | "amber" | "slate";
  dot?: string;
  onClick: () => void;
  children: ReactNode;
}) {
  const onCls =
    tone === "amber"
      ? "bg-[#f59e0b] text-[#ffffff] shadow-md shadow-[#f59e0b]/30"
      : tone === "slate"
        ? "bg-[#475569] text-[#ffffff] shadow-md"
        : "bg-gradient-to-r from-[#6d4aff] to-[#8127cf] text-[#ffffff] shadow-md shadow-[#5427e6]/20";
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-[13px] font-semibold transition active:scale-95 ${
        on ? onCls : "border border-[#ffffff]/70 bg-[#ffffff]/80 text-[#484556] backdrop-blur-md hover:text-[#1a1837]"
      }`}
    >
      {dot ? <span className="h-2 w-2 rounded-full" style={{ background: dot }} /> : null}
      {children}
    </button>
  );
}

function Tile({ world, hint, big, amber, action }: { world: World; hint: string; big: string; amber?: boolean; action?: ReactNode }) {
  return (
    <div className={`${CARD} flex flex-col justify-between gap-4 p-6 ${amber ? "shadow-[0_20px_44px_-14px_rgba(245,158,11,0.4)]" : ""}`}>
      <div className="flex items-center gap-3">
        <span
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#ffffff] shadow-md"
          style={{ background: gradient(world) }}
        >
          <LIcon name={world.icon} fill className="text-[22px]" />
        </span>
        <span className={`text-[13px] font-semibold ${SOFT}`}>{hint}</span>
      </div>
      <div className="flex items-center justify-between gap-2">
        <div className={`${HEAD} text-[24px] font-bold leading-8`}>{big}</div>
        {action}
      </div>
    </div>
  );
}

function HowStep({ icon, tone, children }: { icon: string; tone: string; children: ReactNode }) {
  return (
    <span className="flex items-center gap-2">
      <span className={`flex h-7 w-7 items-center justify-center rounded-full ${tone}`}>
        <LIcon name={icon} className="text-[16px]" />
      </span>
      <span className="text-[14px] font-medium">{children}</span>
    </span>
  );
}

/** Spray can, grease tub and oil drop standing together (stands in for Stitch's hero picture). */
function HeroArt() {
  const fam = (k: string) => SUPPLY_FAMILIES.find((f) => f.key === k)!;
  const can = fam("cleaner");
  const grease = fam("grease_lube");
  const oil = fam("fluid_oil");
  return (
    <div className="relative z-10 hidden h-44 w-64 shrink-0 items-end justify-center md:flex" aria-hidden>
      <span
        className="absolute left-4 top-6 flex h-24 w-24 -rotate-6 items-center justify-center rounded-[28px] text-[#ffffff] shadow-xl"
        style={{ background: gradient({ from: can.from, to: can.to, icon: "" }) }}
      >
        <LIcon name="cleaning_services" fill className="text-[44px]" />
      </span>
      <span
        className="absolute bottom-2 left-24 flex h-20 w-20 items-center justify-center rounded-[24px] text-[#ffffff] shadow-xl"
        style={{ background: gradient({ from: grease.from, to: grease.to, icon: "" }) }}
      >
        <LIcon name="oil_barrel" fill className="text-[38px]" />
      </span>
      <span
        className="absolute right-4 top-2 flex h-28 w-24 rotate-6 items-center justify-center rounded-[28px] text-[#ffffff] shadow-xl"
        style={{ background: gradient({ from: oil.from, to: oil.to, icon: "" }) }}
      >
        <LIcon name="water_drop" fill className="text-[46px]" />
      </span>
      <LIcon name="auto_awesome" fill className="absolute right-0 top-0 text-[28px] text-[#f59e0b]" />
    </div>
  );
}

function EmptySearch({ query, canWrite, onClear, onAdd }: { query: string; canWrite: boolean; onClear: () => void; onAdd: () => void }) {
  return (
    <section className={`${CARD} flex flex-col items-center gap-4 px-8 py-12 text-center`}>
      <span className="flex h-20 w-20 items-center justify-center rounded-[24px] bg-[#e5deff] text-[#5427e6]">
        <LIcon name="search_off" className="text-[36px]" />
      </span>
      <h3 className={`${HEAD} text-[22px] font-bold`}>No supply matches “{query.trim()}”</h3>
      <p className={`text-[15px] ${SOFT}`}>Check the spelling or add it as a new supply.</p>
      <div className="flex flex-wrap justify-center gap-3">
        <button type="button" className={BTN_GLASS} onClick={onClear}>
          Clear search
        </button>
        {canWrite ? (
          <button type="button" className={BTN_MAIN} onClick={onAdd}>
            <LIcon name="add" className="text-[18px]" />
            Add supply
          </button>
        ) : null}
      </div>
    </section>
  );
}

function ErrorCard({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <section role="alert" className={`${CARD} flex flex-col items-center gap-4 bg-[#fff1f2]/80 px-8 py-12 text-center`}>
      <span className="flex h-20 w-20 items-center justify-center rounded-[24px] bg-[#ffe4e6] text-[#e11d48]">
        <LIcon name="cloud_off" className="text-[36px]" />
      </span>
      <h3 className={`${HEAD} text-[22px] font-bold`}>Couldn't load supplies</h3>
      <p className={`text-[15px] ${SOFT}`}>{message || "Check your connection and try again."}</p>
      <button
        type="button"
        onClick={onRetry}
        className="inline-flex min-h-[44px] items-center justify-center rounded-2xl border border-[#fecdd3] bg-[#ffffff] px-5 text-[14px] font-semibold text-[#e11d48] hover:bg-[#fff1f2]"
      >
        Try again
      </button>
    </section>
  );
}
