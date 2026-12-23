// One JAA station: Stitch "JAA station open (looks like one of yours / already answered)".
// Desktop: right drawer. Phone: full screen with the main button at the bottom. Nothing is ever chosen for the person.
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ChevronLeft, ChevronRight, CircleCheck, Link2, Search, Undo2, X } from "lucide-react";
import { ListSkeleton, LoadError } from "../fuel-kit/FuelKit";
import { AddStation } from "../station-database/AddStation";
import { listStations } from "../station-database/stationRegisterApi";
import { getSite, linkSite, sameSite, skipSite, undoSite, type JaaSite, type JaaStatus } from "./jaaApi";
import { BADGE_WORD, SKIP_WORD, STATUS_WORD, addReason, day, fuelOf, money, suggestedName, tidyWords, when } from "./jaaFormat";
import { SkipDialog } from "./SkipDialog";
import "../station-database/dataFixes.css";

const ALL = { q: "", status: "", pcode: "", brand: "", pin: "", source: "", issue: "", sort: "name", dir: "asc" as const, page: 1 };

type Match = { id: string; name: string; address: string | null; parish: string | null; brand: string | null; reason?: string; taken_by?: string | null };

export function JaaSiteSheet({
  id,
  at,
  canAnswer,
  canAdd,
  onMove,
  onClose,
  onAnswered,
  onOpenStation,
}: {
  id: string;
  /** "3 of 168" and what is either side of it in the list. */
  at: { n: number; total: number; prev: string | null; next: string | null } | null;
  canAnswer: boolean;
  canAdd: boolean;
  onMove: (id: string) => void;
  onClose: () => void;
  onAnswered: (message: string, status: JaaStatus) => void;
  onOpenStation: (placeId: string) => void;
}) {
  const site = useQuery({ queryKey: ["jaa", "site", id], queryFn: () => getSite(id), retry: false });
  const s = site.data;
  const [picked, setPicked] = useState<Match | null>(null);
  const [finding, setFinding] = useState(false);
  const [skipping, setSkipping] = useState(false);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [tip, setTip] = useState(false);
  const brands = useQuery({ queryKey: ["station-register", "brands"], queryFn: async () => (await listStations(ALL)).brands, enabled: canAdd, staleTime: 300_000 });

  useEffect(() => {
    setPicked(null);
    setFinding(false);
    setSkipping(false);
    setAdding(false);
    setBusy(false);
    setError("");
  }, [id]);
  const over = skipping || adding;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (over || busy) return;
      if (e.key === "Escape") onClose();
      if ((e.target as HTMLElement | null)?.closest?.("input, textarea, select")) return;
      if (e.key === "ArrowLeft" && at?.prev) onMove(at.prev);
      if (e.key === "ArrowRight" && at?.next) onMove(at.next);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [over, busy, at, onMove, onClose]);

  const free = (s?.matches ?? []).filter((m) => !m.taken_by);
  // The one firm match can be linked straight from the main button; anything less has to be tapped first.
  const sure = s?.badge === "yours" ? free.find((m) => m.strong) ?? null : null;
  const choice: Match | null = picked ?? sure;

  const run = async (work: () => Promise<unknown>, message: string, status: JaaStatus) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await work();
      onAnswered(message, status);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save. Nothing was changed.");
      void site.refetch();
    } finally {
      setBusy(false);
    }
  };
  const have = (m: Match) => run(() => linkSite(id, m.id), `Linked to ${m.name}.`, "have");

  const jaa = useMemo(
    () =>
      s
        ? {
            siteId: s.id,
            title: s.station_name,
            line: [tidyWords(s.address) || "No address", tidyWords(s.parish)].filter(Boolean).join(" · "),
            name: suggestedName(s),
            brandId: s.brand?.id ?? "",
            address: tidyWords(s.address),
            parish: tidyWords(s.parish),
            hasNumber: s.has_number,
            reason: addReason(s),
            onHave: async (placeId: string) => {
              await linkSite(s.id, placeId);
              setAdding(false);
              onAnswered("Linked to your station.", "have");
            },
          }
        : undefined,
    [s, onAnswered],
  );

  const badge = s ? (s.status === "todo" ? s.badge : s.status) : null;
  const word = s ? (s.status === "todo" ? (s.badge ? BADGE_WORD[s.badge] : "") : STATUS_WORD[s.status]) : "";

  return (
    <>
      <div className="fd-overlay" onClick={busy ? undefined : onClose} aria-hidden />
      <section className="fd-sheet fd-sheet-full" role="dialog" aria-modal="true" aria-labelledby="jl-site-title">
        <header className="fd-sheet-head">
          <button type="button" className="fd-icon-btn md:hidden" aria-label="Back" onClick={onClose} disabled={busy}>
            <ArrowLeft size={20} />
          </button>
          <span className="flex-1 font-semibold tabular-nums max-md:text-center">{at ? `${at.n} of ${at.total}` : ""}</span>
          <button type="button" className="fd-icon-btn" aria-label="Previous station" disabled={!at?.prev || busy} onClick={() => at?.prev && onMove(at.prev)}>
            <ChevronLeft size={20} />
          </button>
          <button type="button" className="fd-icon-btn" aria-label="Next station" disabled={!at?.next || busy} onClick={() => at?.next && onMove(at.next)}>
            <ChevronRight size={20} />
          </button>
          <button type="button" className="fd-icon-btn max-md:hidden" aria-label="Close" onClick={onClose} disabled={busy}>
            <X size={20} />
          </button>
        </header>

        <div className="fd-sheet-body space-y-5">
          {site.isLoading ? <ListSkeleton label="Loading this station" rows={3} /> : null}
          {site.isError && !s ? <LoadError what="this station" onRetry={() => void site.refetch()} busy={site.isFetching} /> : null}
          {!s ? <h2 id="jl-site-title" className="sr-only">JAA station</h2> : null}
          {s ? (
            <>
              <div className="space-y-2">
                <h2 id="jl-site-title" className="text-[26px] md:text-[30px] font-extrabold leading-tight break-words">
                  {s.station_name}
                </h2>
                <div className="flex flex-wrap gap-2">
                  {word ? (
                    <span className="fd-pill jl-badge" data-b={badge}>
                      {word}
                    </span>
                  ) : null}
                  {!s.listed && s.status !== "todo" ? <span className="fd-pill jl-badge">No longer listed</span> : null}
                </div>
              </div>

              {s.status !== "todo" ? <Answer s={s} onOpenStation={onOpenStation} /> : null}

              <div className="fd-card p-5">
                <div className="mb-1 flex items-center gap-2">
                  <h3 className="fd-heading flex-1 text-lg font-bold">What JAA says</h3>
                  <button type="button" className="fd-icon-btn" aria-label="About JAA's details" aria-expanded={tip} onClick={() => setTip((v) => !v)}>
                    <span aria-hidden className="font-bold">
                      i
                    </span>
                  </button>
                </div>
                {tip ? <p className="mb-2 text-sm fd-muted">As written by the Jamaica Automobile Association. JAA often uses the owner's company name. It never changes your stations.</p> : null}
                <dl className="jl-facts">
                  <div>
                    <dt>Brand</dt>
                    <dd>{tidyWords(s.company)}</dd>
                  </div>
                  <div>
                    <dt>Address</dt>
                    <dd>{tidyWords(s.address) || "None given"}</dd>
                  </div>
                  <div>
                    <dt>Parish</dt>
                    <dd>{tidyWords(s.parish) || "None given"}</dd>
                  </div>
                </dl>
                <div className="jl-prices mt-3">
                  {s.prices.map((p) => {
                    const f = fuelOf(p.grade, p.fuel);
                    return (
                      <div key={p.fuel} className="jl-price" style={{ borderLeftColor: f.colour }}>
                        <p className="text-sm fd-muted">{f.label}</p>
                        <p className="fd-num text-lg font-bold tabular-nums">{money(p.price)}</p>
                        {s.prices.some((x) => x.date !== p.date) ? <p className="text-xs fd-muted">{day(p.date)}</p> : null}
                      </div>
                    );
                  })}
                </div>
                {s.prices[0] && s.prices.every((x) => x.date === s.prices[0].date) ? <p className="mt-3 text-sm fd-muted">Prices dated {day(s.prices[0].date)}</p> : null}
              </div>

              {s.status === "todo" && s.was ? (
                <div className="jl-note space-y-3">
                  <p>
                    JAA changed this one. It was {s.was.station_name}
                    {s.was.address ? `, ${tidyWords(s.was.address)}` : ""}.
                  </p>
                  {canAnswer ? (
                    <button type="button" className="fd-btn fd-btn-secondary" disabled={busy} onClick={() => void run(() => sameSite(id, s.was!.id), "Your earlier answer was kept.", "have")}>
                      Same station, keep my answer
                    </button>
                  ) : null}
                </div>
              ) : null}
              {s.status === "todo" && s.shared_with.length ? <p className="jl-note">Also at this address on JAA's list: {s.shared_with.join(", ")}.</p> : null}

              {s.status === "todo" ? (
                <div className="space-y-3">
                  <h3 className="fd-heading text-lg font-bold">Might be one of yours</h3>
                  {s.matches.length === 0 && !picked ? <p className="fd-muted">None of your stations look like this one.</p> : null}
                  {picked && !s.matches.some((m) => m.id === picked.id) ? <MatchCard m={picked} on canPick={canAnswer} onPick={() => setPicked(null)} /> : null}
                  {s.matches.map((m) => (
                    <MatchCard key={m.id} m={m} on={choice?.id === m.id} canPick={canAnswer && !m.taken_by} onPick={() => setPicked(picked?.id === m.id ? null : m)} />
                  ))}
                  {canAnswer ? (
                    finding ? (
                      <FindStation
                        onPick={(m) => {
                          setPicked(m);
                          setFinding(false);
                        }}
                        onClose={() => setFinding(false)}
                      />
                    ) : (
                      <button type="button" className="fd-btn fd-btn-secondary w-full" onClick={() => setFinding(true)}>
                        <Search size={18} aria-hidden /> Find another station
                      </button>
                    )
                  ) : null}
                </div>
              ) : null}
              {error ? (
                <p className="fx-err" role="alert">
                  {error}
                </p>
              ) : null}
            </>
          ) : null}
        </div>

        {s && canAnswer ? (
          <footer className="fd-sheet-foot max-md:!flex-wrap">
            {s.status !== "todo" ? (
              <button
                type="button"
                className="fd-btn fd-btn-secondary md:mr-auto"
                disabled={busy}
                onClick={() =>
                  void run(
                    async () => {
                      await undoSite(id);
                      // Gone from JAA's list: once unanswered there is nothing left to show.
                      if (!s.listed) onClose();
                    },
                    s.status === "added" ? "Undone. The station you added stays in Stations." : s.listed ? "Undone. It's back in To answer." : "Undone. JAA no longer lists it, so it's off the list.",
                    "todo",
                  )
                }
              >
                <Undo2 size={18} aria-hidden /> {busy ? "Saving…" : "Undo"}
              </button>
            ) : (
              <>
                <button type="button" className="fd-btn fd-btn-secondary max-md:order-3" disabled={busy} onClick={() => setSkipping(true)}>
                  Skip
                </button>
                {canAdd ? (
                  <button type="button" className={`fd-btn ${choice ? "fd-btn-secondary max-md:order-2" : "fd-btn-primary md:flex-1 max-md:order-1 max-md:!basis-full"}`} disabled={busy || !brands.data} onClick={() => setAdding(true)}>
                    Add this station
                  </button>
                ) : null}
                {choice ? (
                  <button type="button" className="fd-btn fd-btn-primary md:flex-1 max-md:order-1 max-md:!basis-full" disabled={busy} onClick={() => void have(choice)}>
                    {busy ? "Saving…" : "I already have it"}
                  </button>
                ) : null}
              </>
            )}
          </footer>
        ) : null}
      </section>

      {skipping && s ? (
        <SkipDialog
          name={s.station_name}
          onClose={() => setSkipping(false)}
          onSkip={async (reason, note) => {
            await skipSite(id, reason, note);
            setSkipping(false);
            onAnswered("Skipped.", "skipped");
          }}
        />
      ) : null}
      {adding && s && jaa ? (
        <AddStation
          brands={brands.data ?? []}
          jaa={jaa}
          canVerify
          onClose={() => setAdding(false)}
          onDone={(message) => {
            setAdding(false);
            onAnswered(message, "added");
          }}
        />
      ) : null}
    </>
  );
}

function MatchCard({ m, on, canPick, onPick }: { m: Match; on: boolean; canPick: boolean; onPick: () => void }) {
  const body = (
    <>
      <span className="flex items-start gap-3">
        <span className="flex-1 min-w-0">
          <span className="block font-bold break-words">{m.name}</span>
          <span className="block text-sm fd-muted">{[m.brand, m.address ?? "No address", m.parish].filter(Boolean).join(" · ")}</span>
        </span>
        <span className="fd-pill fd-pill-verified">{on ? "Selected" : "Verified"}</span>
      </span>
      {m.taken_by ? (
        <span className="jl-why" style={{ color: "var(--fd-warning)" }}>
          Already linked to {m.taken_by}
        </span>
      ) : m.reason ? (
        <span className="jl-why">
          <CircleCheck size={18} aria-hidden /> {m.reason}
        </span>
      ) : null}
    </>
  );
  return canPick ? (
    <button type="button" className="jl-match" aria-pressed={on} style={on ? { borderColor: "var(--fd-primary)" } : undefined} onClick={onPick}>
      {body}
    </button>
  ) : (
    <div className="jl-match">{body}</div>
  );
}

function Answer({ s, onOpenStation }: { s: JaaSite; onOpenStation: (placeId: string) => void }) {
  const who = [s.decided_by_name, s.decided_at ? when(s.decided_at) : null].filter(Boolean).join(" · ");
  return (
    <div className="jl-answer flex items-start gap-4">
      {s.place ? <Link2 size={22} aria-hidden className="mt-1 shrink-0" /> : null}
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-sm">{s.status === "skipped" ? "Skipped" : s.status === "added" ? "Added as" : "Linked to"}</p>
        <p className="font-bold break-words">{s.place?.name ?? (s.skipped_reason ? SKIP_WORD[s.skipped_reason] : "")}</p>
        {s.skipped_note ? <p className="break-words">{s.skipped_note}</p> : null}
        {who ? <p className="text-sm">{who}</p> : null}
        {s.place ? (
          <button type="button" className="fd-btn fd-btn-secondary !mt-3" onClick={() => onOpenStation(s.place!.id)}>
            Open station
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** Search your own verified stations by name or address. */
function FindStation({ onPick, onClose }: { onPick: (m: Match) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setTerm(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  const found = useQuery({ queryKey: ["station-register", "find", term], queryFn: () => listStations({ ...ALL, q: term, status: "verified" }), enabled: term.length > 1, retry: false });
  return (
    <div className="fd-card p-4 space-y-3">
      <div className="flex gap-2">
        <input autoFocus aria-label="Find one of your stations" placeholder="Name or address" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="button" className="fd-icon-btn" aria-label="Close search" onClick={onClose}>
          <X size={20} />
        </button>
      </div>
      {found.isError ? <p className="fd-muted">Couldn't search. Try again.</p> : null}
      {found.isFetching ? <p className="fd-muted">Searching…</p> : null}
      {found.data && !found.isFetching && !found.data.rows.length ? <p className="fd-muted">No verified station matches.</p> : null}
      <ul className="space-y-2">
        {(found.data?.rows ?? []).slice(0, 8).map((r) => (
          <li key={r.id}>
            <button type="button" className="fx-near" onClick={() => onPick({ id: r.id, name: r.name, address: r.address, parish: r.parish_name ?? r.parish_text, brand: r.brand_name })}>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold truncate">{r.name}</span>
                <span className="block text-sm fd-muted truncate">{r.address ?? "No address"}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
