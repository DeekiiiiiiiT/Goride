// Prices → To review (plan §5.5). Desktop screen 18, phone the same; filters and pages on the server.
// Keys A (approve), R (reject), G (set grade) and Enter (open) act only on the row that has focus.
import { useCallback, useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, ChevronLeft, ChevronRight, ListChecks, Search, SlidersHorizontal, X } from "lucide-react";
import { ListSkeleton, LoadError, MoreMenu, NoMatch, SheetLayer, StateCard, gradeColour, gradeLabel } from "../fuel-kit/FuelKit";
import {
  GRADE_CHOICES,
  REAL_GRADES,
  REASON_CHOICES,
  SOURCE_CHOICES,
  bulkReview,
  day,
  decide,
  jmd,
  priceKeys,
  reasonWord,
  reporterName,
  setGrade,
  signed,
  useReview,
  type ReviewFilters,
  type ReviewRow,
} from "./pricesApi";
import { PriceReportSheet } from "./PriceReportSheet";

const EMPTY: ReviewFilters = { source: "", reason: "", grade: "", parish: "", q: "", page: 1 };
const keyOf = (r: { source: string; report_id: string }) => `${r.source}:${r.report_id}`;

function readUrl(): { filters: ReviewFilters; report: string | null } {
  const q = new URLSearchParams(window.location.search);
  return {
    filters: {
      source: q.get("source") || "",
      reason: q.get("reason") || "",
      grade: q.get("grade") || "",
      parish: q.get("parish") || "",
      q: q.get("q") || "",
      page: Math.max(1, Number(q.get("p")) || 1),
    },
    report: q.get("report"),
  };
}

function writeUrl(f: ReviewFilters, report: string | null) {
  const url = new URL(window.location.href);
  const q = url.searchParams;
  const set = (k: string, v: string | null) => (v ? q.set(k, v) : q.delete(k));
  set("source", f.source);
  set("reason", f.reason);
  set("grade", f.grade);
  set("parish", f.parish);
  set("q", f.q);
  set("p", f.page > 1 ? String(f.page) : null);
  set("report", report);
  window.history.replaceState(window.history.state, "", `${url.pathname}?${q.toString()}`);
}

/** The colour on a row's left edge: red for a big jump, amber for unusual, grey otherwise. */
function edgeTone(r: ReviewRow) {
  if (r.reasons.includes("BIG_CHANGE") || r.reasons.includes("OUT_OF_BOUNDS")) return "hot";
  if (r.reasons.includes("UNUSUAL_FOR_STATION") || r.reasons.includes("MAD_OUTLIER")) return "warm";
  return "calm";
}

function gapLine(r: ReviewRow) {
  const parts: string[] = [];
  if (r.benchmark != null) parts.push(`${signed(r.price_per_litre - r.benchmark)} vs benchmark`);
  if (r.last_published != null) parts.push(`${signed(r.price_per_litre - r.last_published)} vs last`);
  return parts.join(" · ");
}

