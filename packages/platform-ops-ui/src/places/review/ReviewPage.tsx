// Stitch: places_and_maps_review_new_place, places_and_maps_review_facility_change (web), review_list (phone)
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChartColumn, ChevronRight, Ellipsis, Lock, RefreshCw, Search, SlidersHorizontal, SquareCheck, X } from "lucide-react";
import { placesSend, visibleTaxonomy } from "../placesApi";
import { PlaceIcon } from "../look/PlaceIcon";
import { Popup } from "../look/Popup";
import { WORK_ICON, iconFor, typeTint } from "../look/placeIcons";
import { useAddress } from "../look/useAddress";
import "../look/placesLook.css";
import "../register/places.css";
import "./review.css";
import { NotReady } from "../register/PlaceDialogs";
import { EditPlace, usePhone } from "../register/PlaceForms";
import type { Go } from "../register/PlaceSheet";
import { freshReady, linkBody, mustSay, noPicks } from "../register/linkPicks";
import { loadPlace, loadPlaceLinks, loadTaxonomy, markDifferent, type PlaceDetail } from "../register/registerApi";
import { areaNames, areaWord, notReady, showName } from "../register/registerFormat";
import { CoverageView, type ParishMapSlot } from "./CoverageView";
import { JoinReview } from "./JoinReview";
import { ReviewBand, ReviewBody, ReviewButtons, type Draft } from "./ReviewDetail";
import { SURE_CHIP, SURE_LABEL, facilityWords, filterItems, groupOf, nameOf, peopleLabel, rowPicture, subLine, sureOf, type Group, type ReviewFilters, type ReviewItem } from "./reviewFormat";

const EMPTY = { kind: "", q: "", parish: "", type: "", sure: "", age: "", sort: "", item: "", view: "" };
const CARDS: [Group | "", string, string, string | undefined][] = [["", "All", WORK_ICON.review, undefined], ["new", "New places", WORK_ICON.newPlace, undefined], ["learnt", "Found by apps", WORK_ICON.foundByApps, undefined], ["facility", "Facility changes", WORK_ICON.facilityChange, "#fff2cc"], ["moved", "Pins moved", WORK_ICON.pinChecked, "#f8cecc"], ["spot", "Better pins", WORK_ICON.pinChecked, "#f8cecc"]];
const SURE: [string, string][] = [["", "Any"], ["right", "Looks right"], ["copy", "Maybe a copy"], ["weak", "Check closely"], ["none", "Not sure yet"]];
const AGE: [string, string][] = [["", "Any"], ["today", "Today"], ["few", "1–3 days"], ["old", "Over 3 days"]];
const SORT: [string, string][] = [["", "Surest first"], ["oldest", "Oldest first"], ["newest", "Newest first"], ["parish", "By area"]];
const KEYS: [string, string][] = [["A", "Approve"], ["R", "Reject"], ["M", "Join to another place"], ["N", "Next"]];

const useWide = () => {
  const [wide, setWide] = useState(() => window.matchMedia("(min-width: 1100px)").matches);
  useEffect(() => { const query = window.matchMedia("(min-width: 1100px)"); const change = () => setWide(query.matches); query.addEventListener("change", change); return () => query.removeEventListener("change", change); }, []);
  return wide;
};

