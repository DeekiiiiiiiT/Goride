// The JAA list (docs/plans/dominion-jaa.md §5): stations and prices from JAA, kept apart from Roam's own.
// Look: the owner's Stitch "Roam Dominion JAA list", web and phone.
import { useCallback, useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { dominionCan } from "@roam/auth-client/dominionPermissions";
import { Check, ChevronRight, Download, Fuel, Search, SlidersHorizontal, Upload, X } from "lucide-react";
import { FuelTabs } from "../fuel-kit/FuelTabs";
import { FuelBoard, FuelPage, ListSkeleton, LoadError, MoreMenu, NoMatch, OfflineBar, SheetLayer, StateCard, Toast, useOnline } from "../fuel-kit/FuelKit";
import { JaaFilters, MATCHES, SORTS } from "./JaaFilters";
import { JaaPrices } from "./JaaPrices";
import { JaaSiteSheet } from "./JaaSiteSheet";
import { JaaSettingsSheet } from "./JaaSettingsSheet";
import { PullDialog } from "./PullDialog";
import { UploadDialog } from "./UploadDialog";
import { exportPrices, getOverview, getPrices, getStations, pullPrices, type JaaPulled, type JaaState, type JaaStatus, type JaaUpload, type PriceQuery, type StationQuery } from "./jaaApi";
import { BADGE_WORD, FUELS, STATUS_WORD, fuelOf, fuelOfLabel, savedLine, statusLine, tidyWords } from "./jaaFormat";
import "./jaaList.css";

type View = "stations" | "prices";
const STATUSES: { id: JaaStatus; label: string; colour: string }[] = [
  { id: "todo", label: "To answer", colour: "#fbbf24" },
  { id: "have", label: "Already have", colour: "#2dd4bf" },
  { id: "added", label: "Added", colour: "#34d399" },
  { id: "skipped", label: "Skipped", colour: "#94a3b8" },
];
const stateTiles = (fuel: string): { id: JaaState; label: string; colour: string }[] => [
  // Roam has no 93 grade, so Octane 93 never fills a gap.
  fuel === "octane_93" ? { id: "unused", label: "Not used", colour: "#2dd4bf" } : { id: "filling", label: "Filling a gap", colour: "#2dd4bf" },
  { id: "real", label: "Real price used", colour: "#34d399" },
  { id: "old", label: "Old", colour: "#94a3b8" },
  { id: "check", label: "Check", colour: "#fbbf24" },
  { id: "not_linked", label: "Not linked", colour: "#e6f1f4" },
];
const STATES = new Set(["filling", "real", "old", "check", "unused", "not_linked"]);

function readUrl() {
  const q = new URLSearchParams(window.location.search);
  const view: View = q.get("view") === "prices" ? "prices" : "stations";
  const p = Math.max(1, Math.floor(Number(q.get("p"))) || 1);
  const shared = { q: q.get("q") || "", parish: q.get("parish") || "" };
  const status = q.get("status") || "todo";
  const state = q.get("state") || "";
  return {
    view,
    site: q.get("site"),
    stations: {
      status: status === "all" || STATUSES.some((s) => s.id === status) ? status : "todo",
      company: q.get("company") || "",
      badge: MATCHES.some((m) => m.v === q.get("match")) ? q.get("match")! : "",
      sort: SORTS.some((s) => s.v === q.get("sort")) ? q.get("sort")! : "match",
      q: view === "stations" ? shared.q : "",
      parish: view === "stations" ? shared.parish : "",
      p: view === "stations" ? p : 1,
    } as StationQuery,
    prices: {
      fuel: FUELS.some((f) => f.id === q.get("fuel")) ? q.get("fuel")! : "e10_87",
      state: STATES.has(state) ? state : "",
      q: view === "prices" ? shared.q : "",
      parish: view === "prices" ? shared.parish : "",
      p: view === "prices" ? p : 1,
    } as PriceQuery,
  };
}

function writeUrl(view: View, st: StationQuery, pr: PriceQuery, site: string | null) {
  const url = new URL(window.location.href);
  const q = new URLSearchParams({ page: "fuel-jaa" });
  const set = (k: string, v: string | null | undefined, plain?: string) => v && v !== plain && q.set(k, v);
  const now = view === "prices" ? pr : st;
  set("view", view, "stations");
  set("status", st.status, "todo");
  if (view === "stations") {
    set("company", st.company);
    set("match", st.badge);
    set("sort", st.sort, "match");
  } else {
    set("fuel", pr.fuel, "e10_87");
    set("state", pr.state);
  }
  set("q", now.q);
  set("parish", now.parish);
  set("p", String(now.p), "1");
  set("site", site);
  window.history.replaceState(window.history.state, "", `${url.pathname}?${q.toString()}`);
}

export function JaaListPage({ role, onNavigate }: { role: string | null | undefined; onNavigate?: (page: string) => void }) {
  const start = useMemo(readUrl, []);
  const [view, setView] = useState<View>(start.view);
  const [st, setSt] = useState<StationQuery>(start.stations);
  const [pr, setPr] = useState<PriceQuery>(start.prices);
  const [site, setSite] = useState<string | null>(start.site);
  const [search, setSearch] = useState(start.view === "prices" ? start.prices.q : start.stations.q);
  const [searching, setSearching] = useState(Boolean(search));
  const [filters, setFilters] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [settings, setSettings] = useState(false);
  /** A pull from the button. It carries on when the pop-up is closed. */
  const [pull, setPull] = useState<{ open: boolean; busy: boolean; answer: JaaPulled | null }>({ open: false, busy: false, answer: null });
  const [toast, setToast] = useState<string | null>(null);
  const online = useOnline();
  const client = useQueryClient();
  const canAnswer = dominionCan(role, "fuel.check");
  const canSet = dominionCan(role, "fuel.settings");
  const canAdd = canAnswer && dominionCan(role, "stations.edit") && dominionCan(role, "stations.verify");

  useEffect(() => writeUrl(view, st, pr, site), [view, st, pr, site]);
  const now = view === "prices" ? pr : st;
  const change = useCallback(
    (next: Partial<StationQuery & PriceQuery>) => (view === "prices" ? setPr((x) => ({ ...x, p: 1, ...next })) : setSt((x) => ({ ...x, p: 1, ...next }))),
    [view],
  );
  useEffect(() => {
    if (search.trim() === now.q) return;
    const t = setTimeout(() => change({ q: search.trim() }), 300);
    return () => clearTimeout(t);
  }, [search, now.q, change]);

  const overview = useQuery({ queryKey: ["jaa", "overview"], queryFn: getOverview, staleTime: 30_000 });
  const list = useQuery({ queryKey: ["jaa", "stations", st], queryFn: () => getStations(st), enabled: view === "stations" || Boolean(site), placeholderData: keepPreviousData, staleTime: 30_000 });
  const prices = useQuery({ queryKey: ["jaa", "prices", pr], queryFn: () => getPrices(pr), enabled: view === "prices", placeholderData: keepPreviousData, staleTime: 30_000 });
  const o = overview.data;
  const active = view === "prices" ? prices : list;
  const d = active.data;
  const pages = d ? Math.max(1, Math.ceil(d.total / d.pageSize)) : 1;
  useEffect(() => {
    if (d && !active.isPlaceholderData && now.p > pages) change({ p: pages });
  }, [d, active.isPlaceholderData, now.p, pages, change]);

  const refresh = useCallback(() => void client.invalidateQueries({ queryKey: ["jaa"] }), [client]);
  const closeUpload = useCallback(() => setUploading(false), []);
  const uploaded = (r: JaaUpload) => {
    setUploading(false);
    setToast(savedLine(r));
    refresh();
    void client.invalidateQueries({ queryKey: ["fuel-overview"] });
  };

  const byLogin = Boolean(o?.pull && o.pull.login !== "none");
  const held = o?.pull?.last?.outcome === "held" ? o.pull.last : null;
  const closePull = useCallback(() => setPull((p) => ({ ...p, open: false })), []);
  const getThem = async () => {
    if (pull.busy) return setPull((p) => ({ ...p, open: true }));
    setPull({ open: true, busy: true, answer: null });
    const answer = await pullPrices().catch((e): JaaPulled => ({ outcome: "failed", message: e instanceof Error ? e.message : null, result: null }));
    const done = answer.outcome === "saved" || answer.outcome === "same";
    if (done) setToast(savedLine(answer.result ?? { outcome: "same" }));
    setPull((p) => {
      if (!done && !p.open) setToast(answer.outcome === "held" ? "The JAA prices look odd. Check them before saving." : (answer.message ?? "Couldn't get the prices."));
      return { open: p.open && !done, busy: false, answer };
    });
    refresh();
    void client.invalidateQueries({ queryKey: ["fuel-overview"] });
  };
  const fuels = FUELS.filter((f) => !(o?.pull?.skip_fuels ?? []).some((x) => fuelOfLabel(x)?.id === f.id));
  useEffect(() => {
    if (fuels.length && !fuels.some((f) => f.id === pr.fuel)) setPr((x) => ({ ...x, fuel: fuels[0].id, state: "", p: 1 }));
  }, [fuels, pr.fuel]);

  const ids = view === "stations" ? (list.data?.ids ?? []) : (prices.data?.rows ?? []).map((r) => r.site_id);
  const i = site ? ids.indexOf(site) : -1;
  const at = i >= 0 ? { n: i + 1, total: ids.length, prev: ids[i - 1] ?? null, next: ids[i + 1] ?? null } : null;

  const answered = useCallback(
    (message: string, status: JaaStatus) => {
      const left = o ? Math.max(0, o.counts.todo + (status === "todo" ? 1 : -1)) : null;
      setToast(status !== "todo" && left != null ? `${message} ${left} left.` : message);
      // Working through To answer: go straight to the next one. Anywhere else the station stays open with its answer.
      if (view === "stations" && st.status === "todo" && status !== "todo") setSite(at?.next ?? at?.prev ?? null);
      refresh();
      void client.invalidateQueries({ queryKey: ["station-register"] });
      void client.invalidateQueries({ queryKey: ["fuel-overview"] });
    },
    [o, view, st.status, at?.next, at?.prev, refresh, client],
  );

  const pickView = (v: View) => {
    if (v === view) return;
    const next = v === "prices" ? pr.q : st.q;
    setView(v);
    setSearch(next);
    setSearching(Boolean(next));
    setSite(null);
  };
  const reset = () => {
    setSearch("");
    if (view === "prices") setPr((x) => ({ ...x, q: "", parish: "", state: "", p: 1 }));
    else setSt((x) => ({ ...x, q: "", parish: "", company: "", badge: "", sort: "match", p: 1 }));
  };
  const save = async () => {
    try {
      const blob = await exportPrices(pr);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `jaa-prices-${pr.fuel}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch (e) {
      setToast(e instanceof Error ? e.message : "Couldn't export. Nothing was changed.");
    }
  };
  const openStation = (placeId: string) => {
    const url = new URL(window.location.href);
    window.history.pushState({ page: "fuel-stations" }, "", `${url.pathname}?${new URLSearchParams({ page: "fuel-stations", station: placeId, sheet: "prices" })}`);
    onNavigate?.("fuel-stations");
  };

  const line = o ? statusLine(o) : null;
  const neverRead = Boolean(o && !o.batch);
  const filtered = Boolean(now.q || now.parish || (view === "stations" ? st.company || st.badge : pr.state));
  const nFilters = [now.parish, view === "stations" ? st.company : "", view === "stations" ? st.badge : "", view === "stations" && st.sort !== "match" ? st.sort : ""].filter(Boolean).length;
  // Only unanswered stations have a match to filter by.
  const askMatch = st.status === "todo" || st.status === "all";
  const tiles =
    view === "stations"
      ? STATUSES.map((t) => ({ ...t, n: o?.counts[t.id], on: st.status === t.id, pick: () => change({ status: st.status === t.id ? "all" : t.id, badge: "" }) }))
      : stateTiles(pr.fuel).map((t) => ({ ...t, n: prices.data?.counts[t.id], on: pr.state === t.id, pick: () => change({ state: pr.state === t.id ? "" : t.id }) }));

  const searchBox = (
    <span className="fd-search">
      <Search size={18} aria-hidden />
      <input aria-label={view === "stations" ? "Search name, brand or address" : "Search stations"} placeholder={view === "stations" ? "Search name, brand or address" : "Search stations"} value={search} onChange={(e) => setSearch(e.target.value)} />
      {search ? (
        <button type="button" className="fd-icon-btn max-md:hidden" aria-label="Clear search" onClick={() => setSearch("")}>
          <X size={16} />
        </button>
      ) : null}
    </span>
  );
  const parishes = d?.parishes ?? [];
  const parishPick = (
    <label className="fd-pillselect" data-on={now.parish ? "" : undefined}>
      Parish: {now.parish ? tidyWords(now.parish) : "All"}
      <select aria-label="Parish" value={now.parish} onChange={(e) => change({ parish: e.target.value })}>
        <option value="">All</option>
        {parishes.map((p) => (
          <option key={p}>{p}</option>
        ))}
      </select>
    </label>
  );
  const upIcon = <Upload size={18} aria-hidden />;
  const mainIcon = byLogin ? <Download size={18} aria-hidden /> : upIcon;
  const mainWord = byLogin ? "Get prices" : "Upload prices";
  const main = () => (byLogin ? void getThem() : setUploading(true));
  const more = (onBoard: boolean) =>
    canSet || byLogin ? (
      <MoreMenu
        onBoard={onBoard}
        label="More JAA actions"
        items={[
          { label: "Upload a file", onPick: () => setUploading(true), hidden: !byLogin },
          { label: "JAA settings", onPick: () => setSettings(true), hidden: !canSet },
        ]}
      />
    ) : null;
  const status = (
    <>
      <span>{line?.text ?? "\u00a0"}</span>
      {held && canAnswer ? (
        <button type="button" className="fd-btn fd-btn-primary" onClick={() => setPull({ open: true, busy: false, answer: { run: held.run, outcome: "held", message: held.message, result: held.result } })}>
          Check them
        </button>
      ) : null}
    </>
  );

  return (
    <FuelPage>
      <div className="jl-bar-top">
        {searching ? (
          <>
            <h1 className="sr-only">JAA list</h1>
            {searchBox}
            <button
              type="button"
              className="fd-icon-btn"
              aria-label="Close search"
              onClick={() => {
                setSearch("");
                setSearching(false);
              }}
            >
              <X size={20} />
            </button>
          </>
        ) : (
          <>
            <h1 className="flex-1">JAA list</h1>
            <button type="button" className="fd-icon-btn" aria-label="Search" onClick={() => setSearching(true)}>
              <Search size={20} />
            </button>
          </>
        )}
        <button type="button" className="fd-icon-btn relative" aria-label={nFilters ? `Filters, ${nFilters} on` : "Filters"} onClick={() => setFilters(true)}>
          <SlidersHorizontal size={20} />
          {nFilters ? <span className="fd-dot-n">{nFilters}</span> : null}
        </button>
      </div>
      {!online ? <OfflineBar updatedAt={active.dataUpdatedAt} onRetry={() => void active.refetch()} /> : null}

      <div className="max-md:hidden">
        <FuelBoard
          crumbs={[{ label: "Fuel", page: "fuel-home" }, { label: "JAA list" }]}
          title="JAA list"
          tip="Stations and prices from the Jamaica Automobile Association. They never change your stations. Answer each one, and its price can fill in when a real price runs out."
          onNavigate={onNavigate}
          actions={
            canAnswer ? (
              <>
                <button type="button" className="fd-board-btn" onClick={main} disabled={overview.isLoading}>
                  {mainIcon}
                  <span className="jl-word">{mainWord}</span>
                </button>
                {more(true)}
              </>
            ) : null
          }
        >
          <Tiles tiles={tiles} />
          <p className="jl-status" data-warn={line?.warn || undefined}>
            {status}
          </p>
        </FuelBoard>
      </div>

      <FuelTabs current="fuel-jaa" counts={o ? { "fuel-jaa": o.counts.todo } : undefined} onNavigate={onNavigate} />

      <section className="fd-board md:hidden" aria-label="Summary">
        <div className="space-y-2 p-3">
          <Tiles tiles={tiles} />
          <p className="jl-status px-1" data-warn={line?.warn || undefined}>
            {status}
          </p>
        </div>
      </section>

      <div className="flex items-center gap-3">
        <div className="fd-subtabs max-md:flex-1" role="tablist" aria-label="JAA list">
          {(["stations", "prices"] as View[]).map((v) => (
            <button key={v} type="button" role="tab" className="fd-subtab" aria-selected={view === v} onClick={() => pickView(v)}>
              {v === "stations" ? "Stations" : "Prices"}
            </button>
          ))}
        </div>
        {view === "prices" ? (
          <button type="button" className="fd-icon-btn md:hidden" aria-label="Export" disabled={!d?.total} onClick={() => void save()}>
            <Download size={20} />
          </button>
        ) : null}
        {canAnswer ? (
          <>
            <button type="button" className="fd-icon-btn md:hidden" aria-label={mainWord} onClick={main} disabled={overview.isLoading}>
              {mainIcon}
            </button>
            <span className="md:hidden">{more(false)}</span>
          </>
        ) : null}
      </div>

      {view === "prices" ? (
        <div className="flex gap-2 overflow-x-auto md:flex-wrap" role="group" aria-label="Fuel" style={{ scrollbarWidth: "none" }}>
          {fuels.map((f) => (
            <button key={f.id} type="button" className="fd-chip shrink-0" aria-pressed={pr.fuel === f.id} onClick={() => change({ fuel: f.id, state: "" })}>
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: f.colour }} aria-hidden />
              {f.label}
            </button>
          ))}
        </div>
      ) : null}

      <div className="fd-glass flex flex-wrap items-center gap-3 rounded-3xl p-3 max-md:hidden">
        <div className="min-w-[240px] flex-1">{searchBox}</div>
        {parishPick}
        {view === "stations" ? (
          <>
            <label className="fd-pillselect" data-on={st.company ? "" : undefined}>
              Brand: {st.company ? tidyWords(st.company) : "All"}
              <select aria-label="Brand" value={st.company} onChange={(e) => change({ company: e.target.value })}>
                <option value="">All</option>
                {(list.data?.companies ?? []).map((c) => (
                  <option key={c} value={c}>
                    {tidyWords(c)}
                  </option>
                ))}
              </select>
            </label>
            {askMatch ? (
              <label className="fd-pillselect" data-on={st.badge ? "" : undefined}>
                Match: {MATCHES.find((m) => m.v === st.badge)?.l ?? "All"}
                <select aria-label="Match" value={st.badge} onChange={(e) => change({ badge: e.target.value })}>
                  <option value="">All</option>
                  {MATCHES.map((m) => (
                    <option key={m.v} value={m.v}>
                      {m.l}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <label className="fd-pillselect">
              {SORTS.find((s) => s.v === st.sort)?.l}
              <select aria-label="Sort" value={st.sort} onChange={(e) => change({ sort: e.target.value })}>
                {SORTS.map((s) => (
                  <option key={s.v} value={s.v}>
                    {s.l}
                  </option>
                ))}
              </select>
            </label>
          </>
        ) : (
          <button type="button" className="fd-btn fd-btn-secondary" disabled={!d?.total} onClick={() => void save()}>
            <Download size={18} aria-hidden /> Export
          </button>
        )}
      </div>

      {active.isError && !d ? <LoadError what={view === "stations" ? "the JAA list" : "JAA prices"} onRetry={() => void active.refetch()} busy={active.isFetching} /> : null}
      {active.isLoading ? <ListSkeleton label="Loading the JAA list" rows={5} /> : null}
      {d && !active.isError && d.total === 0 ? (
        neverRead ? (
          <StateCard tone="muted" icon={<Fuel size={28} />} title="No JAA prices yet" text={byLogin ? "Get JAA's prices to start." : "Upload JAA's Fuel Prices file to start."}>
            {canAnswer ? (
              <button type="button" className="fd-btn fd-btn-primary" onClick={main}>
                {mainIcon} {mainWord}
              </button>
            ) : null}
          </StateCard>
        ) : filtered ? (
          <NoMatch onReset={reset} />
        ) : view === "stations" && st.status === "todo" ? (
          <StateCard tone="success" icon={<Check size={30} />} title="All done" text="Every JAA station is answered." />
        ) : (
          <StateCard tone="muted" icon={<Fuel size={28} />} title="Nothing here" text={view === "stations" ? `No stations under ${STATUS_WORD[st.status as JaaStatus] ?? "this"}.` : "JAA has no price for this fuel."} />
        )
      ) : null}

      {view === "stations" && list.data?.rows.length ? (
        <ul className="space-y-2.5" aria-label="JAA stations">
          {list.data.rows.map((r) => {
            const word = r.status === "todo" ? (r.badge ? BADGE_WORD[r.badge] : null) : STATUS_WORD[r.status];
            const pill = word ? (
              <span className="fd-pill jl-badge" data-b={r.status === "todo" ? r.badge : r.status}>
                {word}
              </span>
            ) : null;
            const gone = r.badge === "gone" ? <span className="fd-pill jl-badge">No longer listed</span> : null;
            return (
              <li key={r.id}>
                <button type="button" className="fd-row jl-row" onClick={() => setSite(r.id)}>
                  <span className="jl-icon" data-b={r.status === "todo" ? r.badge : undefined} aria-hidden>
                    <Fuel size={22} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="fd-row-title block break-words">{r.station_name}</span>
                    <span className="flex flex-wrap items-center gap-x-3 text-sm fd-muted">
                      <span>
                        <span className="max-md:hidden">{tidyWords(r.company)} · </span>
                        {[tidyWords(r.address) || "No address", tidyWords(r.parish)].filter(Boolean).join(" · ")}
                      </span>
                      <span className="flex gap-2.5 max-md:hidden">
                        {FUELS.filter((f) => r.fuels.some((x) => fuelOf(x).id === f.id)).map((f) => (
                          <span key={f.id} className="jl-fuel">
                            <i style={{ background: f.colour }} aria-hidden />
                            {f.short}
                          </span>
                        ))}
                      </span>
                    </span>
                    <span className="mt-1.5 flex flex-wrap gap-1.5 md:hidden">
                      <span className="fd-pill fd-pill-plain">{tidyWords(r.company)}</span>
                      {pill}
                      {gone}
                    </span>
                  </span>
                  <span className="flex gap-1.5 max-md:hidden">
                    {gone}
                    {pill}
                  </span>
                  <ChevronRight size={20} className="shrink-0" aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      {view === "prices" && prices.data?.rows.length ? <JaaPrices rows={prices.data.rows} onOpen={setSite} /> : null}

      {d && d.total > 0 ? (
        <nav className="flex items-center gap-3" aria-label="Pages">
          <span className="flex-1 text-sm fd-muted">
            Showing {(now.p - 1) * d.pageSize + 1}–{Math.min(d.total, now.p * d.pageSize)} of {d.total}
          </span>
          {pages > 1 ? (
            <>
              <button type="button" className="fd-btn fd-btn-secondary" disabled={now.p <= 1} onClick={() => change({ p: now.p - 1 })}>
                Previous
              </button>
              <button type="button" className="fd-btn fd-btn-secondary" disabled={now.p >= pages} onClick={() => change({ p: now.p + 1 })}>
                Next
              </button>
            </>
          ) : null}
        </nav>
      ) : null}

      <SheetLayer>
        {filters ? (
          <JaaFilters
            parish={now.parish}
            company={view === "stations" ? st.company : undefined}
            sort={view === "stations" ? st.sort : undefined}
            badge={view === "stations" && askMatch ? st.badge : undefined}
            parishes={parishes}
            companies={list.data?.companies}
            total={d?.total ?? 0}
            onChange={change}
            onReset={reset}
            onClose={() => setFilters(false)}
          />
        ) : null}
        {site ? <JaaSiteSheet id={site} at={at} canAnswer={canAnswer} canAdd={canAdd} onMove={setSite} onClose={() => setSite(null)} onAnswered={answered} onOpenStation={openStation} /> : null}
        {uploading ? <UploadDialog onClose={closeUpload} onSaved={uploaded} /> : null}
        {pull.open ? (
          <PullDialog
            busy={pull.busy}
            answer={pull.answer}
            refused={o?.pull?.login === "refused"}
            canSet={canSet}
            onClose={closePull}
            onAgain={() => void getThem()}
            onUpload={() => {
              closePull();
              setUploading(true);
            }}
            onSettings={() => {
              closePull();
              setSettings(true);
            }}
            onAnswered={(r) => {
              closePull();
              setToast(r ? savedLine(r) : "Not saved. The earlier prices stay.");
              refresh();
              void client.invalidateQueries({ queryKey: ["fuel-overview"] });
            }}
          />
        ) : null}
        {settings ? (
          <JaaSettingsSheet
            onClose={() => setSettings(false)}
            onSaved={(message) => {
              setToast(message);
              refresh();
              void client.invalidateQueries({ queryKey: ["fuel-overview"] });
            }}
          />
        ) : null}
        <Toast text={toast} onDone={() => setToast(null)} />
      </SheetLayer>
    </FuelPage>
  );
}

function Tiles({ tiles }: { tiles: { id: string; label: string; colour: string; n: number | undefined; on: boolean; pick: () => void }[] }) {
  return (
    <div className="jl-tiles" data-five={tiles.length > 4 || undefined} style={{ "--jl-n": tiles.length } as React.CSSProperties} role="group" aria-label="Filter">
      {tiles.map((t) => (
        <button key={t.id} type="button" className="jl-tile" aria-pressed={t.on} onClick={t.pick}>
          <span className="fd-num jl-n">{t.n ?? "—"}</span>
          <span className="jl-l fd-board-muted text-sm">{t.label}</span>
          <span className="jl-bar" style={{ background: t.colour }} aria-hidden />
        </button>
      ))}
    </div>
  );
}
