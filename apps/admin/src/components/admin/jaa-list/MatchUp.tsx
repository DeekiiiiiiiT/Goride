// Match up (docs/plans/dominion-jaa.md §18): our verified stations with JAA's station beside each one.
// Look: the owner's Stitch "Roam Dominion JAA Match up", web and phone. Nothing is matched without a press.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Ban, Check, ChevronLeft, ChevronRight, Fuel, Link2, ShieldCheck, Undo2, Unlink } from "lucide-react";
import { SheetLayer, StateCard, NoMatch } from "../fuel-kit/FuelKit";
import { MatchBench } from "./MatchBench";
import { matchAct, saveMatches, type MatchGroup, type MatchList, type MatchOffer, type MatchRow } from "./jaaApi";
import { plural, tidyWords, when } from "./jaaFormat";
import { GROUPS, brandWords, countGroups, findMine, firstOpen, hint, splitAddress, startsTicked } from "./matchRules";
import "./matchUp.css";

/** group "": the first one with something left. show: a filter inside Done. */
export type MatchView = { group: MatchGroup | ""; show: "" | "matched" | "not"; station: string | null; q: string; p: number };
const PAGE = 25;

export function useNarrow() {
  const ask = () => typeof window.matchMedia === "function" && window.matchMedia("(max-width: 767px)").matches;
  const [narrow, setNarrow] = useState(ask);
  useEffect(() => {
    const on = () => setNarrow(ask());
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return narrow;
}

export function MatchUp({
  data,
  v,
  canAnswer,
  search,
  onView,
  onToast,
  onClearSearch,
  onOthers,
}: {
  data: MatchList;
  v: MatchView;
  canAnswer: boolean;
  /** The page's own search box (on phone it is in the top bar). */
  search: ReactNode;
  onView: (next: Partial<MatchView>) => void;
  onToast: (text: string) => void;
  onClearSearch: () => void;
  onOthers: () => void;
}) {
  const client = useQueryClient();
  const narrow = useNarrow();
  const counts = useMemo(() => countGroups(data.rows), [data.rows]);
  const group = v.group || firstOpen(counts);
  const inGroup = useMemo(() => data.rows.filter((r) => r.group === group), [data.rows, group]);
  const shown = useMemo(
    () => findMine(inGroup, v.q).filter((r) => group !== "done" || !v.show || (v.show === "matched") === Boolean(r.answer?.matched)),
    [inGroup, v.q, v.show, group],
  );
  /** Ticks the person changed from how they started. */
  const [flipped, setFlipped] = useState<ReadonlySet<string>>(new Set());
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const isTicked = (r: MatchRow) => startsTicked(r) !== flipped.has(r.id);
  const ticked = group === "same" ? shown.filter(isTicked) : [];

  // Same address opens as a list; Maybe and No match go straight to one station on a wide screen.
  const chosen = shown.find((r) => r.id === v.station) ?? null;
  const open = group === "done" ? null : (chosen ?? (narrow || group === "same" ? null : (shown[0] ?? null)));
  const i = open ? shown.indexOf(open) : -1;
  useEffect(() => setError(""), [open?.id, group]);
  // A station opened from a saved address may have moved to another group since.
  useEffect(() => {
    if (!v.station || inGroup.some((r) => r.id === v.station)) return;
    const r = data.rows.find((x) => x.id === v.station);
    onView(r && r.group !== "done" ? { group: r.group, station: r.id } : { station: null });
  }, [v.station, inGroup, data.rows, onView]);

  const refresh = useCallback(async () => {
    void client.invalidateQueries({ queryKey: ["station-register"] });
    void client.invalidateQueries({ queryKey: ["fuel-overview"] });
    await client.invalidateQueries({ queryKey: ["jaa"] });
  }, [client]);

  const run = async (what: string, work: () => Promise<string>, after?: () => void) => {
    if (busy) return;
    setBusy(what);
    setError("");
    try {
      const message = await work();
      after?.();
      await refresh();
      onToast(message);
    } catch (e) {
      const why = e instanceof Error ? e.message : "Couldn't save. Nothing was changed.";
      setError(why);
      await refresh();
      // Someone else answered it: the station leaves this list, so the reason goes with the person, not the station.
      const fresh = client.getQueryData<MatchList>(["jaa", "match"])?.rows ?? [];
      const moved = (r: MatchRow) => fresh.find((x) => x.id === r.id)?.group !== r.group;
      if (what === "bulk" ? ticked.every(moved) : open && moved(open)) {
        setConfirm(false);
        setError("");
        onToast(why);
      }
    } finally {
      setBusy(null);
    }
  };
  /** On to the next station; after the last one, whichever group still has work. */
  const moveOn = () => {
    const next = shown[i + 1] ?? shown[i - 1] ?? null;
    onView(next ? { station: next.id } : { station: null, group: v.q ? group : "" });
  };
  const matchTicked = () =>
    run(
      "bulk",
      async () => {
        const r = await saveMatches(ticked.map((x) => ({ place: x.id, site: x.offers[0].id })), true);
        return r.failed.length ? `Matched ${plural(r.matched, "station")}. ${plural(r.failed.length, "station")} changed and ${r.failed.length === 1 ? "wasn't" : "weren't"} matched.` : `Matched ${plural(r.matched, "station")}.`;
      },
      () => {
        setConfirm(false);
        setFlipped(new Set());
        onView({ group: "", station: null, p: 1 });
      },
    );
  const undo = (r: MatchRow) =>
    run(r.id, async () => {
      await matchAct(r.id, "undo");
      return r.answer?.added ? "Undone. The station you added stays in Stations." : `Undone. ${r.name} is waiting again.`;
    });

  const bench = open ? (
    <MatchBench
      key={open.id}
      row={open}
      at={{ n: i + 1, total: shown.length }}
      narrow={narrow}
      busy={Boolean(busy)}
      error={error}
      canAnswer={canAnswer}
      onBack={narrow || group === "same" ? () => onView({ station: null }) : undefined}
      onPrev={i > 0 ? () => onView({ station: shown[i - 1].id }) : undefined}
      onNext={i < shown.length - 1 ? () => onView({ station: shown[i + 1].id }) : undefined}
      onSkip={shown.length > 1 ? () => onView({ station: shown[(i + 1) % shown.length].id }) : undefined}
      onSame={(o: MatchOffer) =>
        void run("one", async () => {
          await saveMatches([{ place: open.id, site: o.id }]);
          return `${open.name} is matched.`;
        }, moveOn)
      }
      onNo={(sites) =>
        void run("one", async () => {
          await matchAct(open.id, "no", sites);
          return `Noted. ${open.name} isn't ${sites.length > 1 ? "any of those" : "that one"}.`;
        }, moveOn)
      }
      onNotListed={() =>
        void run("one", async () => {
          await matchAct(open.id, "not-listed");
          return `${open.name} isn't on JAA.`;
        }, moveOn)
      }
      onAgain={() =>
        void run("one", async () => {
          await matchAct(open.id, "again");
          return "They're back as suggestions.";
        })
      }
    />
  ) : null;

  if (!data.rows.length) return <StateCard tone="muted" icon={<Fuel size={28} />} title="No verified stations yet" text="Verify a station in Stations and it shows here." />;
  if (group === "done" && !v.group && counts.done === data.rows.length) {
    const matched = data.rows.filter((r) => r.answer?.matched).length;
    return (
      <div className="mu-all">
        <span className="mu-link mu-link-big" data-on="">
          <Link2 size={36} aria-hidden />
        </span>
        <h2>All your stations are done</h2>
        <dl className="mu-sum">
          <div>
            <dd className="fd-num" data-tone="ok">{matched}</dd>
            <dt>Matched</dt>
          </div>
          <div>
            <dd className="fd-num">{data.rows.length - matched}</dd>
            <dt>Not on JAA</dt>
          </div>
          <div>
            <dd className="fd-num" data-tone="ok">{data.others}</dd>
            <dt>Other JAA stations</dt>
          </div>
        </dl>
        <div className="mu-all-btns">
          <button type="button" className="fd-btn fd-btn-primary" onClick={onOthers}>
            See JAA's other stations
          </button>
          <button type="button" className="fd-btn fd-btn-secondary" onClick={() => onView({ group: "done" })}>
            See what's matched
          </button>
        </div>
      </div>
    );
  }

  const none = shown.length ? null : inGroup.length ? (
    <NoMatch
      onReset={() => {
        onClearSearch();
        onView({ show: "", q: "" });
      }}
    />
  ) : (
    <StateCard tone={group === "done" ? "muted" : "success"} icon={group === "done" ? <Link2 size={28} /> : <Check size={30} />} title={group === "done" ? "Nothing matched yet" : "Nothing left here"} text={group === "done" ? "Your answers show here." : `No stations under ${GROUPS.find((g) => g.id === group)!.label}.`}>
      {counts.done < data.rows.length ? (
        <button type="button" className="fd-btn fd-btn-primary" onClick={() => onView({ group: "", station: null })}>
          Go to {GROUPS.find((g) => g.id === firstOpen(counts))!.label}
        </button>
      ) : null}
    </StateCard>
  );

  // One station at a time: a list on the left and the bench on the right.
  if (!narrow && (open || group === "maybe" || group === "none")) {
    return (
      <div className="mu-split">
        <div className="mu-rail">
          {search}
          {shown.length ? (
            <ul aria-label="Your stations">
              {shown.map((r) => {
                const h = group === "maybe" ? hint(r) : null;
                return (
                  <li key={r.id}>
                    <button type="button" className="mu-railrow" aria-current={r.id === open?.id ? "true" : undefined} onClick={() => onView({ station: r.id })}>
                      <span className="fd-heading">{r.name}</span>
                      <span className="fd-muted">{r.address ?? r.parish ?? "No address"}</span>
                      {h?.warn ? <span className="mu-mark" data-same="no">{h.text}</span> : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
        <div className="min-w-0">{bench ?? none}</div>
      </div>
    );
  }

  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const p = Math.min(v.p, pages);
  const page = narrow ? shown : shown.slice((p - 1) * PAGE, p * PAGE);
  const allOn = shown.length > 0 && ticked.length === shown.length;
  const tickAll = () => setFlipped((was) => {
    const next = new Set(was);
    for (const r of shown) if (startsTicked(r) === allOn) next.add(r.id);
    else next.delete(r.id);
    return next;
  });
  const tick = (r: MatchRow) => setFlipped((was) => {
    const next = new Set(was);
    if (!next.delete(r.id)) next.add(r.id);
    return next;
  });

  return (
    <>
      {inGroup.length ? (
        <div className={`mu-tools fd-glass ${group === "same" || group === "done" ? "" : "max-md:!hidden"}`}>
          {group === "same" && canAnswer ? (
            <label className="mu-all-tick">
              <input type="checkbox" checked={allOn} ref={(el) => void (el && (el.indeterminate = ticked.length > 0 && !allOn))} onChange={tickAll} disabled={!shown.length} />
              All {shown.length}
            </label>
          ) : null}
          {group === "done" ? (
            <div className="flex gap-2 overflow-x-auto" role="group" aria-label="Show">
              {(["", "matched", "not"] as const).map((x) => (
                <button key={x} type="button" className="fd-chip shrink-0" aria-pressed={v.show === x} onClick={() => onView({ show: x, p: 1 })}>
                  {x === "" ? "All" : x === "matched" ? "Matched" : "Not on JAA"} {inGroup.filter((r) => !x || (x === "matched") === Boolean(r.answer?.matched)).length}
                </button>
              ))}
            </div>
          ) : null}
          <div className="mu-search max-md:hidden">{search}</div>
        </div>
      ) : null}
      {none}
      {!confirm && !narrow && error ? <p className="mu-err" role="alert">{error}</p> : null}
      {narrow && !open && !confirm && error ? <p className="mu-err" role="alert">{error}</p> : null}

      {page.length && (group === "same" || group === "done") ? (
        <div>
          <div className="mu-heads max-md:hidden" data-tick={group === "same" && canAnswer ? "" : undefined} aria-hidden>
            <span>Your station</span>
            <span>JAA's station</span>
          </div>
          <ul className="space-y-2.5" aria-label={group === "same" ? "Stations with the same address" : "Answered stations"}>
            {page.map((r) => (
              <li key={r.id} className="mu-pair" data-kind={group}>
                {group === "same" ? (
                  <SamePair r={r} on={isTicked(r)} canAnswer={canAnswer} narrow={narrow} onTick={() => tick(r)} onCompare={() => onView({ station: r.id })} />
                ) : (
                  <DonePair r={r} canAnswer={canAnswer} busy={busy === r.id} off={Boolean(busy)} onUndo={() => void undo(r)} />
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {narrow && page.length && (group === "maybe" || group === "none") ? (
        <ul className="space-y-3" aria-label="Your stations">
          {page.map((r) => {
            const h = hint(r);
            return (
              <li key={r.id}>
                <button type="button" className="mu-card" onClick={() => onView({ station: r.id })}>
                  <span className="mu-card-icon" aria-hidden>
                    <Fuel size={22} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="fd-heading block font-bold break-words">{r.name}</span>
                    <span className="block fd-muted text-sm">{r.address ?? r.parish ?? "No address"}</span>
                    {h ? <span className="mu-mark mt-1.5" data-same={h.warn ? "no" : "yes"}>{h.text}</span> : null}
                  </span>
                  <ChevronRight size={20} className="shrink-0" aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}

      {!narrow && pages > 1 ? (
        <nav className="flex items-center gap-3" aria-label="Pages">
          <span className="flex-1 text-sm fd-muted">
            Showing {(p - 1) * PAGE + 1}–{Math.min(shown.length, p * PAGE)} of {shown.length}
          </span>
          <button type="button" className="fd-btn fd-btn-secondary" disabled={p <= 1} onClick={() => onView({ p: p - 1 })}>
            <ChevronLeft size={18} aria-hidden /> Previous
          </button>
          <button type="button" className="fd-btn fd-btn-secondary" disabled={p >= pages} onClick={() => onView({ p: p + 1 })}>
            Next <ChevronRight size={18} aria-hidden />
          </button>
        </nav>
      ) : null}

      {group === "same" && canAnswer && shown.length ? (
        <div className="mu-bar">
          <span className="fd-heading flex-1 font-bold max-md:hidden">{ticked.length} ticked</span>
          <button type="button" className="fd-btn fd-btn-primary" disabled={!ticked.length || Boolean(busy)} onClick={() => setConfirm(true)}>
            <Link2 size={18} aria-hidden /> {ticked.length ? `Match ${plural(ticked.length, "station")}` : "Tick a station"}
          </button>
        </div>
      ) : null}

      <SheetLayer>
        {narrow ? bench : null}
        {confirm ? (
          <ConfirmMatch
            n={ticked.length}
            busy={busy === "bulk"}
            error={error}
            onClose={() => {
              setConfirm(false);
              setError("");
            }}
            onGo={() => void matchTicked()}
          />
        ) : null}
      </SheetLayer>
    </>
  );
}

function Side({ who, name, address, parish, no, extra }: { who: "ours" | "jaa"; name: string; address: string | null; parish: string | null; no: string | null; extra?: ReactNode }) {
  const a = splitAddress(address, no);
  return (
    <div className="mu-side" data-who={who}>
      <span className="sr-only">{who === "ours" ? "Yours: " : "JAA: "}</span>
      <span className="fd-heading block font-bold break-words">{name}</span>
      <span className="mu-line">
        {a.hit ? (
          <span className="mu-mark" data-same="yes">
            <Check size={13} aria-hidden /> {a.hit}
          </span>
        ) : null}
        {extra}
        <span className="fd-muted max-md:hidden">{[a.rest, parish].filter(Boolean).join(" · ")}</span>
      </span>
    </div>
  );
}

function SamePair({ r, on, canAnswer, narrow, onTick, onCompare }: { r: MatchRow; on: boolean; canAnswer: boolean; narrow: boolean; onTick: () => void; onCompare: () => void }) {
  const o = r.offers[0];
  return (
    <>
      {canAnswer ? (
        <label className="mu-tick">
          <input type="checkbox" checked={on} onChange={onTick} aria-label={`Match ${r.name}`} />
        </label>
      ) : null}
      <Side who="ours" name={r.name} address={r.address} parish={r.parish} no={o.street_no} />
      <span className="mu-link" data-on={on ? "" : undefined}>
        <Link2 size={18} aria-hidden />
      </span>
      <Side
        who="jaa"
        name={o.station_name}
        address={tidyWords(o.address)}
        parish={null}
        no={o.street_no}
        extra={
          o.same_brand === false ? (
            <span className="mu-mark" data-same="no">
              <Ban size={13} aria-hidden /> {brandWords(o.brand)}
            </span>
          ) : null
        }
      />
      <button type="button" className={narrow ? "fd-icon-btn mu-compare" : "fd-btn fd-btn-secondary mu-compare"} aria-label={`Compare ${r.name}`} onClick={onCompare}>
        {narrow ? <ChevronRight size={20} aria-hidden /> : "Compare"}
      </button>
    </>
  );
}

function DonePair({ r, canAnswer, busy, off, onUndo }: { r: MatchRow; canAnswer: boolean; busy: boolean; off: boolean; onUndo: () => void }) {
  const a = r.answer!;
  return (
    <>
      <div className="mu-side" data-who="ours">
        <span className="fd-heading block font-bold break-words">{r.name}</span>
        <span className="fd-muted block text-sm max-md:hidden">{r.address ?? r.parish}</span>
      </div>
      <span className="mu-link" data-on={a.matched ? "" : undefined} data-off={a.matched ? undefined : ""}>
        {a.matched ? <Link2 size={18} aria-hidden /> : <Unlink size={18} aria-hidden />}
      </span>
      {a.matched ? (
        <div className="mu-side" data-who="jaa">
          <span className="fd-heading block font-bold break-words">{a.site_name}</span>
          <span className="fd-muted block text-sm max-md:hidden">{tidyWords(a.site_address)}</span>
        </div>
      ) : (
        <div className="mu-empty">
          <span className="fd-pill fd-pill-plain">Not on JAA</span>
        </div>
      )}
      <span className="mu-who fd-muted max-md:hidden">{[a.by, a.at ? when(a.at) : null].filter(Boolean).join(" · ")}</span>
      {canAnswer ? (
        <button type="button" className="fd-btn fd-btn-secondary mu-undo" aria-label={`Undo ${r.name}`} disabled={off} onClick={onUndo}>
          <Undo2 size={18} aria-hidden /> <span className="max-md:hidden">{busy ? "Saving…" : "Undo"}</span>
        </button>
      ) : null}
    </>
  );
}

function ConfirmMatch({ n, busy, error, onClose, onGo }: { n: number; busy: boolean; error: string; onClose: () => void; onGo: () => void }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [busy, onClose]);
  return (
    <>
      <div className="fd-overlay" onClick={busy ? undefined : onClose} aria-hidden />
      <section className="fd-sheet fd-sheet-small" role="dialog" aria-modal="true" aria-labelledby="mu-ok-title">
        <div className="fd-grabber" aria-hidden />
        <div className="fd-sheet-body space-y-3">
          <span className="mu-link mu-link-mid" data-on="">
            <Link2 size={26} aria-hidden />
          </span>
          <h2 id="mu-ok-title" className="text-[26px] font-extrabold">
            Match {plural(n, "station")}?
          </h2>
          <p className="fd-muted">Same street number, street and parish.</p>
          <p className="fd-note" data-tone="info">
            <ShieldCheck size={20} className="shrink-0" aria-hidden /> Your stations' names, pins and details stay as they are.
          </p>
          {error ? (
            <p className="fx-err" role="alert">
              {error}
            </p>
          ) : null}
        </div>
        <footer className="fd-sheet-foot max-md:!flex-col-reverse">
          <button type="button" className="fd-btn fd-btn-secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="fd-btn fd-btn-primary" onClick={onGo} disabled={busy} autoFocus>
            {busy ? "Matching…" : `Match ${plural(n, "station")}`}
          </button>
        </footer>
      </section>
    </>
  );
}