export function ReviewPage({ apiBase, getToken, canWrite, onNavigate, renderMap }: { apiBase: string; getToken: () => Promise<string | null>; canWrite: boolean; onNavigate?: Go; renderMap?: ParishMapSlot }) {
  const desk = { apiBase, getToken };
  const phone = usePhone();
  const wide = useWide();
  const cache = useQueryClient();
  const { filters, go, open, close } = useAddress(EMPTY, "item");
  const [panel, setPanel] = useState<"filters" | "reject" | "join" | null>(null);
  const [menu, setMenu] = useState(false);
  const [searching, setSearching] = useState(Boolean(filters.q));
  const [picked, setPicked] = useState<string[]>([]);
  const [selecting, setSelecting] = useState(false);
  const [asking, setAsking] = useState<"approve" | "reject" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<{ text: string; bad?: boolean } | null>(null);
  const [leaving, setLeaving] = useState("");
  const [draft, setDraft] = useState<Draft>({ name: "", type: "", brandId: "" });
  const [stuck, setStuck] = useState<{ item: ReviewItem; detail: PlaceDetail; missing: string[]; step: "list" | "edit" } | null>(null);
  const [some, setSome] = useState<{ done: number; left: { item: ReviewItem; why: string }[] } | null>(null);

  const queue = useQuery({ queryKey: ["places-review"], networkMode: "always", queryFn: () => placesSend<{ items: ReviewItem[] }>(apiBase, getToken, "/admin/places", { cache: "no-store" }) });
  const taxonomyQuery = useQuery({ queryKey: ["places-taxonomy", apiBase], queryFn: () => loadTaxonomy(apiBase, getToken), staleTime: 600_000 });
  const taxonomy = taxonomyQuery.data ? visibleTaxonomy(taxonomyQuery.data) : null;
  /** The kind an "add this" really is, when it is a place of its own: an ATM. */
  const ownKind = (item: ReviewItem) => (item.kind === "facility_add" ? taxonomy?.facilityTypes.find((row) => row.slug === item.payload.facility_type)?.own_type || "" : "");
  const facility = (slug: string) => taxonomy?.facilityTypes.find((row) => row.slug === slug)?.label || slug;
  const items = queue.data?.items || [];
  const kept = useMemo(() => filterItems(items, filters as unknown as ReviewFilters), [items, filters]);
  const shown = useMemo(() => (filters.kind ? kept.filter((item) => groupOf(item) === filters.kind) : kept), [kept, filters.kind]);
  const at = shown.findIndex((item) => item.id === filters.item);
  // A wide screen always has one open; smaller ones show the list first.
  const current = at >= 0 ? shown[at] : wide ? shown[0] : undefined;
  const spot = current ? shown.indexOf(current) : -1;
  const inPanel = ["parish", "type", "sure", "age", "sort"].filter((key) => filters[key as keyof typeof EMPTY]).length;
  const filtered = inPanel > 0 || Boolean(filters.q) || Boolean(filters.kind);

  const isPlace = Boolean(current && ["new", "learnt"].includes(groupOf(current)));
  const linked = useQuery({ queryKey: ["places-review", "links", current?.place_id], enabled: isPlace && canWrite, queryFn: () => loadPlaceLinks(apiBase, getToken, current!.place_id) });
  const around = { hosts: (isPlace && linked.data?.links?.maybe_at) || [], guests: (isPlace && linked.data?.links?.maybe_here) || [] };
  const [picks, setPicks] = useState(noPicks);
  useEffect(() => { const own = current ? ownKind(current) : ""; setPicks({ ...noPicks(), fresh: own ? [{ id: crypto.randomUUID(), type: own, brandId: "", name: "" }] : [] }); }, [current?.id, Boolean(taxonomy)]);
  const unsaid = Boolean(current) && (mustSay(picks, around) || !freshReady(taxonomy, picks.fresh));

  useEffect(() => { setDraft({ name: current ? nameOf(current) : "", type: current?.place?.place_type || "", brandId: current?.place?.brand_id || "" }); setError(""); setPanel((now) => (now === "filters" ? now : null)); }, [current?.id]);
  useEffect(() => {
    if (!notice) return;
    const wait = window.setTimeout(() => setNotice(null), notice.bad ? 8000 : 4000);
    return () => window.clearTimeout(wait);
  }, [notice]);
  // A shared link to something already decided.
  useEffect(() => { if (filters.item && queue.isSuccess && !items.some((item) => item.id === filters.item)) { go({ item: "" }); setNotice({ text: "That one was already decided" }); } }, [queue.isSuccess, filters.item]);

  const refresh = () => { void cache.invalidateQueries({ queryKey: ["places-overview"] }); void cache.invalidateQueries({ queryKey: ["places-register"] }); void cache.invalidateQueries({ queryKey: ["places-coverage"] }); };
  const send = (id: string, body: Record<string, unknown>) => placesSend(apiBase, getToken, `/admin/places/${encodeURIComponent(id)}`, { method: "POST", body: JSON.stringify(body) });
  const drop = (ids: string[]) => cache.setQueryData<{ items: ReviewItem[] }>(["places-review"], (now) => (now ? { items: now.items.filter((item) => !ids.includes(item.id)) } : now));
  // While a decision is saving, or the decided one is sliding out, nothing else can be opened or decided.
  const held = busy || Boolean(leaving);
  const step = (by: number) => { const next = shown[spot + by]; if (next && !held) go({ item: next.id }); };

  /** Slide the decided one out, then open the one after it. */
  const finish = (item: ReviewItem, text: string) => {
    const next = shown[shown.indexOf(item) + 1] || shown[shown.indexOf(item) - 1];
    setPanel(null);
    setStuck(null);
    setLeaving(item.id);
    setNotice({ text });
    window.setTimeout(() => {
      if (next) go({ item: next.id }); else go({ item: "" });
      drop([item.id]);
      setLeaving("");
      refresh();
    }, window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 220);
  };
  /** What was typed for the open item; any other item keeps its own name and type. */
  const typed = (item: ReviewItem): Draft => (item.id === current?.id ? draft : { name: nameOf(item), type: item.place?.place_type || "", brandId: item.place?.brand_id || "" });
  /** Only when it differs from what the place has. Null takes it off. */
  const brandBody = (item: ReviewItem) => (typed(item).brandId !== (item.place?.brand_id || "") ? { brandId: typed(item).brandId || null } : {});
  const body = (item: ReviewItem) => (["facility", "moved", "spot"].includes(groupOf(item)) ? { action: "approve", ...(ownKind(item) ? { links: linkBody(picks, around) } : {}) } : { action: "approve", name: typed(item).name, placeType: typed(item).type, ...brandBody(item), links: item.id === current?.id ? linkBody(picks, around) || undefined : undefined });

  async function decide(action: "approve" | "reject" | "merge", into?: { id: string; name: string }) {
    if (!current || held || (action === "approve" && unsaid)) return;
    const item = current;
    setBusy(true);
    setError("");
    try {
      await send(item.id, action === "approve" ? body(item) : { action, intoId: into?.id });
      const facilityChange = groupOf(item) === "facility", host = showName(item.payload.host_name || "");
      finish(item, groupOf(item) === "spot" ? (action === "approve" ? "Pin moved" : "Pin kept where it is") : groupOf(item) === "moved" ? (action === "approve" ? `Still at ${host}` : `No longer at ${host}`) : action === "merge" ? `Joined to ${showName(into?.name || "")}` : action === "reject" ? "Rejected" : facilityChange ? `${facilityWords(item, facility)}: done` : `${showName(draft.name)} is verified`);
    } catch (err) {
      const missing = (err as { missing?: string[] }).missing;
      if (missing?.length) {
        try { setStuck({ item, detail: await loadPlace(apiBase, getToken, item.place_id), missing, step: "list" }); } catch { setError("Couldn't load this place"); }
      } else setError((err as Error).message);
    }
    setBusy(false);
  }
  /** Two real places: the warning about a copy stops, and this one can be approved. */
  async function different(otherId: string) {
    if (!current || held) return;
    setBusy(true);
    setError("");
    try {
      await markDifferent(apiBase, getToken, current.place_id, otherId, "Not the same place, seen in Review");
      setPanel(null);
      setNotice({ text: "Kept as two places" });
      refresh();
    } catch (err) { setError((err as Error).message); }
    setBusy(false);
  }
  /** Approve again from the "not ready" pop-up: empty means it worked. */
  const approveAgain = async (item: ReviewItem) => {
    try { await send(item.id, body(item)); return []; } catch (err) { const missing = (err as { missing?: string[] }).missing; if (missing?.length) return missing; throw err; }
  };

  async function decideMany(action: "approve" | "reject") {
    setBusy(true);
    const done: string[] = [], left: { item: ReviewItem; why: string }[] = [];
    for (const item of items.filter((row) => picked.includes(row.id))) {
      try { await send(item.id, { action }); done.push(item.id); } catch (err) {
        const missing = (err as { missing?: string[] }).missing;
        left.push({ item, why: missing?.length ? notReady(missing).map((row) => row.text).join(", ") : (err as Error).message });
      }
    }
    drop(done);
    refresh();
    setBusy(false);
    setAsking(null);
    setPicked([]);
    setSelecting(false);
    if (left.length) setSome({ done: done.length, left }); else setNotice({ text: `${done.length} ${action === "approve" ? "approved" : "rejected"}` });
  }

  const keys = useRef<(event: KeyboardEvent) => void>(() => {});
  keys.current = (event) => {
    const target = event.target as HTMLElement | null;
    if (!wide || filters.view || event.ctrlKey || event.metaKey || event.altKey || event.repeat || target?.closest("input, textarea, select, [role=dialog]") || document.querySelector(".pm-pop, .pm-menu")) return;
    const key = event.key.toLowerCase();
    if (key === "n") step(1);
    if (!canWrite || !current || held) return;
    if (key === "a") void decide("approve");
    if (key === "r") setPanel("reject");
    if (key === "m" && isPlace) setPanel("join");
  };
  useEffect(() => { const press = (event: KeyboardEvent) => keys.current(event); window.addEventListener("keydown", press); return () => window.removeEventListener("keydown", press); }, []);

  if (filters.view === "coverage") return <CoverageView desk={desk} parish={filters.parish} onPick={(parish) => go({ parish })} onBack={() => go({ view: "", parish: "" }, true)} onNavigate={onNavigate} renderMap={renderMap} />;

  const toggle = (id: string) => setPicked((now) => (now.includes(id) ? now.filter((one) => one !== id) : [...now, id]));
  const stop = () => { setPicked([]); setSelecting(false); };
  const picking = selecting || picked.length > 0;
  const clear = () => go({ ...EMPTY });
  const buttons = current && canWrite ? <ReviewButtons item={current} taxonomy={taxonomy} busy={held} unsaid={unsaid} phone={phone} canSkip={spot < shown.length - 1} onReject={() => setPanel("reject")} onApprove={() => void decide("approve")} onJoin={() => { setError(""); setPanel("join"); }} onSkip={() => step(1)} />
    : current ? <button type="button" className="pm-btn" disabled={held || spot >= shown.length - 1} onClick={() => step(1)}>Next</button> : null;
  const place = `${spot + 1} of ${shown.length}`;
  const detail = current ? <ReviewBody key={current.id} item={current} taxonomy={taxonomy} draft={draft} onDraft={setDraft} own={ownKind(current)} around={around} picks={picks} onPicks={setPicks} canWrite={canWrite} error={panel === "join" ? "" : error} /> : null;
  const coverage = () => go({ ...EMPTY, view: "coverage" }, true);

  return (
    <div className={`pm pm-review${picking ? " pm-picking" : ""}`}>
      {phone && picking ? (
        <header className="pm-head pm-pickhead"><button type="button" className="pm-iconbtn" aria-label="Stop selecting" onClick={stop}><X size={22} /></button><h1>{picked.length} picked</h1><button type="button" className="pm-btn" onClick={() => setPicked(picked.length === shown.length ? [] : shown.map((item) => item.id))}>{picked.length === shown.length ? "None" : "All"}</button></header>
      ) : (
        <header className="pm-head">
          <div className="pm-titlerow"><h1>Review</h1>{canWrite ? null : <span className="pm-chip"><Lock size={14} aria-hidden="true" />View only</span>}</div>
          <div className="pm-headside">
            {phone ? <button type="button" className="pm-iconbtn" aria-label="Search review" aria-expanded={searching} onClick={() => { if (searching) go({ q: "" }); setSearching(!searching); }}><Search size={22} /></button> : <>
              <button type="button" className="pm-btn" onClick={coverage}><ChartColumn size={18} aria-hidden="true" />Coverage</button>
              <button type="button" className="pm-iconbtn pm-round" aria-label="Refresh" disabled={queue.isFetching} onClick={() => { refresh(); void queue.refetch(); }}><RefreshCw size={20} className={queue.isFetching && !queue.isLoading ? "pm-turn" : undefined} /></button></>}
            {phone || (wide && canWrite) ? <div className="pm-add">
              <button type="button" className="pm-iconbtn pm-round" aria-label="More" aria-expanded={menu} onClick={() => setMenu(!menu)}><Ellipsis size={20} /></button>
              {menu ? <><div className="pm-scrim" onClick={() => setMenu(false)} /><div className="pm-menu">
                {phone ? <>
                  {canWrite && shown.length ? <button type="button" onClick={() => { setMenu(false); setSelecting(true); }}><SquareCheck size={20} aria-hidden="true" />Select</button> : null}
                  <button type="button" onClick={() => { setMenu(false); setPanel("filters"); }}><SlidersHorizontal size={20} aria-hidden="true" />Filters</button>
                  <button type="button" onClick={() => { setMenu(false); coverage(); }}><ChartColumn size={20} aria-hidden="true" />Coverage</button>
                  <button type="button" onClick={() => { setMenu(false); refresh(); void queue.refetch(); }}><RefreshCw size={20} aria-hidden="true" />Refresh</button>
                </> : <><p className="pm-kicker">Keyboard</p><ul className="pm-keys">{KEYS.map(([key, label]) => <li key={key}><kbd>{key}</kbd>{label}</li>)}</ul></>}
              </div></> : null}
            </div> : null}
          </div>
        </header>
      )}

      {queue.isLoading ? <div role="status" aria-label="Loading" className="pm-rowskels">{[1, 2, 3, 4, 5].map((n) => <div key={n} className="pm-skel" />)}</div>
        : !queue.data ? <section className="pm-panel pm-empty" role="alert"><PlaceIcon name={WORK_ICON.noConnection} colour="#f8cecc" size="hero" /><h2>Couldn't load Review</h2><p>Nothing was changed</p><button type="button" className="pm-btn pm-btn-main" disabled={queue.isFetching} onClick={() => void queue.refetch()}>Try again</button></section>
        : !items.length ? <section className="pm-panel pm-empty pm-caughtup"><PlaceIcon name={WORK_ICON.allDone} colour="#d5e8d4" size="hero" /><h2>All caught up</h2><p>Nothing to review</p><button type="button" className="pm-btn" onClick={() => onNavigate?.("places-register")}>Open Places</button></section>
        : <>
          {phone && picking ? null : <div className="pm-counts pm-counts4" role="group" aria-label="Show">{CARDS.filter(([key]) => !["moved", "spot"].includes(key) || items.some((item) => groupOf(item) === key)).map(([key, label, icon, colour]) => (
            <button key={key || "all"} type="button" className="pm-panel pm-countcard" aria-pressed={filters.kind === key} onClick={() => go({ kind: key, item: "" })}><PlaceIcon name={icon} colour={colour} /><span><strong>{key ? kept.filter((item) => groupOf(item) === key).length : kept.length}</strong>{label}</span></button>
          ))}</div>}
          <div className="pm-reviewcols">
            <section aria-label="Waiting list" className="pm-reviewlist">
              {!phone || searching ? <div className="pm-findrow">
                <div className="pm-search"><Search size={18} aria-hidden="true" /><input aria-label="Search review" placeholder="Search name, area or phone" autoFocus={phone && !filters.q} value={filters.q} onChange={(event) => go({ q: event.target.value })} />{filters.q ? <button type="button" className="pm-iconbtn" aria-label="Clear search" onClick={() => go({ q: "" })}><X size={18} /></button> : null}</div>
                {phone ? null : <button type="button" className="pm-iconbtn pm-round" aria-label={inPanel ? `Filters, ${inPanel} on` : "Filters"} onClick={() => setPanel("filters")}><SlidersHorizontal size={20} />{inPanel ? <span className="pm-dot" /> : null}</button>}
              </div> : null}
              {phone && inPanel ? <div className="pm-chipset"><button type="button" className="pm-pickchip pm-filteron" onClick={() => go({ parish: "", type: "", sure: "", age: "", sort: "" })}>{inPanel} {inPanel === 1 ? "filter" : "filters"} on<X size={16} aria-hidden="true" /></button></div> : null}
              {shown.length ? <ul className="pm-reviewrows">{shown.map((item) => { const face = rowPicture(item); const sure = sureOf(item); const on = picked.includes(item.id); return (
                <li key={item.id} data-leaving={leaving === item.id || undefined}>
                  {canWrite && !phone ? <label className="pm-tickbox"><input type="checkbox" aria-label={`Pick ${showName(nameOf(item))}`} checked={on} onChange={() => toggle(item.id)} /></label> : null}
                  <button type="button" className="pm-panel pm-placecard" aria-current={!phone && current?.id === item.id ? "true" : undefined} {...(phone && picking ? { role: "checkbox", "aria-checked": on } : {})} onClick={() => { if (phone && picking) toggle(item.id); else if (!held) open(item.id); }}>
                    {phone && picking ? <span className="pm-round-tick" data-on={on || undefined} aria-hidden="true" /> : null}
                    <PlaceIcon name={face.name} colour={face.colour} /><span className="pm-itemtext"><strong>{showName(nameOf(item))}</strong><small>{subLine(item, facility)}</small></span>
                    {sure !== "none" ? <span className={`pm-chip ${SURE_CHIP[sure]}`}>{SURE_LABEL[sure]}</span> : peopleLabel(item.distinct_users) ? <span className="pm-chip">{peopleLabel(item.distinct_users)}</span> : null}
                    {phone && !picking ? <ChevronRight size={18} className="pm-chev" aria-hidden="true" /> : null}
                  </button>
                </li>); })}</ul>
                : <div className="pm-panel pm-empty"><PlaceIcon name={WORK_ICON.noMatch} size="hero" /><h2>Nothing here</h2>{filtered ? <button type="button" className="pm-btn pm-btn-main" onClick={() => { setSearching(false); clear(); }}>Clear filters</button> : null}</div>}
            </section>
            {wide && current ? <section className="pm-panel pm-reviewcard" aria-label="Open item" data-leaving={leaving === current.id || undefined}><ReviewBand item={current} taxonomy={taxonomy} place={place} />{detail}<footer className="pm-actions">{buttons}</footer></section> : null}
          </div>
        </>}

      {!wide && current && filters.item ? <Popup title={showName(nameOf(current))} side full width={640} busy={busy} onClose={close} band={<ReviewBand item={current} taxonomy={taxonomy} place={place} />} footer={buttons}>{detail}</Popup> : null}
      {phone && !picking && canWrite && shown.length ? <div className="pm-stick"><button type="button" className="pm-btn pm-btn-main" onClick={() => open(shown[0].id)}>Start reviewing</button></div> : null}
      {canWrite && picking && (picked.length || phone) ? <div className="pm-pickbar" role="group" aria-label="Decide picked">
        {phone ? null : <span className="pm-picked"><b>{picked.length}</b>picked</span>}
        <button type="button" className="pm-btn pm-btn-stop" disabled={!picked.length} onClick={() => setAsking("reject")}>Reject</button><button type="button" className="pm-btn pm-btn-main" disabled={!picked.length} onClick={() => setAsking("approve")}>Approve</button>
        {phone ? null : <button type="button" className="pm-iconbtn" aria-label="Clear picked" onClick={stop}><X size={20} /></button>}
      </div> : null}

      {panel === "reject" && current ? <Popup title={groupOf(current) === "spot" ? `Keep ${showName(nameOf(current))} where it is?` : groupOf(current) === "moved" ? `Not at ${showName(current.payload.host_name || "")} any more?` : groupOf(current) === "facility" ? "Reject this change?" : `Reject ${showName(nameOf(current))}?`} icon={rowPicture(current).name || undefined} colour={rowPicture(current).colour} busy={busy} onClose={() => setPanel(null)} footer={<><button type="button" className="pm-btn" disabled={busy} onClick={() => setPanel(null)}>Keep</button><button type="button" className="pm-btn pm-btn-stopmain" disabled={busy} onClick={() => void decide("reject")}>{busy ? "Saving…" : groupOf(current) === "moved" ? "Not there" : groupOf(current) === "spot" ? "Keep the pin" : "Reject"}</button></>}><p>{groupOf(current) === "spot" ? "The pin stays where it is." : groupOf(current) === "moved" ? "It stays on the map, on its own." : groupOf(current) === "facility" ? "The place stays as it is." : "It won't go on the map."}</p>{error ? <p className="pm-error" role="alert">{error}</p> : null}</Popup> : null}
      {panel === "join" && current ? <JoinReview desk={desk} item={current} busy={busy} error={error} onClose={() => { setPanel(null); setError(""); }} onJoin={(id, name) => void decide("merge", { id, name })} onDifferent={(id) => void different(id)} /> : null}
      {asking ? <Popup title={`${asking === "approve" ? "Approve" : "Reject"} ${picked.length} ${picked.length === 1 ? "item" : "items"}?`} icon={WORK_ICON.review} busy={busy} onClose={() => setAsking(null)} footer={<><button type="button" className="pm-btn" disabled={busy} onClick={() => setAsking(null)}>Cancel</button><button type="button" className={`pm-btn ${asking === "approve" ? "pm-btn-main" : "pm-btn-stopmain"}`} disabled={busy} onClick={() => void decideMany(asking)}>{busy ? "Saving…" : asking === "approve" ? "Approve" : "Reject"}</button></>}>
        <ul className="pm-checks">{items.filter((item) => picked.includes(item.id)).map((item) => <li key={item.id}><PlaceIcon {...rowPicture(item)} size="small" /><span>{showName(nameOf(item))}<small className="pm-quiet pm-block-line">{subLine(item, facility)}</small></span></li>)}</ul></Popup> : null}
      {some ? <Popup title={`${some.done} done, ${some.left.length} not ready`} icon={WORK_ICON.attention} colour="#fef3c7" width={560} onClose={() => setSome(null)} footer={<button type="button" className="pm-btn pm-btn-main" onClick={() => setSome(null)}>Done</button>}>
        <ul className="pm-checks">{some.left.map(({ item, why }) => <li key={item.id}><PlaceIcon {...rowPicture(item)} size="small" /><span>{showName(nameOf(item))}<small className="pm-quiet pm-block-line">{why}</small></span></li>)}</ul></Popup> : null}
      {stuck && stuck.step === "list" ? <NotReady desk={desk} taxonomy={taxonomy} detail={stuck.detail} missing={stuck.missing} onClose={() => setStuck(null)} onChanged={refresh} onBrand={(brandId) => setDraft((now) => ({ ...now, brandId }))} onEdit={() => setStuck({ ...stuck, step: "edit" })} onJoin={() => { setStuck(null); if (stuck.item.id === current?.id) setPanel("join"); else go({ ...EMPTY, item: stuck.item.id }); }} onVerify={() => approveAgain(stuck.item)} onVerified={() => finish(stuck.item, `${showName(typed(stuck.item).name)} is verified`)} /> : null}
      {stuck && stuck.step === "edit" ? <EditPlace desk={desk} taxonomy={taxonomy} detail={stuck.detail} onClose={() => setStuck(null)} onSaved={(text, saved) => { setStuck(null); setDraft((now) => ({ name: saved.name ?? now.name, type: saved.type ?? now.type, brandId: saved.brandId ?? now.brandId })); setNotice({ text }); refresh(); void queue.refetch(); }} /> : null}
      {panel === "filters" ? <ReviewFiltersPanel items={items} filters={filters} taxonomyTypes={(taxonomy?.placeTypes || []).filter((row) => items.some((item) => item.place?.place_type === row.slug))} onClose={() => setPanel(null)} onApply={(next) => { setPanel(null); go({ ...next, item: "" }); }} /> : null}

      {queue.data && queue.isError ? <div className="pm-float" role="status"><span>{navigator.onLine ? "Couldn't refresh" : "Offline"}</span><button type="button" className="pm-btn" onClick={() => void queue.refetch()}>Retry</button></div>
        : notice ? <div className={`pm-float${notice.bad ? "" : " pm-float-ok"}`} role="status"><span>{notice.text}</span><button type="button" className="pm-iconbtn" aria-label="Close message" onClick={() => setNotice(null)}><X size={18} /></button></div> : null}
    </div>
  );
}

