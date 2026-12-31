/**
 * Pending catalog → Parts. Stitch (docs/stitch/pending-catalog-dominion-*-prompt.txt): screens 1, 3–6, 35–38.
 * Rows are research jobs for parts and specs, plus fleet requests that have no research job (answered by hand).
 * Never shows who asked, when, or how many (RE-23).
 */
import { ManualBadge } from "../vehicle-catalog/ManualBadge";
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { useAuth } from "../../auth/AuthContext";
import { dominionCan } from "@roam/auth-client/dominionPermissions";
import {
  researchApi,
  type ResearchJobListItem,
  type ResearchSummary,
} from "../../../services/researchEngineService";
import {
  fetchPartsBrowseNameMap,
  fetchVehicleCatalogBriefs,
  formatPartLabel,
  formatPartRequestExtras,
  formatVehicleHeadline,
  listPendingPartsQueue,
  type PendingPartsQueueGroup,
  type VehicleCatalogBrief,
} from "../../../services/pendingPartsCatalogService";
import { ResearchJobDrawer, type DrawerOutcome } from "./ResearchJobDrawer";
import { Blob, Btn, Chip, Empty, IconBtn, NoMatch, Pill, SearchBox, Sheet, makerColours } from "../parts-database/kit/pdbKit";
import {
  DIcon,
  PartsButton,
  ReCode,
  ReError,
  RePaused,
  ReStatePill,
  ReToast,
  pauseReasonText,
} from "./ReKit";
import {
  PARTS_FILTERS,
  carCodes,
  carLabel,
  carNameLines,
  filterForState,
  jobItemName,
  placeLabel,
  siteName,
  statePill,
  trustRouteLine,
  type PartsFilter,
  type StatePill,
} from "./researchModel";

const PAGE_SIZE = 25;

function carRowLines(car: Parameters<typeof carNameLines>[0]) {
  const c = carNameLines(car);
  return { carId: (car as { id?: string } | null)?.id ?? null, carName: c.name, carSub: c.sub, make: c.make };
}

type Row = {
  key: string;
  jobId: string | null;
  group: PendingPartsQueueGroup | null;
  filter: Exclude<PartsFilter, "all">;
  pill: StatePill;
  routeLine: string | null;
  car: string;
  carId: string | null;
  carName: string;
  carSub: string;
  make: string;
  codes: string;
  item: string;
  place: string | null;
  sites: string[];
  result: string | null;
  conflict: boolean;
};

/** Which rows to show: one car's, or every car but the ones with a job; and only the ones that need an answer. */
export type ResearchScope = { carId?: string; notCars?: ReadonlySet<string>; needsOnly?: boolean };
export const inScope = (scope: ResearchScope | undefined, carId: string | null, needs: boolean) =>
  !scope || ((!scope.carId || scope.carId === carId) && !(carId && scope.notCars?.has(carId)) && (!scope.needsOnly || needs));

