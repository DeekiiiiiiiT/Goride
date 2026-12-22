// Stations (plan §5.2, §5.4). Look: the owner's Stitch "Fuel control room", desktop screens 7 + 15, phone 7, 8 + 18.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { dominionCan } from "@roam/auth-client/dominionPermissions";
import { AlertCircle, Check, ChevronLeft, ChevronRight, ListChecks, Plus, Search, SlidersHorizontal, Upload, X } from "lucide-react";
import { FuelTabs } from "../fuel-kit/FuelTabs";
import { FuelBoard, FuelPage, ListSkeleton, LoadError, Meter, MoreMenu, NoMatch, OfflineBar, SheetLayer, Toast, useOnline } from "../fuel-kit/FuelKit";
import { AddStation } from "./AddStation";
import { DataFixes, type FixQueue } from "./DataFixes";
import { StationSheet } from "./StationSheet";
import { exportStationsCsv, importStations, type ImportCheck, type StationFilters, type StationListRow } from "./stationRegisterApi";
import { relativeTime } from "./stationFormat";
import { useStationList, useStationMutations } from "./useStationList";

type Tab = "all" | "fixes";
const QUEUES: FixQueue[] = ["duplicates", "names", "pins", "parish", "brand"];
const PAGE_SIZE = 50;
const EMPTY: StationFilters = { q: "", status: "", pcode: "", brand: "", pin: "", source: "", issue: "", sort: "issue_count", dir: "desc", page: 1 };

const STATUS_CHOICES = [
  { v: "", l: "All" },
  { v: "verified", l: "Verified" },
  { v: "pending", l: "Pending" },
  { v: "duplicate", l: "Duplicate" },
  { v: "closed", l: "Closed" },
  { v: "not_a_station", l: "Not a station" },
];
const PIN_CHOICES = [
  { v: "", l: "All" },
  { v: "confirmed", l: "Checked" },
  { v: "unchecked", l: "Not checked" },
  { v: "offset", l: "Moved" },
];
const ISSUE_CHOICES = [
  { v: "", l: "All" },
  { v: "duplicate", l: "Duplicates" },
  { v: "company_name", l: "Registry name" },
  { v: "no_brand", l: "No brand" },
  { v: "parish_mismatch", l: "Parish mismatch" },
  { v: "pin_unchecked", l: "Pin not checked" },
  { v: "needs_fixing", l: "Needs fixing" },
  { v: "live_price", l: "Live price" },
];
const SOURCE_CHOICES = [
  { v: "", l: "All sources" },
  { v: "fleet", l: "Roam Fleet" },
  { v: "plug", l: "Roam Plug" },
  { v: "manual", l: "Added by Roam" },
  { v: "import", l: "Imported" },
];
const STATUS_WORD: Record<string, string> = { verified: "Verified", pending: "Pending", duplicate: "Duplicate", closed: "Closed", not_a_station: "Not a station", learnt: "Learnt", rejected: "Rejected", anomaly: "Anomaly" };
const PIN_WORD: Record<string, string> = { confirmed: "Checked", unchecked: "Not checked", offset: "Moved" };
const SORTABLE: Record<string, string> = { name: "Station", brand_name: "Brand", parish_name: "Parish", status: "Status", pin_state: "Pin", price_e10_87: "Live 87 price", updated_at: "Updated" };

function readUrl() {
  const q = new URLSearchParams(window.location.search);
  const queue = q.get("queue") as FixQueue | null;
  return {
    tab: (q.get("tab") === "fixes" ? "fixes" : "all") as Tab,
    queue: queue && QUEUES.includes(queue) ? queue : ("duplicates" as FixQueue),
    station: q.get("station"),
    filters: {
      ...EMPTY,
      q: q.get("q") || "",
      status: q.get("status") || "",
      pcode: q.get("pcode") || "",
      brand: q.get("brand") || "",
      pin: q.get("pin") || "",
      source: q.get("source") || "",
      issue: q.get("issue") || "",
      sort: q.get("sort") || "issue_count",
      dir: (q.get("dir") === "asc" ? "asc" : "desc") as "asc" | "desc",
      page: Math.max(1, Number(q.get("p")) || 1),
    },
  };
}

function writeUrl(s: { tab: Tab; queue: FixQueue; station: string | null; filters: StationFilters }) {
  const url = new URL(window.location.href);
  const q = url.searchParams;
  const set = (k: string, v: string | null | undefined) => (v ? q.set(k, v) : q.delete(k));
  q.set("page", "fuel-stations");
  const f = s.filters;
  set("q", f.q);
  set("status", f.status);
  set("pcode", f.pcode);
  set("brand", f.brand);
  set("pin", f.pin);
  set("source", f.source);
  set("issue", f.issue);
  set("sort", f.sort === "issue_count" ? null : f.sort);
  set("dir", f.dir === "desc" ? null : f.dir);
  set("p", f.page > 1 ? String(f.page) : null);
  set("tab", s.tab === "fixes" ? "fixes" : null);
  set("queue", s.tab === "fixes" ? s.queue : null);
  set("station", s.station);
  if (!s.station) q.delete("sheet");
  window.history.replaceState(window.history.state, "", `${url.pathname}?${q.toString()}`);
}