function ReviewFiltersPanel({ items, filters, taxonomyTypes, onClose, onApply }: { items: ReviewItem[]; filters: Record<string, string>; taxonomyTypes: { slug: string; label: string }[]; onClose: () => void; onApply: (next: Record<string, string>) => void }) {
  const [draft, setDraft] = useState<Record<string, string>>({ parish: filters.parish, type: filters.type, sure: filters.sure, age: filters.age, sort: filters.sort });
  const total = filterItems(items, { ...filters, ...draft } as unknown as ReviewFilters).filter((item) => !filters.kind || groupOf(item) === filters.kind).length;
  const chips = (key: string, rows: [string, string][]) => <div className="pm-chipset" role="group" aria-label={key}>{rows.map(([value, label]) => <button key={value || "any"} type="button" className="pm-pickchip" aria-pressed={draft[key] === value} onClick={() => setDraft({ ...draft, [key]: value })}>{label}</button>)}</div>;
  return (
    <Popup title="Filters" side width={440} onClose={onClose} footer={<><button type="button" className="pm-btn" onClick={() => setDraft({ parish: "", type: "", sure: "", age: "", sort: "" })}>Clear</button><button type="button" className="pm-btn pm-btn-main pm-grow" onClick={() => onApply(draft)}>Show {total}</button></>}>
      <h3>How sure</h3>{chips("sure", SURE)}
      <h3>Waiting</h3>{chips("age", AGE)}
      {taxonomyTypes.length ? <><h3>Type</h3><div className="pm-chipset" role="group" aria-label="type">{taxonomyTypes.map((row) => <button key={row.slug} type="button" className="pm-pickchip" aria-pressed={draft.type === row.slug} onClick={() => setDraft({ ...draft, type: draft.type === row.slug ? "" : row.slug })}><PlaceIcon name={iconFor("place_type", row.slug)} colour={typeTint(row.slug)} size="peek" />{row.label}</button>)}</div></> : null}
      <label className="pm-field"><span>{areaWord()}</span><select value={draft.parish} onChange={(event) => setDraft({ ...draft, parish: event.target.value })}><option value="">Any</option>{areaNames().map((name) => <option key={name}>{name}</option>)}</select></label>
      <h3>Order</h3>{chips("sort", SORT)}
    </Popup>
  );
}