export function ResearchPartsTab({ onCount, scope, onChanged }: { onCount?: (n: number) => void; scope?: ResearchScope; onChanged?: () => void }) {
  const { session, role } = useAuth();
  const token = session?.access_token ?? "";
  const [summary, setSummary] = useState<ResearchSummary | null>(null);
  const [jobs, setJobs] = useState<ResearchJobListItem[]>([]);
  const [groups, setGroups] = useState<PendingPartsQueueGroup[]>([]);
  const [cars, setCars] = useState<Map<string, VehicleCatalogBrief>>(new Map());
  const [partNames, setPartNames] = useState<Awaited<ReturnType<typeof fetchPartsBrowseNameMap>>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<PartsFilter>("all");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [showList, setShowList] = useState(false);
  const [open, setOpen] = useState<Row | null>(null);
  const [toastMsg, setToastMsg] = useState<DrawerOutcome | null>(null);
  const [resuming, setResuming] = useState(false);
  const [filterSheet, setFilterSheet] = useState(false);
  const [phoneShown, setPhoneShown] = useState(PAGE_SIZE);
  const searchRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const [s, j, q, names] = await Promise.all([
        researchApi.summary(token),
        researchApi.jobs(token, ["part", "spec"]),
        listPendingPartsQueue(token).catch(() => ({ items: [] as PendingPartsQueueGroup[], total: 0, weeklyTarget: 0 })),
        fetchPartsBrowseNameMap(token).catch(() => new Map()),
      ]);
      setSummary(s);
      setJobs(j);
      setGroups(q.items);
      setPartNames(names);
      const handIds = q.items.filter((g) => !g.researchJobId).map((g) => g.vehicleCatalogId || g.platformId).filter(Boolean) as string[];
      setCars(handIds.length ? await fetchVehicleCatalogBriefs(token, handIds) : new Map());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load the queue");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  // "/" focuses the search box (Stitch screen 1).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key === "/" && t && !["INPUT", "TEXTAREA"].includes(t.tagName)) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const allRows: Row[] = useMemo(() => {
    const groupByJob = new Map(groups.filter((g) => g.researchJobId).map((g) => [String(g.researchJobId), g]));
    const out: Row[] = jobs.map((j) => {
      // Answers teach Roam §5.4 (Stitch screen 7): a browser check carrying a question card shows "Needs you"; it still
      // counts as a browser check (card, chip and "N of 25").
      const pill = j.needsYou && !j.conflictOpen
        ? { label: "Needs you", tone: "amber" as const, icon: "help" }
        : statePill(j.state, j.conflictOpen, j.closedNote, j.trustRoute);
      return {
        key: j.jobId,
        jobId: j.jobId,
        group: groupByJob.get(j.jobId) ?? null,
        filter: j.conflictOpen && j.state !== "added" && j.state !== "auto_added" ? "needs_review" : filterForState(j.state, j.closedNote),
        pill,
        routeLine: j.state === "added" || j.state === "auto_added" ? trustRouteLine(j.trustRoute) : null,
        car: carLabel(j.car),
        ...carRowLines(j.car),
        codes: carCodes(j.car),
        item: jobItemName(j, j.partTypeId ? partNames.get(String(j.partTypeId))?.plainName : null),
        // A fleet request knows the exact place ("Front", "Before the catalyst"); the job keeps only front / rear.
        place: (groupByJob.get(j.jobId) ? formatPartRequestExtras(groupByJob.get(j.jobId)!).whereOnCar : null) ?? placeLabel(j.fitDescriptor),
        sites: j.siteDomains,
        result: j.resultPartNumber && j.resultPartNumber !== "—" ? j.resultPartNumber : null,
        conflict: j.conflictOpen,
      };
    });
    const jobIds = new Set(jobs.map((j) => j.jobId));
    for (const g of groups) {
      if (g.researchJobId && jobIds.has(String(g.researchJobId))) continue;
      if (g.status === "resolved" || g.status === "rejected") continue;
      const v = cars.get(String(g.vehicleCatalogId || g.platformId || ""));
      const part = formatPartLabel(g.componentId, null, partNames, null);
      out.push({
        key: `group:${g.groupId}`,
        jobId: null,
        group: g,
        filter: "needs_review",
        pill: { label: g.status === "in_progress" ? "Looking" : "Needs review", tone: g.status === "in_progress" ? "blue" : "amber" },
        routeLine: null,
        car: v ? formatVehicleHeadline(v).split(" · ")[0] : "Car not on file",
        ...carRowLines(v ?? null),
        codes: v ? carCodes(v) : "",
        item: part.title,
        place: formatPartRequestExtras(g).whereOnCar ?? placeLabel(g.fitDescriptor ?? g.side),
        sites: [],
        result: null,
        conflict: false,
      });
    }
    return out;
  }, [jobs, groups, cars, partNames]);
  const rows = useMemo(() => allRows.filter((r) => inScope(scope, r.carId, r.filter === "needs_review" || r.filter === "browser_check")), [allRows, scope]);

  const counts = useMemo(() => {
    const c = Object.fromEntries(PARTS_FILTERS.map((f) => [f.id, 0])) as Record<PartsFilter, number>;
    c.all = rows.length;
    for (const r of rows) c[r.filter] += 1;
    return c;
  }, [rows]);

  useEffect(() => {
    onCount?.(counts.needs_review + counts.browser_check);
  }, [counts, onCount]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (filter !== "all" && r.filter !== filter) return false;
      if (!needle) return true;
      return `${r.car} ${r.codes} ${r.item} ${r.place ?? ""} ${r.result ?? ""}`.toLowerCase().includes(needle);
    });
  }, [rows, filter, query]);

  useEffect(() => {
    setPage(0);
    setPhoneShown(PAGE_SIZE);
  }, [filter, query]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageRows = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  const needsYou = counts.needs_review + counts.browser_check;
  const caughtUp = !scope && !loading && !error && needsYou === 0 && !showList && filter === "all" && !query;

  async function resume() {
    setResuming(true);
    try {
      await researchApi.patchSettings(token, { paused: false });
      toast.success("Research resumed");
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't resume");
    } finally {
      setResuming(false);
    }
  }

  async function undo(jobId: string) {
    try {
      await researchApi.undo(token, jobId);
      setToastMsg(null);
      toast.success("Undone. It is back for review.");
      await load();
      onChanged?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't undo");
    }
  }

  if (loading && !summary) return <PartsLoading />;
  if (error && !summary) return <ReError title="Couldn't load the inbox" message={error} onRetry={() => void load()} />;

  const phoneRows = filtered.slice(0, phoneShown);

  return (
    <div className="flex flex-col gap-6" data-testid="research-parts-tab">
      {scope ? null : <SummaryCards summary={summary} />}

      {summary?.paused ? (
        <RePaused reason={pauseReasonText(summary.pausedReason, summary.autoResumeAt)} busy={resuming} onResume={dominionCan(role, "catalog.write") ? () => void resume() : undefined} />
      ) : null}

      {toastMsg ? (
        <ReToast onClose={() => setToastMsg(null)} onUndo={toastMsg.undoJobId ? () => void undo(toastMsg.undoJobId!) : undefined}>
          {toastMsg.message}
        </ReToast>
      ) : null}

      {caughtUp ? (
        <CaughtUp summary={summary} onSeeWaiting={() => { setShowList(true); setFilter("waiting"); }} />
      ) : (
        <>
          {/* Phone: search + filter button, then a sideways chip row (Stitch phone screen 1). */}
          <div className="flex items-center gap-3 md:hidden">
            <div className="min-w-0 flex-1">
              <SearchBox value={query} onChange={setQuery} placeholder="Search car or part" label="Search car or part" testId="parts-search-phone" />
            </div>
            <span className="relative">
              <IconBtn icon="tune" label="Filter" onClick={() => setFilterSheet(true)} />
              {filter !== "all" ? (
                <span className="pdb-num absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--pdb-primary)] px-1 text-[11px] text-[var(--pdb-on-primary)]">1</span>
              ) : null}
            </span>
          </div>

          <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:overflow-visible md:px-0" role="tablist" aria-label="Filter">
              {PARTS_FILTERS.filter((f) => !scope?.needsOnly || ["all", "needs_review", "browser_check"].includes(f.id)).map((f) => (
                <FilterChip key={f.id} on={filter === f.id} dot={f.dot} onClick={() => setFilter(f.id)} testId={`filter-${f.id}`}>
                  {f.label} <span className="pdb-num">{counts[f.id]}</span>
                </FilterChip>
              ))}
            </div>
            <label className="relative hidden w-full shrink-0 md:block lg:w-80">
              <span className="sr-only">Search car or part</span>
              <DIcon name="search" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[20px] text-[var(--pdb-faint)]" />
              <input
                ref={searchRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search car or part"
                data-testid="parts-search"
                className="h-12 w-full rounded-[16px] border-[1.5px] border-[var(--pdb-control)] bg-[var(--pdb-solid)] pl-12 pr-12 text-[15px] text-[var(--pdb-text)] placeholder:text-[var(--pdb-faint)] focus:border-[var(--pdb-primary)] focus:outline-none"
              />
              <span className="pdb-num pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rounded-[8px] border border-[var(--pdb-border)] bg-[var(--pdb-raised)] px-2 py-0.5 text-[12px] text-[var(--pdb-muted)]">/</span>
            </label>
          </div>

          {filtered.length === 0 ? (
            query.trim() ? (
              <NoMatch text={`Nothing matches “${query.trim()}”`} onClear={() => setQuery("")} />
            ) : (
              <Empty title="Nothing here." />
            )
          ) : (
            <>
              {/* Desktop list (Stitch screen 1). */}
              <div className="pdb-glass hidden flex-col gap-2 rounded-[24px] p-4 md:flex md:p-6" data-testid="parts-list">
                <div className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.8fr)_auto] gap-4 px-4 pb-2 text-[13px] font-semibold text-[var(--pdb-muted)]">
                  <span>Car</span>
                  <span>Part and place</span>
                  <span>Status</span>
                  <span>Part number</span>
                  <span className="w-[190px]" />
                </div>
                {pageRows.map((r) => (
                  <div
                    key={r.key}
                    data-testid="parts-row"
                    role="button"
                    tabIndex={0}
                    onClick={() => setOpen(r)}
                    onKeyDown={(e) => { if (e.key === "Enter") setOpen(r); }}
                    className="grid min-h-[72px] cursor-pointer grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.8fr)_auto] items-center gap-4 rounded-[16px] bg-[var(--pdb-solid)] px-4 py-3 transition hover:bg-[var(--pdb-raised)]"
                  >
                    <CarCell r={r} />
                    <div className="min-w-0">
                      <div className="truncate text-[15px] font-semibold text-[var(--pdb-text)]">{r.item}</div>
                      {r.place ? <div className="truncate text-[13px] text-[var(--pdb-muted)]">{r.place}</div> : null}
                    </div>
                    <StatusCell r={r} />
                    <div className="min-w-0">{r.result ? <ReCode strong>{r.result}</ReCode> : null}</div>
                    <div className="flex w-[190px] justify-end [&_button]:whitespace-nowrap">
                      <RowAction row={r} onOpen={() => setOpen(r)} />
                    </div>
                  </div>
                ))}
                <div className="flex flex-wrap items-center justify-between gap-3 px-2 pt-3">
                  <span className="text-[13px] text-[var(--pdb-muted)]" data-testid="parts-showing">
                    Showing {filtered.length ? page * PAGE_SIZE + 1 : 0}–{page * PAGE_SIZE + pageRows.length} of {filtered.length}
                  </span>
                  {pageCount > 1 ? (
                    <div className="flex items-center gap-2">
                      <PartsButton variant="secondary" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
                        Previous
                      </PartsButton>
                      {pageWindow(page, pageCount).map((i) => (
                        <PartsButton key={i} variant={i === page ? "primary" : "secondary"} onClick={() => setPage(i)} aria-current={i === page ? "page" : undefined}>
                          {i + 1}
                        </PartsButton>
                      ))}
                      <PartsButton variant="secondary" disabled={page >= pageCount - 1} onClick={() => setPage((p) => p + 1)}>
                        Next
                      </PartsButton>
                    </div>
                  ) : null}
                </div>
              </div>

              {/* Phone: one card per row, "Show more" instead of pages (Stitch phone screen 1). */}
              <div className="flex flex-col gap-3 md:hidden" data-testid="parts-cards">
                {phoneRows.map((r) => (
                  <div
                    key={r.key}
                    data-testid="parts-card"
                    role="button"
                    tabIndex={0}
                    onClick={() => setOpen(r)}
                    onKeyDown={(e) => { if (e.key === "Enter") setOpen(r); }}
                    className="pdb-glass flex cursor-pointer flex-col gap-3 rounded-[24px] p-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <CarCell r={r} stacked />
                      </div>
                      <ReStatePill pill={r.pill} />
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <div className="text-[16px] font-semibold text-[var(--pdb-text)]">
                        {r.item} {r.place ? <span className="text-[13px] font-normal text-[var(--pdb-muted)]">{r.place}</span> : null}
                      </div>
                      {!r.result && r.filter !== "needs_review" && r.filter !== "browser_check" && !r.conflict ? <RowAction row={r} onOpen={() => setOpen(r)} /> : null}
                    </div>
                    <ProvedLines r={r} />
                    {r.result || r.filter === "needs_review" || r.filter === "browser_check" || r.conflict ? (
                      <div className="flex items-center justify-between gap-3">
                        <span>{r.result ? <ReCode>{r.result}</ReCode> : null}</span>
                        <RowAction row={r} onOpen={() => setOpen(r)} />
                      </div>
                    ) : null}
                  </div>
                ))}
                <p className="text-center text-[13px] text-[var(--pdb-muted)]">
                  Showing 1–{phoneRows.length} of {filtered.length}
                </p>
                {phoneRows.length < filtered.length ? (
                  <PartsButton variant="secondary" className="w-full" onClick={() => setPhoneShown((n) => n + PAGE_SIZE)} data-testid="parts-show-more">
                    Show more
                  </PartsButton>
                ) : null}
              </div>
            </>
          )}
        </>
      )}

      {filterSheet ? (
        <Sheet
          label="Filter"
          onClose={() => setFilterSheet(false)}
          testId="parts-filter-sheet"
          footer={
            <>
              <Btn onClick={() => { setFilter("all"); setFilterSheet(false); }}>Clear</Btn>
              <Btn kind="primary" className="flex-1" onClick={() => setFilterSheet(false)}>
                Show {counts[filter]}
              </Btn>
            </>
          }
        >
          <h2 className="pdb-head mb-4 text-[22px] font-bold">Filter</h2>
          <p className="mb-3 text-[13px] font-semibold text-[var(--pdb-muted)]">Status</p>
          <div className="flex flex-wrap gap-2">
            {PARTS_FILTERS.filter((f) => !scope?.needsOnly || ["all", "needs_review", "browser_check"].includes(f.id)).map((f) => (
              <Pill key={f.id} on={filter === f.id} onClick={() => setFilter(f.id)} testId={`sheet-filter-${f.id}`}>
                {f.label} <span className="pdb-num">{counts[f.id]}</span>
              </Pill>
            ))}
          </div>
        </Sheet>
      ) : null}

      {open ? (
        <ResearchJobDrawer
          token={token}
          jobId={open.jobId}
          group={open.group}
          fallbackTitle={open.item}
          fallbackCar={open.car}
          browserChecks={summary ? { open: summary.browserCheckOpen, max: summary.browserCheckMax } : null}
          onClose={() => setOpen(null)}
          onChanged={(o) => {
            if (o) setToastMsg(o.message.startsWith("Added") && open.jobId ? { ...o, undoJobId: open.jobId } : o);
            void load();
            onChanged?.();
          }}
        />
      ) : null}
    </div>
  );
}