/** Opens another page with its address filled in, so Back returns here. */
function openPage(page: string, params: Record<string, string> | undefined, onNavigate?: (page: string) => void) {
  const url = new URL(window.location.href);
  const next = new URLSearchParams({ page });
  for (const [k, v] of Object.entries(params || {})) if (v) next.set(k, v);
  window.history.pushState({ page }, "", `${url.pathname}?${next.toString()}`);
  onNavigate?.(page);
}

const fillDay = new Intl.DateTimeFormat("en-JM", { timeZone: "America/Jamaica", weekday: "short", day: "numeric", month: "short" });
function lastFill(iso: string | null) {
  if (!iso) return "";
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00Z` : iso);
  return Number.isNaN(d.getTime()) ? "" : fillDay.format(d).replace(",", "");
}
const jmd = (n: number | null) => (n == null ? null : `J$${Number(n).toFixed(2)}`);

function issueChips(r: StationListRow) {
  const out: string[] = [];
  if (r.possible_duplicate) out.push("Possible duplicate");
  if (r.company_style_name) out.push("Registry name");
  if (r.no_brand) out.push("No brand");
  if (r.parish_text_mismatch) out.push("Parish mismatch");
  if (r.pin_unchecked) out.push("Pin not checked");
  return out;
}

export function StationsPage({ role, onNavigate }: { role: string | null | undefined; onNavigate?: (page: string) => void }) {
  const start = useMemo(readUrl, []);
  const [tab, setTab] = useState<Tab>(start.tab);
  const [queue, setQueue] = useState<FixQueue>(start.queue);
  const [filters, setFilters] = useState<StationFilters>(start.filters);
  const [search, setSearch] = useState(start.filters.q);
  const [station, setStation] = useState<string | null>(start.station);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const [result, setResult] = useState<{ verified: number; blocked: { id: string; name: string; why: string }[] } | null>(null);
  const [sheet, setSheet] = useState<null | "filters" | "brand" | "keep" | "add" | "import">(null);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const online = useOnline();
  const client = useQueryClient();

  const canEdit = dominionCan(role, "stations.edit");
  const canVerify = dominionCan(role, "stations.verify");
  const canImport = dominionCan(role, "fuel.settings");

  const list = useStationList(filters);
  const mutations = useStationMutations();
  const d = list.data;
  const rows = d?.rows ?? [];
  const pages = d ? Math.max(1, Math.ceil(d.total / PAGE_SIZE)) : 1;
  const s = d?.summary;
  const fixCount = s ? s.issues.duplicate + s.issues.company_name + s.issues.pin_unchecked + s.issues.parish_mismatch + s.issues.no_brand : 0;

  useEffect(() => writeUrl({ tab, queue, station, filters }), [tab, queue, station, filters]);
  // Typing waits a moment before it searches, so each key isn't a new request.
  useEffect(() => {
    if (search === filters.q) return;
    const t = setTimeout(() => setFilters((f) => ({ ...f, q: search.trim(), page: 1 })), 300);
    return () => clearTimeout(t);
  }, [search, filters.q]);
  // An old ?p= past the end lands on the last real page.
  useEffect(() => {
    if (d && !list.isPlaceholderData && filters.page > pages) setFilters((f) => ({ ...f, page: pages }));
  }, [d, list.isPlaceholderData, filters.page, pages]);

  const update = (patch: Partial<StationFilters>) => setFilters((f) => ({ ...f, ...patch, page: patch.page ?? 1 }));
  const reset = () => {
    setSearch("");
    setFilters(EMPTY);
  };
  const activeCount = ["status", "pcode", "brand", "pin", "source", "issue"].filter((k) => filters[k as keyof StationFilters]).length;
  const done = useCallback(
    (message: string) => {
      setToast(message);
      void client.invalidateQueries({ queryKey: ["station-register"] });
      void client.invalidateQueries({ queryKey: ["fuel-overview"] });
    },
    [client],
  );
  const stopSelecting = () => {
    setSelecting(false);
    setSelected([]);
    setResult(null);
  };
  const toggle = (id: string) => setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  async function runBulk(action: string, extra?: Record<string, unknown>) {
    if (!reason.trim()) {
      setToast("Write a reason first.");
      return;
    }
    setBusy(true);
    try {
      const names = new Map(rows.map((r) => [r.id, r.name]));
      const answer = (await mutations.bulk.mutateAsync({ action, ids: selected, reason: reason.trim(), extra })) as { blocked?: string[]; why?: Record<string, string[] | string> };
      if (action === "verify") {
        const blocked = (answer.blocked ?? []).map((id) => {
          const w = answer.why?.[id];
          return { id, name: names.get(id) ?? id, why: Array.isArray(w) ? w.map((x) => `${x} missing`).join(", ") : String(w ?? "Not ready") };
        });
        setResult({ verified: selected.length - blocked.length, blocked });
        setSelected(blocked.map((b) => b.id));
      } else {
        done(action === "duplicate_of" ? "Merged." : action === "set_brand" ? "Brand set." : action === "pin_confirmed" ? "Pins marked checked." : "Saved.");
        stopSelecting();
      }
      void client.invalidateQueries({ queryKey: ["fuel-overview"] });
    } catch (e) {
      setToast(e instanceof Error ? e.message : "Couldn't save. Nothing was changed.");
    } finally {
      setBusy(false);
      setSheet(null);
    }
  }

  async function exportCsv(only?: StationListRow[]) {
    try {
      let blob: Blob;
      if (only) {
        const head = ["name", "brand", "parish", "status", "pin", "live 87 price", "fills"];
        const cell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
        const lines = only.map((r) => [r.name, r.brand_name, r.parish_name, STATUS_WORD[r.status] ?? r.status, PIN_WORD[r.pin_state] ?? r.pin_state, r.price_e10_87, r.fill_count].map(cell).join(","));
        blob = new Blob([[head.join(","), ...lines].join("\n")], { type: "text/csv" });
      } else {
        blob = await exportStationsCsv(filters);
      }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = only ? "stations-selected.csv" : "stations.csv";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (e) {
      setToast(e instanceof Error ? e.message : "Couldn't export. Nothing was changed.");
    }
  }

  const tiles = (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-5 md:gap-4">
      {[
        { label: "All", value: s?.total, on: !filters.status && !filters.issue, pick: () => update({ status: "", issue: "" }), colour: "#94a3b8" },
        { label: "Verified", value: s?.verified, on: filters.status === "verified", pick: () => update({ status: "verified", issue: "" }), colour: "#2dd4bf" },
        { label: "Pending", value: s?.pending, on: filters.status === "pending", pick: () => update({ status: "pending", issue: "" }), colour: "#fb923c" },
        { label: "Live price", value: s?.priced, on: filters.issue === "live_price", pick: () => update({ status: "", issue: "live_price" }), colour: "#5eead4" },
        { label: "Need fixing", value: s?.needs_fixing, on: filters.issue === "needs_fixing", pick: () => update({ status: "", issue: "needs_fixing" }), colour: "#fda4af" },
      ].map((t) => (
        <div key={t.label} className={`fd-tile${t.label === "Need fixing" ? " max-md:col-span-2" : ""}`} data-on={t.on || undefined}>
          <Meter label={t.label} value={t.value == null ? "—" : String(t.value)} fill={s && t.value != null ? t.value / Math.max(1, s.total) : 0} colour={t.colour} onClick={t.pick} />
        </div>
      ))}
    </div>
  );

  return (
    <FuelPage wide>
      {!online ? <OfflineBar updatedAt={list.dataUpdatedAt} onRetry={() => void list.refetch()} /> : null}
      <FuelBoard
        crumbs={[{ label: "Fuel", page: "fuel-home" }, { label: "Stations" }]}
        title="Stations"
        onNavigate={onNavigate}
        actions={
          <>
            {canEdit ? (
              <button type="button" className="fd-btn fd-btn-primary max-md:hidden" onClick={() => setSheet("add")}>
                <Plus size={18} /> Add station
              </button>
            ) : null}
            <MoreMenu
              onBoard
              items={[
                { label: "Export CSV", onPick: () => void exportCsv() },
                { label: "Import stations", onPick: () => setSheet("import"), hidden: !canImport },
              ]}
            />
          </>
        }
      >
        {tiles}
      </FuelBoard>
      <FuelTabs current="fuel-stations" onNavigate={onNavigate} />

      <div className="fd-subtabs" role="tablist" aria-label="Stations views">
        <button type="button" role="tab" aria-selected={tab === "all"} className="fd-subtab" onClick={() => setTab("all")}>
          All stations
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "fixes"}
          className="fd-subtab"
          onClick={() => {
            stopSelecting();
            setTab("fixes");
          }}
        >
          Data fixes {fixCount ? <span className="fd-subtab-n">{fixCount}</span> : null}
        </button>
      </div>

      {tab === "fixes" ? (
        <DataFixes queue={queue} onQueue={setQueue} canEdit={canEdit} brands={d?.brands ?? []} onOpenStation={setStation} onDone={done} />
      ) : (
        <>
          <section className="fd-card fd-panel !p-4 md:!p-5 space-y-3 relative z-20" aria-label="Search and filters">
            <div className="flex items-center gap-2">
              <label className="fd-search flex-1">
                <Search size={20} aria-hidden />
                <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, brand, address or plus code" aria-label="Search stations" />
                {search ? (
                  <button type="button" className="fd-icon-btn !h-9 !w-9" aria-label="Clear search" onClick={() => setSearch("")}>
                    <X size={16} />
                  </button>
                ) : null}
              </label>
              <button type="button" className="fd-icon-btn md:hidden relative" aria-label="Filters" onClick={() => setSheet("filters")}>
                <SlidersHorizontal size={20} />
                {activeCount ? <span className="fd-dot-n">{activeCount}</span> : null}
              </button>
              <div className="md:hidden">
                <MoreMenu
                  items={[
                    { label: selecting ? "Stop selecting" : "Select", onPick: () => (selecting ? stopSelecting() : setSelecting(true)), hidden: !canEdit },
                    { label: "Export CSV", onPick: () => void exportCsv() },
                    { label: "Import stations", onPick: () => setSheet("import"), hidden: !canImport },
                  ]}
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 max-md:hidden">
              <PillSelect label="Status" value={filters.status} choices={STATUS_CHOICES} onPick={(v) => update({ status: v })} />
              <PillSelect label="Parish" value={filters.pcode} choices={[{ v: "", l: "All" }, ...(d?.parishes ?? []).map((p) => ({ v: p.pcode, l: p.name }))]} onPick={(v) => update({ pcode: v })} />
              <PillSelect label="Brand" value={filters.brand} choices={[{ v: "", l: "All" }, { v: "none", l: "No brand" }, ...(d?.brands ?? []).map((b) => ({ v: b.id, l: b.name }))]} onPick={(v) => update({ brand: v })} />
              <PillSelect label="Pin" value={filters.pin} choices={PIN_CHOICES} onPick={(v) => update({ pin: v })} />
              <PillSelect label="Source" value={filters.source} choices={[{ v: "", l: "All" }, ...SOURCE_CHOICES.slice(1)]} onPick={(v) => update({ source: v })} />
              <PillSelect label="Issue" value={filters.issue} choices={ISSUE_CHOICES} onPick={(v) => update({ issue: v })} />
              <button type="button" className="fd-btn fd-btn-secondary" onClick={reset} disabled={!activeCount && !filters.q}>
                Reset
              </button>
              <span className="flex-1" />
              {canEdit ? (
                <button type="button" className="fd-chip" aria-pressed={selecting} onClick={() => (selecting ? stopSelecting() : setSelecting(true))}>
                  <ListChecks size={18} /> {selecting ? "Stop selecting" : "Select"}
                </button>
              ) : null}
            </div>
          </section>

          {list.isError && !d ? (
            <LoadError what="stations" onRetry={() => void list.refetch()} busy={list.isFetching} />
          ) : !d ? (
            <ListSkeleton label="Loading stations" rows={6} />
          ) : rows.length === 0 ? (
            <NoMatch onReset={reset} />
          ) : (
            <section className="fd-card fd-panel !p-3 md:!p-5" aria-label="Stations">
              {list.isError ? (
                <p role="alert" className="mb-3 text-sm font-semibold" style={{ color: "var(--fd-danger)" }}>
                  Couldn't refresh. Showing the last list.
                </p>
              ) : null}
              <div className="fd-st-head max-lg:hidden" data-select={selecting || undefined}>
                {selecting ? (
                  <input
                    type="checkbox"
                    aria-label="Select every station on this page"
                    checked={rows.every((r) => selected.includes(r.id))}
                    onChange={(e) => setSelected((cur) => (e.target.checked ? [...new Set([...cur, ...rows.map((r) => r.id)])] : cur.filter((id) => !rows.some((r) => r.id === id))))}
                  />
                ) : (
                  <span />
                )}
                {(["name", "brand_name", "parish_name", "status", "pin_state", "price_e10_87"] as const).map((k) => (
                  <SortHead key={k} k={k} filters={filters} onSort={(sort, dir) => update({ sort, dir })} />
                ))}
                <span>Fills</span>
                <span>Issues</span>
                <SortHead k="updated_at" filters={filters} onSort={(sort, dir) => update({ sort, dir })} />
                <span />
              </div>
              <ul className="space-y-2.5">
                {rows.map((r) => (
                  <StationRow
                    key={r.id}
                    r={r}
                    selecting={selecting}
                    on={selected.includes(r.id)}
                    onToggle={() => toggle(r.id)}
                    onOpen={() => (selecting ? toggle(r.id) : setStation(r.id))}
                  />
                ))}
              </ul>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <span className="text-sm fd-muted">
                  Showing {(filters.page - 1) * PAGE_SIZE + 1}–{(filters.page - 1) * PAGE_SIZE + rows.length} of {d.total}
                </span>
                <div className="flex gap-2">
                  <button type="button" className="fd-btn fd-btn-secondary" disabled={filters.page <= 1} onClick={() => update({ page: filters.page - 1 })}>
                    <ChevronLeft size={18} /> Previous
                  </button>
                  <button type="button" className="fd-btn fd-btn-secondary" disabled={filters.page >= pages} onClick={() => update({ page: filters.page + 1 })}>
                    Next <ChevronRight size={18} />
                  </button>
                </div>
              </div>
            </section>
          )}

          {result ? (
            <section className="fd-card fd-panel" aria-label="Verify result" role="status">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <h2 className="flex-1 text-xl font-bold">Verify result</h2>
                <span className="fd-pill fd-pill-verified">{result.verified} verified</span>
                {result.blocked.length ? <span className="fd-pill fd-pill-blocked">{result.blocked.length} blocked</span> : null}
              </div>
              {result.blocked.length ? (
                <ul className="divide-y" style={{ borderColor: "var(--fd-border)" }}>
                  {result.blocked.map((b) => (
                    <li key={b.id} className="flex items-start gap-3 py-2.5">
                      <AlertCircle size={18} className="mt-0.5 shrink-0" style={{ color: "var(--fd-danger)" }} aria-hidden />
                      <button type="button" className="text-left hover:underline" onClick={() => setStation(b.id)}>
                        {b.name} · {b.why}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="fd-muted">Every selected station is verified.</p>
              )}
            </section>
          ) : null}

          {canEdit && !selecting ? (
            <div className="fd-sticky-main md:hidden">
              <button type="button" className="fd-btn fd-btn-primary w-full" onClick={() => setSheet("add")}>
                <Plus size={18} /> Add station
              </button>
            </div>
          ) : null}

          {selecting ? (
            <div className="fd-selectbar" role="region" aria-label="Selected stations">
              <div className="flex items-center gap-3">
                <button type="button" className="fd-select-x" aria-label="Stop selecting" onClick={stopSelecting}>
                  <X size={20} />
                </button>
                <strong className="text-lg">{selected.length} selected</strong>
                <input className="fd-select-reason flex-1" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (required)" aria-label="Reason for this change" />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="contents max-md:hidden">
                  <button type="button" className="fd-select-btn" disabled={!selected.length || busy} onClick={() => setSheet("brand")}>
                    Set brand
                  </button>
                  <button type="button" className="fd-select-btn" disabled={!selected.length || busy} onClick={() => void runBulk("pin_confirmed")}>
                    Mark pin checked
                  </button>
                  <button type="button" className="fd-select-btn" disabled={selected.length < 2 || busy} onClick={() => setSheet("keep")}>
                    Merge into…
                  </button>
                  <button type="button" className="fd-select-btn" disabled={!selected.length} onClick={() => void exportCsv(rows.filter((r) => selected.includes(r.id)))}>
                    Export
                  </button>
                </span>
                {canVerify ? (
                  <button type="button" className="fd-btn fd-btn-primary max-md:flex-1" disabled={!selected.length || busy} onClick={() => void runBulk("verify")}>
                    <Check size={18} /> Verify
                  </button>
                ) : null}
                <span className="md:hidden">
                  <MoreMenu
                    items={[
                      { label: "Set brand", onPick: () => setSheet("brand"), hidden: !selected.length },
                      { label: "Mark pin checked", onPick: () => void runBulk("pin_confirmed"), hidden: !selected.length },
                      { label: "Merge into…", onPick: () => setSheet("keep"), hidden: selected.length < 2 },
                      { label: "Export", onPick: () => void exportCsv(rows.filter((r) => selected.includes(r.id))), hidden: !selected.length },
                    ]}
                  />
                </span>
              </div>
            </div>
          ) : null}
        </>
      )}

      <SheetLayer>
      {sheet === "filters" ? (
        <FilterSheet
          filters={filters}
          parishes={d?.parishes ?? []}
          brands={d?.brands ?? []}
          total={d?.total}
          onApply={(f) => {
            setFilters({ ...f, page: 1 });
            setSheet(null);
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet === "brand" ? (
        <PickSheet
          title="Set brand"
          choices={(d?.brands ?? []).map((b) => ({ v: b.id, l: b.name }))}
          action="Set brand"
          busy={busy}
          onClose={() => setSheet(null)}
          onPick={(brandId) => void runBulk("set_brand", { brandId })}
        />
      ) : null}
      {sheet === "keep" ? (
        <PickSheet
          title="Keep which station?"
          note="The others are merged into it: prices, checks, fills and aliases move across."
          choices={rows.filter((r) => selected.includes(r.id)).map((r) => ({ v: r.id, l: `${r.name} · ${STATUS_WORD[r.status] ?? r.status} · ${r.fill_count} fills` }))}
          action="Merge"
          busy={busy}
          onClose={() => setSheet(null)}
          onPick={(keep) => {
            setSelected((cur) => cur.filter((id) => id !== keep));
            void runBulk("duplicate_of", { duplicateOf: keep });
          }}
        />
      ) : null}
      {sheet === "import" ? <ImportSheet onClose={() => setSheet(null)} onDone={(m) => done(m)} /> : null}
      {sheet === "add" ? (
        <AddStation
          brands={d?.brands ?? []}
          canVerify={canVerify}
          onClose={() => setSheet(null)}
          onDone={(message, id) => {
            setSheet(null);
            done(message);
            if (id) setStation(id);
          }}
        />
      ) : null}
      {station ? (
        <StationSheet
          id={station}
          row={rows.find((r) => r.id === station)}
          brands={d?.brands ?? []}
          canEdit={canEdit}
          canVerify={canVerify}
          onClose={() => setStation(null)}
          onDone={done}
          onOpenPage={(page, params) => openPage(page, params, onNavigate)}
        />
      ) : null}
      <Toast text={toast} onDone={() => setToast(null)} />
      </SheetLayer>
    </FuelPage>
  );
}

function SortHead({ k, filters, onSort }: { k: string; filters: StationFilters; onSort: (sort: string, dir: "asc" | "desc") => void }) {
  const on = filters.sort === k;
  const next: "asc" | "desc" = on && filters.dir === "asc" ? "desc" : on ? "asc" : k === "updated_at" || k === "price_e10_87" ? "desc" : "asc";
  return (
    <button type="button" className="fd-sort" aria-sort={on ? (filters.dir === "asc" ? "ascending" : "descending") : "none"} onClick={() => onSort(k, next)}>
      {SORTABLE[k]}
      {on ? <span aria-hidden>{filters.dir === "asc" ? " ↑" : " ↓"}</span> : null}
    </button>
  );
}

function StationRow({ r, selecting, on, onToggle, onOpen }: { r: StationListRow; selecting: boolean; on: boolean; onToggle: () => void; onOpen: () => void }) {
  const chips = issueChips(r);
  const price = r.price_outdated ? null : jmd(r.price_e10_87);
  return (
    <li className="fd-st-row" data-on={on || undefined} data-select={selecting || undefined}>
      {selecting ? (
        <input type="checkbox" className="fd-st-check" checked={on} onChange={onToggle} aria-label={`Select ${r.name}`} />
      ) : (
        <span className="fd-st-dot max-lg:hidden" data-status={r.status} aria-hidden />
      )}
      <button type="button" className="fd-st-open" onClick={onOpen} aria-label={selecting ? undefined : `Open ${r.name}`}>
        {/* Desktop: one row of columns */}
        <span className="fd-st-cols max-lg:hidden">
          <span className="min-w-0">
            <span className="block truncate text-[17px] font-semibold">{r.name}</span>
            <span className="block truncate text-sm fd-muted">{r.address || "No address"}</span>
          </span>
          <span className={r.brand_name ? "" : "fd-muted"}>{r.brand_name ?? "No brand"}</span>
          <span>{r.parish_name ?? "—"}</span>
          <span>
            <span className="fd-pill" data-st={r.status}>
              {STATUS_WORD[r.status] ?? r.status}
            </span>
          </span>
          <span className="fd-pin" data-pin={r.pin_state}>
            {PIN_WORD[r.pin_state] ?? r.pin_state}
          </span>
          <span className="fd-num tabular-nums font-semibold">{price ?? <span className="fd-muted">—</span>}</span>
          <span className="text-sm">
            {r.open_check && r.open_check.waiting ? (
              <span className="fd-pill fd-pill-wait">{r.open_check.waiting} waiting</span>
            ) : (
              <>
                {r.fill_count}
                {r.last_fill_at ? <span className="fd-muted"> · {lastFill(r.last_fill_at)}</span> : null}
              </>
            )}
          </span>
          <span className="flex flex-wrap gap-1">
            {r.open_check ? <span className="fd-pill fd-pill-check">Open check</span> : null}
            {chips.slice(0, r.open_check ? 1 : 2).map((c) => (
              <span key={c} className="fd-pill fd-pill-issue">
                {c}
              </span>
            ))}
            {chips.length > (r.open_check ? 1 : 2) ? <span className="fd-pill fd-pill-issue">+{chips.length - (r.open_check ? 1 : 2)}</span> : null}
            {!chips.length && !r.open_check ? <span className="fd-muted">None</span> : null}
          </span>
          <span className="text-sm fd-muted">{relativeTime(r.updated_at)}</span>
          <ChevronRight size={20} aria-hidden />
        </span>
        {/* Phone and tablet: a card */}
        <span className="fd-st-card lg:hidden">
          <span className="flex items-start gap-3">
            <span className="fd-st-dot mt-2" data-status={r.status} aria-hidden />
            <span className="flex-1 min-w-0">
              <span className="block text-[18px] font-semibold leading-snug">{r.name}</span>
              <span className="block text-[15px] fd-muted">
                {r.brand_name ?? "No brand"} · {r.parish_name ?? "No parish"}
              </span>
            </span>
            <span className="fd-num font-semibold tabular-nums whitespace-nowrap">{price ?? <span className="fd-muted">—</span>}</span>
          </span>
          <span className="mt-2 flex flex-wrap gap-1.5 pl-6">
            <span className="fd-pill" data-st={r.status}>
              {STATUS_WORD[r.status] ?? r.status}
            </span>
            {r.open_check ? <span className="fd-pill fd-pill-check">Open check</span> : null}
            {r.open_check?.waiting ? <span className="fd-pill fd-pill-wait">{r.open_check.waiting} waiting</span> : null}
            {chips.map((c) => (
              <span key={c} className="fd-pill fd-pill-issue">
                {c}
              </span>
            ))}
            {r.fill_count ? <span className="fd-pill fd-pill-plain">{r.fill_count} fills</span> : null}
          </span>
        </span>
      </button>
    </li>
  );
}

function PillSelect({ label, value, choices, onPick }: { label: string; value: string; choices: { v: string; l: string }[]; onPick: (v: string) => void }) {
  const current = choices.find((c) => c.v === value)?.l ?? "All";
  return (
    <label className="fd-pillselect" data-on={value ? true : undefined}>
      <span className="sr-only">{label}</span>
      <select value={value} onChange={(e) => onPick(e.target.value)} aria-label={label}>
        {choices.map((c) => (
          <option key={c.v || "all"} value={c.v}>
            {label}: {c.l}
          </option>
        ))}
      </select>
      <span aria-hidden>
        {label}: {current}
      </span>
    </label>
  );
}

function Sheet({ title, onClose, children, foot }: { title: string; onClose: () => void; children: React.ReactNode; foot?: React.ReactNode }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div className="fd-overlay" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="fd-sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="fd-grabber md:hidden" aria-hidden />
        <div className="fd-sheet-head">
          <h2 className="flex-1 text-2xl font-extrabold fd-heading">{title}</h2>
          <button type="button" className="fd-icon-btn" aria-label="Close" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        <div className="fd-sheet-body">{children}</div>
        {foot ? <div className="fd-sheet-foot">{foot}</div> : null}
      </div>
    </div>
  );
}

function ChipRow({ label, value, choices, onPick }: { label: string; value: string; choices: { v: string; l: string }[]; onPick: (v: string) => void }) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-lg font-bold">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {choices.map((c) => (
          <button key={c.v || "all"} type="button" className="fd-chip" aria-pressed={value === c.v} onClick={() => onPick(c.v)}>
            {c.l}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** Phone: every filter in one sheet; the list changes only when "Show N stations" is pressed. */
function FilterSheet({
  filters,
  parishes,
  brands,
  total,
  onApply,
  onClose,
}: {
  filters: StationFilters;
  parishes: { pcode: string; name: string }[];
  brands: { id: string; name: string }[];
  total?: number;
  onApply: (f: StationFilters) => void;
  onClose: () => void;
}) {
  const [f, setF] = useState(filters);
  const set = (patch: Partial<StationFilters>) => setF((cur) => ({ ...cur, ...patch }));
  const active = ["status", "pcode", "brand", "pin", "source", "issue"].filter((k) => f[k as keyof StationFilters]).length;
  const changed = JSON.stringify(f) !== JSON.stringify(filters);
  return (
    <Sheet
      title="Filters"
      onClose={onClose}
      foot={
        <>
          <button type="button" className="fd-btn fd-btn-secondary" onClick={() => setF({ ...f, status: "", pcode: "", brand: "", pin: "", source: "", issue: "" })}>
            Reset
          </button>
          <button type="button" className="fd-btn fd-btn-primary fd-btn-wide" onClick={() => onApply(f)}>
            {changed || total == null ? "Show stations" : `Show ${total} stations`}
          </button>
        </>
      }
    >
      <p className="-mt-2 mb-4 text-sm font-semibold fd-muted">{active ? `${active} active` : "None active"}</p>
      <div className="space-y-5">
        <ChipRow label="Status" value={f.status} choices={STATUS_CHOICES} onPick={(v) => set({ status: v })} />
        <ChipRow label="Pin" value={f.pin} choices={PIN_CHOICES} onPick={(v) => set({ pin: v })} />
        <ChipRow label="Issue" value={f.issue} choices={ISSUE_CHOICES} onPick={(v) => set({ issue: v })} />
        <SelectRow label="Parish" value={f.pcode} choices={[{ v: "", l: "All parishes" }, ...parishes.map((p) => ({ v: p.pcode, l: p.name }))]} onPick={(v) => set({ pcode: v })} />
        <SelectRow label="Brand" value={f.brand} choices={[{ v: "", l: "All brands" }, { v: "none", l: "No brand" }, ...brands.map((b) => ({ v: b.id, l: b.name }))]} onPick={(v) => set({ brand: v })} />
        <SelectRow label="Source" value={f.source} choices={SOURCE_CHOICES} onPick={(v) => set({ source: v })} />
      </div>
    </Sheet>
  );
}

function SelectRow({ label, value, choices, onPick }: { label: string; value: string; choices: { v: string; l: string }[]; onPick: (v: string) => void }) {
  return (
    <label className="fd-selectrow">
      <span className="font-semibold">{label}</span>
      <select value={value} onChange={(e) => onPick(e.target.value)}>
        {choices.map((c) => (
          <option key={c.v || "all"} value={c.v}>
            {c.l}
          </option>
        ))}
      </select>
    </label>
  );
}

function PickSheet({ title, note, choices, action, busy, onClose, onPick }: { title: string; note?: string; choices: { v: string; l: string }[]; action: string; busy: boolean; onClose: () => void; onPick: (v: string) => void }) {
  const [pick, setPick] = useState("");
  return (
    <Sheet
      title={title}
      onClose={onClose}
      foot={
        <button type="button" className="fd-btn fd-btn-primary fd-btn-wide" disabled={!pick || busy} onClick={() => onPick(pick)}>
          {busy ? "Saving…" : action}
        </button>
      }
    >
      {note ? <p className="fd-note mb-3">{note}</p> : null}
      <div className="space-y-2">
        {choices.map((c) => (
          <label key={c.v} className="fd-choice" data-on={pick === c.v || undefined}>
            <input type="radio" name="pick" className="fd-radio" checked={pick === c.v} onChange={() => setPick(c.v)} />
            <span className="flex-1">{c.l}</span>
          </label>
        ))}
      </div>
    </Sheet>
  );
}

/** Owner only: a CSV of stations (name, lat, lng, address, phone) → checked first, then saved as pending. */
function ImportSheet({ onClose, onDone }: { onClose: () => void; onDone: (message: string) => void }) {
  const [file, setFile] = useState<{ name: string; rows: Record<string, unknown>[] } | null>(null);
  const [check, setCheck] = useState<ImportCheck | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function read(f: File) {
    setError(null);
    setCheck(null);
    const text = await f.text();
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    const split = (l: string) => (l.match(/("([^"]|"")*"|[^,]*)(,|$)/g) ?? []).map((c) => c.replace(/,$/, "").replace(/^"|"$/g, "").replace(/""/g, '"').trim());
    const head = split(lines[0] ?? "").map((h) => h.toLowerCase());
    if (!head.includes("name") || !head.includes("lat") || !head.includes("lng")) {
      setError("The file needs name, lat and lng columns.");
      return;
    }
    const rows = lines.slice(1).map((l) => {
      const cells = split(l);
      const row: Record<string, unknown> = { placeType: "gas_station" };
      head.forEach((h, i) => (row[h] = h === "lat" || h === "lng" ? Number(cells[i]) : cells[i]));
      return row;
    });
    setFile({ name: f.name, rows });
    setBusy(true);
    try {
      setCheck(await importStations(rows, f.name, true));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't check the file.");
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!file) return;
    setBusy(true);
    try {
      const r = await importStations(file.rows, file.name, false);
      onDone(r.saved === 1 ? "1 station imported as pending." : `${r.saved} stations imported as pending.`);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't import. Nothing was changed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      title="Import stations"
      onClose={onClose}
      foot={
        <button type="button" className="fd-btn fd-btn-primary fd-btn-wide" disabled={!check || check.errorCount > 0 || busy} onClick={() => void save()}>
          {busy ? "Working…" : check ? `Import ${check.rows.length} as pending` : "Import"}
        </button>
      }
    >
      <p className="fd-muted mb-3">A CSV with name, lat and lng (address and phone if you have them). Every station comes in as pending.</p>
      <label className="fd-btn fd-btn-secondary w-full cursor-pointer">
        <Upload size={18} /> {file ? file.name : "Choose a CSV file"}
        <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => e.target.files?.[0] && void read(e.target.files[0])} />
      </label>
      {error ? (
        <p role="alert" className="fd-note mt-3" data-tone="danger">
          {error}
        </p>
      ) : null}
      {check ? (
        <div className="mt-4 space-y-2">
          <p className="font-semibold">
            {check.rows.length} rows · {check.errorCount ? `${check.errorCount} need fixing` : "all good"}
          </p>
          <ul className="max-h-[280px] overflow-auto space-y-1 text-sm">
            {check.rows
              .filter((r) => r.errors.length)
              .map((r, i) => (
                <li key={i} className="fd-note" data-tone="warning">
                  {r.name || "No name"} · {r.errors.join(", ")}
                </li>
              ))}
          </ul>
        </div>
      ) : null}
    </Sheet>
  );
}