export function PricesReview({ canCheck, onToast, onOpenStation }: { canCheck: boolean; onToast: (m: string) => void; onOpenStation: (placeId: string) => void }) {
  const start = useMemo(readUrl, []);
  const [filters, setFilters] = useState<ReviewFilters>(start.filters);
  const [search, setSearch] = useState(start.filters.q);
  const [open, setOpen] = useState<string | null>(start.report);
  const [openRow, setOpenRow] = useState<ReviewRow | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [sheet, setSheet] = useState<null | "filters" | "grade" | "bulk-grade">(null);
  const [gradeFor, setGradeFor] = useState<ReviewRow | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const client = useQueryClient();
  const list = useReview(filters);
  const d = list.data;
  const rows = useMemo(() => d?.items ?? [], [d]);
  const pages = d ? Math.max(1, Math.ceil((Number(d.total) || 0) / (d.pageSize || 25))) : 1;
  const activeCount = (["source", "reason", "grade", "parish"] as const).filter((k) => filters[k]).length;

  useEffect(() => writeUrl(filters, open), [filters, open]);
  useEffect(() => {
    if (search === filters.q) return;
    const t = setTimeout(() => setFilters((f) => ({ ...f, q: search.trim(), page: 1 })), 300);
    return () => clearTimeout(t);
  }, [search, filters.q]);
  useEffect(() => {
    if (d && !list.isPlaceholderData && filters.page > pages) setFilters((f) => ({ ...f, page: pages }));
  }, [d, list.isPlaceholderData, filters.page, pages]);
  // Keep the open report's row even after the list refreshes without it.
  useEffect(() => {
    if (!open) return setOpenRow(null);
    const r = rows.find((x) => keyOf(x) === open);
    if (r) setOpenRow(r);
    else if (d && !list.isPlaceholderData && !openRow) setOpen(null);
  }, [open, rows, d, list.isPlaceholderData, openRow]);

  const update = (patch: Partial<ReviewFilters>) => setFilters((f) => ({ ...f, ...patch, page: patch.page ?? 1 }));
  const reset = () => {
    setSearch("");
    setFilters(EMPTY);
  };
  const refresh = useCallback(() => {
    void client.invalidateQueries({ queryKey: priceKeys.all });
    void client.invalidateQueries({ queryKey: ["fuel-overview"] });
  }, [client]);
  const stopSelecting = () => {
    setSelecting(false);
    setSelected([]);
  };

  async function act(r: ReviewRow, what: "approve" | "reject") {
    setBusy(keyOf(r));
    try {
      await decide(r, what);
      onToast(what === "approve" ? "Approved." : "Rejected.");
      refresh();
    } catch (e) {
      onToast(e instanceof Error ? e.message : "Couldn't save. Nothing was changed.");
    } finally {
      setBusy(null);
    }
  }

  async function grade(r: ReviewRow, g: string) {
    setBusy(keyOf(r));
    try {
      await setGrade(r, g);
      onToast("Grade set. The report was checked again.");
      setSheet(null);
      refresh();
    } catch (e) {
      onToast(e instanceof Error ? e.message : "Couldn't save. Nothing was changed.");
    } finally {
      setBusy(null);
    }
  }

  async function bulk(action: { decision?: "approve" | "reject"; grade?: string }) {
    const picked = rows.filter((r) => selected.includes(keyOf(r)));
    if (!picked.length) return;
    setBusy("bulk");
    try {
      const r = await bulkReview(picked, action);
      const verb = action.grade ? "set to the new grade" : action.decision === "approve" ? "approved" : "rejected";
      onToast(`${r.done} ${verb}.${r.failed.length ? ` ${r.failed.length} couldn't be saved.` : ""}`);
      setSheet(null);
      stopSelecting();
      refresh();
    } catch (e) {
      onToast(e instanceof Error ? e.message : "Couldn't save. Nothing was changed.");
    } finally {
      setBusy(null);
    }
  }

  function onRowKey(e: KeyboardEvent<HTMLLIElement>, r: ReviewRow) {
    // Only the focused row itself: never a key typed into a field or pressed on a button inside it.
    if (e.target !== e.currentTarget || e.altKey || e.ctrlKey || e.metaKey) return;
    const k = e.key.toLowerCase();
    if (k === "enter") {
      e.preventDefault();
      setOpen(keyOf(r));
      return;
    }
    if (!canCheck || busy) return;
    if (k === "a" && r.grade !== "unknown") {
      e.preventDefault();
      void act(r, "approve");
    } else if (k === "r") {
      e.preventDefault();
      void act(r, "reject");
    } else if (k === "g") {
      e.preventDefault();
      setGradeFor(r);
      setSheet("grade");
    }
  }

  const toggle = (k: string) => setSelected((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]));
  const parishes = d?.parishes ?? [];
  const noFilters = !activeCount && !filters.q;

  return (
    <>
      <section className="fd-card fd-panel !p-4 md:!p-5 space-y-3 relative z-20" aria-label="Search and filters">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-2 max-md:hidden" role="group" aria-label="Source">
            {SOURCE_CHOICES.map((s) => (
              <button key={s.v || "all"} type="button" className="fd-chip" aria-pressed={filters.source === s.v} onClick={() => update({ source: s.v })}>
                {s.l}
              </button>
            ))}
          </div>
          <span className="contents max-md:hidden">
            <PillSelect label="Reason" value={filters.reason} choices={REASON_CHOICES} onPick={(v) => update({ reason: v })} />
            <PillSelect label="Grade" value={filters.grade} choices={GRADE_CHOICES} onPick={(v) => update({ grade: v })} />
            <PillSelect label="Parish" value={filters.parish} choices={[{ v: "", l: "All" }, ...parishes.map((p) => ({ v: p.pcode, l: p.name }))]} onPick={(v) => update({ parish: v })} />
          </span>
          <label className="fd-search flex-1 min-w-[200px]">
            <Search size={20} aria-hidden />
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search station" aria-label="Search station" />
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
          {canCheck ? (
            <>
              <button type="button" className="fd-chip max-md:hidden" aria-pressed={selecting} onClick={() => (selecting ? stopSelecting() : setSelecting(true))}>
                <ListChecks size={18} /> {selecting ? "Stop selecting" : "Select"}
              </button>
              <span className="md:hidden">
                <MoreMenu items={[{ label: selecting ? "Stop selecting" : "Select", onPick: () => (selecting ? stopSelecting() : setSelecting(true)) }]} />
              </span>
            </>
          ) : null}
        </div>
      </section>

      {list.isError && !d ? (
        <LoadError what="price reports" onRetry={() => void list.refetch()} busy={list.isFetching} />
      ) : !d ? (
        <ListSkeleton label="Loading price reports" rows={5} />
      ) : rows.length === 0 ? (
        noFilters ? (
          <StateCard tone="success" icon={<Check size={28} />} title="All caught up" text="No price reports are waiting for review." />
        ) : (
          <NoMatch onReset={reset} what="reports" />
        )
      ) : (
        <section aria-label="Price reports to review" className="space-y-3">
          {list.isError ? (
            <p role="alert" className="text-sm font-semibold" style={{ color: "var(--fd-danger)" }}>
              Couldn't refresh. Showing the last list.
            </p>
          ) : null}
          <ul className="space-y-3">
            {rows.map((r) => {
              const k = keyOf(r);
              return (
                <ReviewItem
                  key={k}
                  r={r}
                  canCheck={canCheck}
                  selecting={selecting}
                  on={selected.includes(k)}
                  busy={busy === k || busy === "bulk"}
                  onToggle={() => toggle(k)}
                  onOpen={() => (selecting ? toggle(k) : setOpen(k))}
                  onKey={(e) => onRowKey(e, r)}
                  onApprove={() => void act(r, "approve")}
                  onReject={() => void act(r, "reject")}
                  onGrade={() => {
                    setGradeFor(r);
                    setSheet("grade");
                  }}
                />
              );
            })}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-sm fd-muted">
              {(filters.page - 1) * d.pageSize + 1}–{(filters.page - 1) * d.pageSize + rows.length} of {d.total}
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

      {selecting ? (
        <div className="fd-selectbar" role="region" aria-label="Selected reports">
          <div className="flex items-center gap-3">
            <button type="button" className="fd-select-x" aria-label="Stop selecting" onClick={stopSelecting}>
              <X size={20} />
            </button>
            <strong className="text-lg flex-1">{selected.length} selected</strong>
            <button
              type="button"
              className="fd-select-btn"
              onClick={() => setSelected(selected.length === rows.length ? [] : rows.map(keyOf))}
            >
              {selected.length === rows.length ? "Clear" : "All on page"}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="fd-select-btn" disabled={!selected.length || !!busy} onClick={() => setSheet("bulk-grade")}>
              Set grade
            </button>
            <button type="button" className="fd-select-btn" disabled={!selected.length || !!busy} onClick={() => void bulk({ decision: "reject" })}>
              Reject
            </button>
            <button type="button" className="fd-btn fd-btn-primary max-md:flex-1" disabled={!selected.length || !!busy} onClick={() => void bulk({ decision: "approve" })}>
              <Check size={18} /> {busy === "bulk" ? "Saving…" : "Approve"}
            </button>
          </div>
        </div>
      ) : null}

      <SheetLayer>
        {sheet === "filters" ? (
          <FilterSheet
            filters={filters}
            parishes={parishes}
            total={d?.total}
            onApply={(f) => {
              setFilters({ ...f, page: 1 });
              setSheet(null);
            }}
            onClose={() => setSheet(null)}
          />
        ) : null}
        {sheet === "grade" && gradeFor ? (
          <GradeSheet
            title={`Set grade · ${gradeFor.place_name ?? "Station"}`}
            current={gradeFor.grade}
            busy={!!busy}
            onClose={() => setSheet(null)}
            onPick={(g) => void grade(gradeFor, g)}
          />
        ) : null}
        {sheet === "bulk-grade" ? (
          <GradeSheet title={`Set grade · ${selected.length} reports`} current="" busy={!!busy} onClose={() => setSheet(null)} onPick={(g) => void bulk({ grade: g })} />
        ) : null}
        {open && openRow ? (
          <PriceReportSheet
            row={openRow}
            canCheck={canCheck}
            onClose={() => setOpen(null)}
            onDone={(message) => {
              onToast(message);
              setOpen(null);
              refresh();
            }}
            onOpenStation={onOpenStation}
          />
        ) : null}
      </SheetLayer>
    </>
  );
}

function ReviewItem({
  r,
  canCheck,
  selecting,
  on,
  busy,
  onToggle,
  onOpen,
  onKey,
  onApprove,
  onReject,
  onGrade,
}: {
  r: ReviewRow;
  canCheck: boolean;
  selecting: boolean;
  on: boolean;
  busy: boolean;
  onToggle: () => void;
  onOpen: () => void;
  onKey: (e: KeyboardEvent<HTMLLIElement>) => void;
  onApprove: () => void;
  onReject: () => void;
  onGrade: () => void;
}) {
  const unknown = r.grade === "unknown";
  const name = r.place_name ?? "No station";
  const gap = gapLine(r);
  const who = `${reporterName(r.source, r.reporter_code)}${r.trust != null ? ` · trust ${Number(r.trust).toFixed(2)}` : ""}`;
  const chips = r.reasons.map((c) => (
    <span key={c} className="pr-reason" data-reason={c}>
      {reasonWord(c, r)}
    </span>
  ));
  const buttons: ReactNode =
    canCheck && !selecting ? (
      unknown ? (
        <button type="button" className="fd-btn fd-btn-ghost pr-act" onClick={onGrade} disabled={busy}>
          Set grade
        </button>
      ) : (
        <>
          <button type="button" className="fd-btn fd-btn-ghost pr-act" onClick={onReject} disabled={busy} aria-label={`Reject ${name}, ${gradeLabel(r.grade)}`}>
            Reject
          </button>
          <button type="button" className="fd-btn pr-approve pr-act" onClick={onApprove} disabled={busy} aria-label={`Approve ${name}, ${gradeLabel(r.grade)}`}>
            Approve
          </button>
        </>
      )
    ) : null;
  return (
    <li
      className="pr-row"
      data-edge={edgeTone(r)}
      data-on={on || undefined}
      tabIndex={0}
      onKeyDown={onKey}
      aria-label={`${name}, ${gradeLabel(r.grade)}, ${jmd(r.price_per_litre)}`}
      aria-keyshortcuts={canCheck ? "A R G Enter" : "Enter"}
    >
      {selecting ? <input type="checkbox" className="pr-check" checked={on} onChange={onToggle} aria-label={`Select ${name}, ${gradeLabel(r.grade)}`} /> : null}
      {/* Desktop: one row */}
      <div className="pr-cols max-lg:hidden">
        <button type="button" className="pr-open min-w-0 text-left" onClick={onOpen} tabIndex={-1}>
          <span className="block truncate text-[19px] font-semibold">{name}</span>
          <span className="block truncate fd-muted">{gradeLabel(r.grade)}</span>
        </button>
        <button type="button" className="pr-open text-left" onClick={onOpen} tabIndex={-1}>
          <span className="block fd-num text-[19px] font-bold tabular-nums">{jmd(r.price_per_litre)}</span>
          {gap ? <span className="block text-sm fd-muted tabular-nums">{gap}</span> : null}
        </button>
        <span className="flex flex-wrap gap-1.5">{chips}</span>
        <span className="min-w-0 text-right">
          <span className="block truncate text-[15px]">{who}</span>
          <span className="block text-sm fd-muted">{day(r.reported_at)}</span>
        </span>
        <span className="flex justify-end gap-2">{buttons}</span>
      </div>
      {/* Phone and tablet: a card */}
      <div className="pr-card lg:hidden">
        <button type="button" className="pr-open w-full text-left" onClick={onOpen} tabIndex={-1}>
          <span className="flex items-start gap-3">
            <span className="flex-1 min-w-0">
              <span className="block text-[19px] font-semibold leading-snug">{name}</span>
              <span className="block fd-muted">
                {gradeLabel(r.grade)} · {day(r.reported_at)}
              </span>
            </span>
            <span className="flex flex-col items-end gap-1">{chips}</span>
          </span>
          <span className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="fd-num text-[30px] font-bold tabular-nums">{jmd(r.price_per_litre)}</span>
            {r.benchmark != null && !unknown ? (
              <span className="pr-gap text-sm font-semibold tabular-nums" data-up={r.price_per_litre >= r.benchmark || undefined}>
                {signed(r.price_per_litre - r.benchmark)} vs benchmark
              </span>
            ) : null}
          </span>
          <span className="mt-1 block fd-muted">{who.replace(/^(Fleet|Plug) reporter/, "Reporter")}</span>
        </button>
        {buttons ? <div className={`mt-3 grid gap-3 ${unknown ? "grid-cols-1" : "grid-cols-2"}`}>{buttons}</div> : null}
      </div>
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

function Sheet({ title, onClose, children, foot }: { title: string; onClose: () => void; children: ReactNode; foot?: ReactNode }) {
  useEffect(() => {
    const esc = (e: globalThis.KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <>
      <div className="fd-overlay" onClick={onClose} aria-hidden />
      <section className="fd-sheet fd-sheet-small" role="dialog" aria-modal="true" aria-label={title}>
        <div className="fd-grabber" aria-hidden />
        <header className="fd-sheet-head">
          <h2 className="flex-1 text-2xl font-extrabold fd-heading">{title}</h2>
          <button type="button" className="fd-icon-btn" aria-label="Close" onClick={onClose}>
            <X size={20} />
          </button>
        </header>
        <div className="fd-sheet-body">{children}</div>
        {foot ? <footer className="fd-sheet-foot">{foot}</footer> : null}
      </section>
    </>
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

/** Phone: every filter in one sheet; the list changes only when "Show reports" is pressed. */
function FilterSheet({
  filters,
  parishes,
  total,
  onApply,
  onClose,
}: {
  filters: ReviewFilters;
  parishes: { pcode: string; name: string }[];
  total?: number;
  onApply: (f: ReviewFilters) => void;
  onClose: () => void;
}) {
  const [f, setF] = useState(filters);
  const set = (patch: Partial<ReviewFilters>) => setF((cur) => ({ ...cur, ...patch }));
  const changed = JSON.stringify(f) !== JSON.stringify(filters);
  return (
    <Sheet
      title="Filters"
      onClose={onClose}
      foot={
        <>
          <button type="button" className="fd-btn fd-btn-secondary" onClick={() => setF({ ...f, source: "", reason: "", grade: "", parish: "" })}>
            Reset
          </button>
          <button type="button" className="fd-btn fd-btn-primary fd-btn-wide" onClick={() => onApply(f)}>
            {changed || total == null ? "Show reports" : `Show ${total} reports`}
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <ChipRow label="Source" value={f.source} choices={SOURCE_CHOICES} onPick={(v) => set({ source: v })} />
        <ChipRow label="Reason" value={f.reason} choices={REASON_CHOICES} onPick={(v) => set({ reason: v })} />
        <ChipRow label="Grade" value={f.grade} choices={GRADE_CHOICES} onPick={(v) => set({ grade: v })} />
        <label className="fd-selectrow">
          <span className="font-semibold">Parish</span>
          <select value={f.parish} onChange={(e) => set({ parish: e.target.value })}>
            <option value="">All parishes</option>
            {parishes.map((p) => (
              <option key={p.pcode} value={p.pcode}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      </div>
    </Sheet>
  );
}

export function GradeSheet({ title, current, busy, onClose, onPick }: { title: string; current: string; busy: boolean; onClose: () => void; onPick: (grade: string) => void }) {
  const [pick, setPick] = useState(current && current !== "unknown" ? current : "");
  return (
    <Sheet
      title={title}
      onClose={onClose}
      foot={
        <button type="button" className="fd-btn fd-btn-primary fd-btn-wide" disabled={!pick || pick === current || busy} onClick={() => onPick(pick)}>
          {busy ? "Saving…" : "Set grade"}
        </button>
      }
    >
      <p className="fd-muted mb-3">The report is checked again with the new grade.</p>
      <div className="space-y-2">
        {REAL_GRADES.map((g) => (
          <label key={g.v} className="fd-choice" data-on={pick === g.v || undefined}>
            <input type="radio" name="grade" className="fd-radio" checked={pick === g.v} onChange={() => setPick(g.v)} />
            <span className="pr-gradebar" style={{ background: gradeColour(g.v) }} aria-hidden />
            <span className="flex-1">{g.l}</span>
          </label>
        ))}
      </div>
    </Sheet>
  );
}