/** Page numbers around the current page (at most 5). */
function pageWindow(page: number, count: number): number[] {
  const start = Math.max(0, Math.min(page - 2, count - 5));
  return Array.from({ length: Math.min(5, count) }, (_, i) => start + i);
}

function makerDot(make: string): string {
  const [a, b] = makerColours(make || "other");
  return `linear-gradient(135deg, ${a}, ${b})`;
}

function CarCell({ r, stacked }: { r: Row; stacked?: boolean }) {
  return (
    <div className="flex min-w-0 items-start gap-3">
      <span className="mt-1.5 h-3 w-3 shrink-0 rounded-full" style={{ background: makerDot(r.make) }} aria-hidden />
      <div className="min-w-0">
        {stacked ? (
          <>
            <div className="text-[15px] font-semibold text-[var(--pdb-text)]">{r.carName}</div>
            {r.carSub ? <div className="text-[14px] text-[var(--pdb-text)]">{r.carSub}</div> : null}
          </>
        ) : (
          <div className="truncate text-[15px] font-semibold text-[var(--pdb-text)]" title={[r.carName, r.carSub].filter(Boolean).join(" · ")}>
            {r.carName}
            {r.carSub ? <span className="font-normal text-[var(--pdb-muted)]"> · {r.carSub}</span> : null}
          </div>
        )}
        {r.codes ? <div className="truncate text-[13px] text-[var(--pdb-faint)]">{r.codes}</div> : null}
        <ManualBadge carId={r.carId} />
      </div>
    </div>
  );
}

