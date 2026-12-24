// One of our stations beside JAA's: the bench on a wide screen, a full page on phone (Stitch "Compare one station",
// "More than one to pick from", "No match: find it in JAA's list").
import { useEffect, useRef, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowLeft, Check, ChevronLeft, ChevronRight, EqualNot, Link2, MapPin, Search, X } from "lucide-react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { searchMatches, type MatchOffer, type MatchRow } from "./jaaApi";
import { day, fuelOf, money, tidyWords } from "./jaaFormat";
import { brandWords, mapsLink, marks, type Mark } from "./matchRules";

export function MatchBench({
  row: r,
  at,
  narrow,
  busy,
  error,
  canAnswer,
  onBack,
  onPrev,
  onNext,
  onSkip,
  onSame,
  onNo,
  onNotListed,
  onAgain,
}: {
  row: MatchRow;
  at: { n: number; total: number };
  narrow: boolean;
  busy: boolean;
  error: string;
  canAnswer: boolean;
  onBack?: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  onSkip?: () => void;
  onSame: (o: MatchOffer) => void;
  onNo: (sites: string[]) => void;
  onNotListed: () => void;
  onAgain: () => void;
}) {
  const [finding, setFinding] = useState(false);
  const [picked, setPicked] = useState<MatchOffer | null>(null);
  const searching = finding || !r.offers.length;
  const one = !searching && r.offers.length === 1 ? r.offers[0] : null;
  const choice = one ?? picked;
  // The suggestions can change under an open station ("Show the ones I said no to").
  const offered = r.offers.map((o) => o.id).join();
  useEffect(() => {
    setPicked(null);
    setFinding(false);
  }, [offered]);
  useEffect(() => {
    if (!narrow || !onBack) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && !busy && onBack();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [narrow, busy, onBack]);

  const head = (
    <header className={narrow ? "fd-sheet-head" : "mu-bench-head"}>
      {onBack ? (
        <button type="button" className={narrow ? "fd-icon-btn" : "fd-btn fd-btn-secondary"} aria-label={narrow ? "Back" : undefined} onClick={onBack} disabled={busy}>
          <ArrowLeft size={20} aria-hidden /> {narrow ? null : "Back to the list"}
        </button>
      ) : null}
      <span className="flex-1 font-semibold tabular-nums max-md:text-center">
        {at.n} of {at.total}
      </span>
      <button type="button" className="fd-icon-btn" aria-label="Previous station" disabled={!onPrev || busy} onClick={onPrev}>
        <ChevronLeft size={20} />
      </button>
      <button type="button" className="fd-icon-btn" aria-label="Next station" disabled={!onNext || busy} onClick={onNext}>
        <ChevronRight size={20} />
      </button>
    </header>
  );
  const was = r.was ? <p className="mu-note">JAA no longer lists {r.was}, which this was matched to.</p> : null;
  const ours = <Ours r={r} narrow={narrow} facts={!one} />;
  const body = (
    <>
      {was}
      {one ? (
        <>
          <div className="mu-two">
            {ours}
            <span className="mu-link mu-link-mid">
              <Link2 size={24} aria-hidden />
            </span>
            <Jaa o={one} narrow={narrow} />
          </div>
          <Compare list={marks(r, one)} narrow={narrow} />
        </>
      ) : (
        <div className="mu-pick">
          {ours}
          <div className="min-w-0 space-y-3">
            {searching ? (
              <Find r={r} picked={picked} canPick={canAnswer} onPick={setPicked} />
            ) : (
              <>
                <h3 className="fd-heading text-xl font-bold">Which one is it?</h3>
                {r.offers.map((o) => (
                  <PickCard key={o.id} o={o} r={r} on={picked?.id === o.id} canPick={canAnswer} onPick={() => setPicked(o)} full />
                ))}
              </>
            )}
            {canAnswer && !searching ? (
              <button type="button" className="fd-btn fd-btn-secondary max-md:w-full" disabled={busy} onClick={() => (setPicked(null), setFinding(true))}>
                <Search size={18} aria-hidden /> Search JAA's list
              </button>
            ) : null}
            {canAnswer && searching && r.offers.length ? (
              <button type="button" className="fd-btn fd-btn-secondary max-md:w-full" disabled={busy} onClick={() => (setPicked(null), setFinding(false))}>
                <ArrowLeft size={18} aria-hidden /> Back to the suggestions
              </button>
            ) : null}
            {canAnswer && searching && r.said_no ? (
              <button type="button" className="fd-btn fd-btn-secondary max-md:w-full" disabled={busy} onClick={onAgain}>
                Suggest the {r.said_no === 1 ? "one" : r.said_no} you said no to again
              </button>
            ) : null}
          </div>
        </div>
      )}
      {one && canAnswer ? (
        <button type="button" className="fd-btn fd-btn-secondary max-md:w-full" disabled={busy} onClick={() => setFinding(true)}>
          <Search size={18} aria-hidden /> Search JAA's list
        </button>
      ) : null}
      {error ? (
        <p className="mu-err" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
  const foot = canAnswer ? (
    <footer className="mu-foot">
      <button type="button" className="fd-btn fd-btn-secondary" disabled={busy} onClick={() => (searching ? onNotListed() : onNo(r.offers.map((o) => o.id)))}>
        {searching ? "Not on JAA" : one ? "Not this one" : "None of these"}
      </button>
      <button type="button" className="fd-btn fd-btn-secondary" disabled={busy || !onSkip} onClick={onSkip}>
        Skip for now
      </button>
      <button type="button" className="fd-btn fd-btn-primary" disabled={busy || !choice} onClick={() => choice && onSame(choice)}>
        <Link2 size={18} aria-hidden /> {busy ? "Saving…" : "Same station"}
      </button>
    </footer>
  ) : null;

  return narrow ? (
    <section className="fd-sheet fd-sheet-full" role="dialog" aria-modal="true" aria-label={`Match ${r.name}`}>
      {head}
      <div className="fd-sheet-body space-y-3">{body}</div>
      {foot}
    </section>
  ) : (
    <section className="mu-bench" aria-label={`Match ${r.name}`}>
      {head}
      {body}
      {foot}
    </section>
  );
}

function MapButton({ q, label, narrow }: { q: string; label: string; narrow: boolean }) {
  return (
    <a className={narrow ? "fd-icon-btn mu-map-btn" : "fd-btn fd-btn-secondary"} href={mapsLink(q)} target="_blank" rel="noopener noreferrer" aria-label={narrow ? label : undefined}>
      <MapPin size={20} aria-hidden /> {narrow ? null : "Find on Google Maps"}
    </a>
  );
}

function Ours({ r, narrow, facts }: { r: MatchRow; narrow: boolean; facts: boolean }) {
  const pin = r.lat != null && r.lng != null;
  return (
    <article className="mu-station" data-who="ours">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="mu-whose">Yours</p>
          <h2>{r.name}</h2>
          {narrow && facts ? <p className="fd-muted text-sm">{[r.address, r.parish].filter(Boolean).join(" · ") || "No address"}</p> : null}
        </div>
        {narrow && pin ? <MapButton q={`${r.lat},${r.lng}`} label="Your pin on Google Maps" narrow /> : null}
        {narrow ? null : <span className="fd-pill fd-pill-verified">Verified</span>}
      </div>
      {!narrow && facts ? (
        <dl className="mu-facts">
          <div>
            <dt>Brand</dt>
            <dd>{r.brand ?? "None"}</dd>
          </div>
          <div>
            <dt>Address</dt>
            <dd>{r.address ?? "None"}</dd>
          </div>
          <div>
            <dt>Parish</dt>
            <dd>{r.parish ?? "None"}</dd>
          </div>
        </dl>
      ) : null}
      {!narrow && pin ? <PinMap lat={r.lat!} lng={r.lng!} /> : null}
    </article>
  );
}

function Prices({ o }: { o: MatchOffer }) {
  if (!o.prices.length) return <p className="fd-muted">No prices</p>;
  return (
    <>
      <div className="mu-prices">
        {o.prices.map((p) => {
          const f = fuelOf(p.grade, p.fuel);
          return (
            <div key={p.fuel} style={{ borderTopColor: f.colour }}>
              <span className="fd-muted text-xs">{f.short}</span>
              <span className="fd-num font-bold tabular-nums">{money(p.price)}</span>
            </div>
          );
        })}
      </div>
      <p className="fd-muted text-sm">Newest price {day(o.prices.map((p) => p.date).sort().at(-1))}</p>
    </>
  );
}

function Jaa({ o, narrow }: { o: MatchOffer; narrow: boolean }) {
  const q = [brandWords(o.brand), "gas station", tidyWords(o.address) || tidyWords(o.station_name), tidyWords(o.parish), "Jamaica"].filter(Boolean).join(", ");
  return (
    <article className="mu-station" data-who="jaa">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="mu-whose">JAA</p>
          <h2>{o.station_name}</h2>
        </div>
        {narrow ? <MapButton q={q} label="JAA's address on Google Maps" narrow /> : null}
      </div>
      <Prices o={o} />
      {narrow ? null : <MapButton q={q} label="" narrow={false} />}
    </article>
  );
}

function MarkPill({ text, same }: { text: string | null; same: boolean | null }) {
  if (!text) return <span className="fd-muted text-sm">Not given</span>;
  if (same == null) return <span className="text-sm font-semibold break-words">{text}</span>;
  return (
    <span className="mu-mark" data-same={same ? "yes" : "no"}>
      {same ? <Check size={14} aria-label="Same" /> : <EqualNot size={14} aria-label="Different" />} {text}
    </span>
  );
}

function Compare({ list, narrow }: { list: Mark[]; narrow: boolean }) {
  return (
    <table className="mu-compare-table">
      <caption className="sr-only">What is the same and what is different</caption>
      <thead className={narrow ? "" : "sr-only"}>
        <tr>
          {narrow ? <td /> : null}
          <th scope="col">Yours</th>
          {narrow ? null : <td />}
          <th scope="col">JAA</th>
        </tr>
      </thead>
      <tbody>
        {list.map((m) => {
          const label = (
            <th scope="row" key="l">
              {narrow ? m.short : m.label}
            </th>
          );
          const ours = (
            <td key="o">
              <MarkPill text={m.ours} same={m.same} />
            </td>
          );
          return (
            <tr key={m.label}>
              {narrow ? [label, ours] : [ours, label]}
              <td>
                <MarkPill text={m.jaa} same={m.same} />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function PickCard({ o, r, on, canPick, onPick, full }: { o: MatchOffer; r: MatchRow; on: boolean; canPick: boolean; onPick: () => void; full?: boolean }) {
  return (
    <label className="mu-choice" data-on={on ? "" : undefined}>
      {canPick ? <input type="radio" name={`mu-${r.id}`} checked={on} onChange={onPick} /> : null}
      <span className="min-w-0 flex-1">
        {full ? <span className="mu-whose">JAA</span> : null}
        <span className="fd-heading block font-bold break-words">{o.station_name}</span>
        {full ? (
          <span className="mt-1.5 flex flex-wrap gap-1.5">
            {marks(r, o)
              .filter((m) => m.jaa)
              .map((m) => (
                <MarkPill key={m.label} text={m.jaa} same={m.same} />
              ))}
          </span>
        ) : (
          <span className="block fd-muted text-sm">{[brandWords(o.brand), tidyWords(o.address), tidyWords(o.parish)].filter(Boolean).join(" · ")}</span>
        )}
        {full ? (
          <span className="mt-2 block text-sm">
            {o.prices.length
              ? o.prices
                  .slice(0, 3)
                  .map((p) => `${fuelOf(p.grade, p.fuel).short} ${money(p.price)}`)
                  .join(" · ")
              : "No prices"}
          </span>
        ) : null}
      </span>
    </label>
  );
}

/** Search the JAA stations nobody has matched yet. Starts with the same brand and parish. */
function Find({ r, picked, canPick, onPick }: { r: MatchRow; picked: MatchOffer | null; canPick: boolean; onPick: (o: MatchOffer | null) => void }) {
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [brand, setBrand] = useState(Boolean(r.brand));
  const [parish, setParish] = useState(Boolean(r.parish));
  useEffect(() => {
    const t = setTimeout(() => setTerm(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  const found = useQuery({ queryKey: ["jaa", "match-search", r.id, term, brand, parish], queryFn: () => searchMatches(r.id, { q: term, brand, parish }), placeholderData: keepPreviousData, retry: false });
  const d = found.data;
  // A pick that is no longer on screen is never sent.
  useEffect(() => {
    if (picked && d && !d.rows.some((o) => o.id === picked.id)) onPick(null);
  }, [picked, d, onPick]);
  const pill = (text: string, off: () => void) => (
    <button type="button" className="mu-filter" aria-label={`Remove ${text}`} onClick={off}>
      {text} <X size={16} aria-hidden />
    </button>
  );
  return (
    <>
      <h3 className="fd-heading text-xl font-bold">Find it in JAA's list</h3>
      <span className="fd-search">
        <Search size={18} aria-hidden />
        <input aria-label="Search JAA's list" placeholder="Name, brand or address" value={q} onChange={(e) => setQ(e.target.value)} />
      </span>
      {brand || parish ? (
        <div className="flex flex-wrap gap-2">
          {brand ? pill(r.brand!, () => setBrand(false)) : null}
          {parish ? pill(r.parish!, () => setParish(false)) : null}
        </div>
      ) : null}
      {found.isError ? (
        <div className="space-y-2">
          <p className="mu-err" role="alert">
            Couldn't search JAA's list.
          </p>
          <button type="button" className="fd-btn fd-btn-secondary" onClick={() => void found.refetch()}>
            Try again
          </button>
        </div>
      ) : null}
      {found.isLoading ? <p className="fd-muted">Searching…</p> : null}
      {d && !found.isError ? (
        <>
          <div className="space-y-2.5" role="radiogroup" aria-label="JAA stations" aria-busy={found.isFetching}>
            {d.rows.map((o) => (
              <PickCard key={o.id} o={o} r={r} on={picked?.id === o.id} canPick={canPick} onPick={() => onPick(o)} />
            ))}
          </div>
          <p className="fd-muted text-sm" role="status">
            {d.total === 0 ? (brand || parish ? "Nothing found. Remove a filter to look wider." : "Nothing found.") : d.total > d.rows.length ? `Showing ${d.rows.length} of ${d.total}. Type to narrow it down.` : `${d.total} not matched yet`}
          </p>
        </>
      ) : null}
    </>
  );
}

function PinMap({ lat, lng }: { lat: number; lng: number }) {
  const host = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!host.current) return;
    const map = L.map(host.current, { zoomControl: true, attributionControl: true, scrollWheelZoom: false }).setView([lat, lng], 16);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "&copy; OpenStreetMap" }).addTo(map);
    L.circleMarker([lat, lng], { radius: 10, color: "#ffffff", weight: 3, fillColor: "#047857", fillOpacity: 1 }).bindTooltip("Your pin", { permanent: true, direction: "top", offset: [0, -8] }).addTo(map);
    const t = setTimeout(() => map.invalidateSize(), 0);
    return () => {
      clearTimeout(t);
      map.remove();
    };
  }, [lat, lng]);
  return <div ref={host} className="fd-map mu-map" role="img" aria-label="Map with your pin" />;
}