/** PC-4: how it was proved and where Roam read it, only when real. */
function ProvedLines({ r }: { r: Row }) {
  if (!r.routeLine && r.sites.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px]">
      {r.routeLine ? (
        <span className="inline-flex items-center gap-1 font-medium text-[var(--pdb-ok)]" data-testid="row-route-line">
          <DIcon name="done_all" className="text-[13px]" />
          {r.routeLine}
        </span>
      ) : null}
      {r.sites.length ? (
        <span className="text-[var(--pdb-muted)]" data-testid="row-read-on">
          Read on {r.sites.slice(0, 3).map((d) => siteName(d)).join(", ")}
        </span>
      ) : null}
    </div>
  );
}

function StatusCell({ r }: { r: Row }) {
  return (
    <div className="flex min-w-0 flex-col items-start gap-1">
      <ReStatePill pill={r.pill} testId="row-state" />
      <ProvedLines r={r} />
    </div>
  );
}

function FilterChip({ on, dot, onClick, children, testId }: { on: boolean; dot?: "amber" | "blue" | "pulse"; onClick: () => void; children: ReactNode; testId?: string }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={on}
      data-testid={testId}
      onClick={onClick}
      className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4 text-[13px] font-semibold transition ${
        on
          ? "bg-gradient-to-r from-[#6d4aff] via-[#5427e6] to-[#8127cf] text-[#ffffff] shadow-[var(--pdb-shadow-raised)]"
          : "border border-[var(--pdb-border)] bg-[var(--pdb-solid)] text-[var(--pdb-text)] hover:bg-[var(--pdb-raised)]"
      }`}
    >
      {dot && !on ? (
        <span className={`h-2 w-2 rounded-full ${dot === "amber" ? "bg-[#f59e0b]" : dot === "blue" ? "bg-[var(--pdb-info)]" : "animate-pulse bg-[var(--pdb-accent)]"}`} />
      ) : null}
      {children}
    </button>
  );
}

function RowAction({ row, onOpen }: { row: Row; onOpen: () => void }) {
  const stop = (e: MouseEvent) => {
    e.stopPropagation();
    onOpen();
  };
  if (row.conflict) {
    return (
      <PartsButton variant="secondary" onClick={stop}>
        Choose
      </PartsButton>
    );
  }
  if (row.filter === "needs_review") {
    return (
      <PartsButton variant="primary" onClick={stop} data-testid="row-review">
        Review
      </PartsButton>
    );
  }
  if (row.filter === "browser_check") {
    return (
      <PartsButton variant="secondary" onClick={stop} data-testid="row-open-browser-check">
        Open browser check
      </PartsButton>
    );
  }
  return (
    <PartsButton variant="icon" aria-label="Open" onClick={stop} data-testid="row-open">
      <DIcon name="chevron_right" className="text-[20px]" />
    </PartsButton>
  );
}

function CountCard({
  title,
  from,
  to,
  icon,
  value,
  sub,
  pulse,
  testId,
}: {
  title: string;
  from: string;
  to: string;
  icon: string;
  value: ReactNode;
  sub?: ReactNode;
  pulse?: boolean;
  testId: string;
}) {
  return (
    <div className="pdb-glass flex min-w-[160px] shrink-0 flex-col gap-3 rounded-[24px] p-4 md:min-w-0 md:p-6" data-testid={testId}>
      <Blob from={from} to={to} icon={icon} size={44} />
      <div>
        <div className="text-[13px] text-[var(--pdb-muted)] md:text-[14px]">{title}</div>
        <div className="pdb-head pdb-num text-[32px] font-extrabold leading-tight text-[var(--pdb-text)] md:text-[40px]">{value}</div>
        {sub ? (
          <div className="mt-1 flex items-center gap-1.5 text-[13px] text-[var(--pdb-muted)]">
            {pulse ? <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-[var(--pdb-accent)]" /> : null}
            <span className="min-w-0">{sub}</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function SummaryCards({ summary }: { summary: ResearchSummary | null }) {
  const s = summary;
  const max = s?.browserCheckMax ?? 25;
  return (
    <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1 md:mx-0 md:grid md:grid-cols-4 md:gap-4 md:overflow-visible md:px-0">
      <CountCard title="Needs review" from="#f59e0b" to="#f43f5e" icon="priority_high" value={s?.needsReview ?? 0} testId="card-needs-review" />
      {/* PC-1: the limit only stops Roam opening new checks; answers and saved pages can open more, so show the real count. */}
      <CountCard
        title="Browser checks"
        from="#3b82f6"
        to="#8b5cf6"
        icon="web_asset"
        value={`${(s?.browserCheckOpen ?? 0).toLocaleString("en-GB")} open`}
        sub={`Roam opens new ones only below ${max}`}
        testId="card-browser-checks"
      />
      <CountCard
        title="Researching now"
        from="#6d4aff"
        to="#a855f7"
        icon="search"
        value={s?.researching ?? 0}
        sub={s?.researchingCar ?? null}
        pulse={Boolean(s?.researchingCar)}
        testId="card-researching"
      />
      <CountCard
        title="Added this week"
        from="#14b8a6"
        to="#22c55e"
        icon="check"
        value={s?.addedThisWeek ?? 0}
        sub={s && s.addedAutoThisWeek > 0 ? `${s.addedAutoThisWeek} on their own` : null}
        testId="card-added-week"
      />
    </div>
  );
}

function PartsLoading() {
  return (
    <div className="flex flex-col gap-6" data-testid="research-loading" aria-busy aria-label="Loading">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={`pdb-skel h-[150px] rounded-[24px] ${i > 1 ? "hidden md:block" : ""}`} />
        ))}
      </div>
      <div className="flex gap-2">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="pdb-skel h-11 w-28 rounded-full" />
        ))}
      </div>
      <div className="flex flex-col gap-3">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="pdb-skel h-[72px] rounded-[16px]" />
        ))}
      </div>
    </div>
  );
}

/** Screen 4: nothing waiting for the owner. The strip counts come from the fill plan, never from Fleet demand. */
function CaughtUp({ summary, onSeeWaiting }: { summary: ResearchSummary | null; onSeeWaiting: () => void }) {
  const plan = summary?.fillPlan ?? { cars: 0, ready: 0, inProgress: 0, waiting: 0 };
  const pct = (n: number) => (plan.cars ? `${(n / plan.cars) * 100}%` : "0%");
  return (
    <div className="pdb-glass flex flex-col items-center rounded-[24px] px-6 py-12 text-center md:px-8 md:py-14" data-testid="all-caught-up">
      <div className="relative mb-6">
        <div className="flex h-24 w-24 items-center justify-center rounded-full bg-[var(--pdb-tint)]">
          <DIcon name="inventory_2" className="text-[44px] text-[var(--pdb-accent)]" />
        </div>
        <div className="absolute -bottom-1 -right-1 flex h-8 w-8 items-center justify-center rounded-full bg-[var(--pdb-ok)] text-[#ffffff] shadow-sm">
          <DIcon name="check" filled className="text-[18px]" />
        </div>
      </div>
      <h2 className="pdb-head mb-6 text-[28px] font-extrabold text-[var(--pdb-text)]">You&apos;re all caught up</h2>
      {plan.cars > 0 ? (
        <div className="mb-8 flex w-full max-w-xl flex-col gap-3 rounded-[16px] bg-[var(--pdb-raised)] p-4" data-testid="fill-strip">
          <span className="text-[15px] font-semibold text-[var(--pdb-text)]">Cars being filled first: {plan.cars}</span>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Chip tone="ok">Fully ready {plan.ready}</Chip>
            <Chip tone="violet">In progress {plan.inProgress}</Chip>
            <Chip tone="slate">Waiting {plan.waiting}</Chip>
          </div>
          <div className="flex h-2 w-full overflow-hidden rounded-full bg-[var(--pdb-border)]">
            <div className="h-full bg-[var(--pdb-ok)]" style={{ width: pct(plan.ready) }} />
            <div className="h-full bg-[var(--pdb-primary)]" style={{ width: pct(plan.inProgress) }} />
            <div className="h-full bg-[var(--pdb-slate-bg)]" style={{ width: pct(plan.waiting) }} />
          </div>
        </div>
      ) : null}
      <PartsButton variant="secondary" onClick={onSeeWaiting} data-testid="see-whats-waiting" className="w-full md:w-auto">
        See what&apos;s waiting
      </PartsButton>
    </div>
  );
}
