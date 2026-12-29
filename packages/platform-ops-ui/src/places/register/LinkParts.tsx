import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronRight, Plus, Search, X } from "lucide-react";
import type { Taxonomy } from "../placesApi";
import { PlaceIcon } from "../look/PlaceIcon";
import { Popup } from "../look/Popup";
import { WORK_ICON, iconFor, typeTint } from "../look/placeIcons";
import { atOf, brandsFor, freshReady, isHere, kindOf, kindsHere, type LinkPicks, type NewOne } from "./linkPicks";
import type { Desk } from "./PinPicker";
import { BrandSelect, Reason, StatusChip } from "./placeParts";
import { loadRegister, loadSpot, savePlace, type Asked, type Guest, type Host, type LinkBody, type PlaceDetail } from "./registerApi";
import { distanceLabel, showName } from "./registerFormat";

/** The company's logo, else the picture for its kind. */
export function Face({ type, logo }: { type: string; logo?: string | null }) {
  const [broken, setBroken] = useState(false);
  return logo && !broken ? <img alt="" src={logo} className="pm-logo" onError={() => setBroken(true)} /> : <PlaceIcon name={iconFor("place_type", type)} colour={typeTint(type)} />;
}

/** Where a new place is, and what is already inside it. Fills itself in when there is only one answer. */
export function WhereAndHere({ hosts, guests, picks, onChange }: { hosts: Host[]; guests: Guest[]; picks: LinkPicks; onChange: (next: LinkPicks) => void }) {
  const [change, setChange] = useState(false);
  const at = atOf(picks, { hosts, guests }), host = hosts.find((row) => row.id === at);
  const say = (id: string | null) => { onChange({ ...picks, at: id }); setChange(false); };
  const flip = (row: Guest) => { const on = isHere(picks, row), drop = (list: string[]) => list.filter((id) => id !== row.id); onChange({ ...picks, here: on ? drop(picks.here) : [...drop(picks.here), row.id], notHere: on ? [...drop(picks.notHere), row.id] : drop(picks.notHere) }); };
  if (!hosts.length && !guests.length) return null;
  return (
    <>
      {hosts.length ? (
        <section className="pm-linkbox" aria-label="Where it is">
          {host && !change ? (
            <div className="pm-linkrow"><Face type={host.place_type} /><span className="pm-itemtext"><small className="pm-quiet">At</small><strong>{showName(host.name)}</strong></span><button type="button" className="pm-btn" onClick={() => setChange(true)}>Change</button></div>
          ) : at === null && !change ? (
            <div className="pm-linkrow"><PlaceIcon name={WORK_ICON.pinChecked} /><span className="pm-itemtext"><strong>On its own</strong></span><button type="button" className="pm-btn" onClick={() => setChange(true)}>Change</button></div>
          ) : (
            <><h3>Is it at one of these?</h3><div className="pm-pickrows" role="group" aria-label="Is it at one of these?">
              {hosts.map((row) => <button key={row.id} type="button" className="pm-row" aria-pressed={at === row.id} onClick={() => say(row.id)}><Face type={row.place_type} /><span className="pm-name">{showName(row.name)}</span><span className="pm-count">{distanceLabel(row.distance_m)}</span></button>)}
              <button type="button" className="pm-row" aria-pressed={at === null} onClick={() => say(null)}><PlaceIcon name={WORK_ICON.pinChecked} /><span className="pm-name">On its own</span></button>
            </div></>
          )}
        </section>
      ) : null}
      {guests.length ? (
        <section className="pm-linkbox" aria-label="Already here"><h3>Already here</h3>
          <div className="pm-pickrows">{guests.map((row) => { const on = isHere(picks, row); return (
            <button key={row.id} type="button" role="checkbox" aria-checked={on} className="pm-row" onClick={() => flip(row)}><Face type={row.place_type} /><span className="pm-name">{showName(row.name)}{row.at_name ? <small className="pm-quiet pm-block-line">Now at {showName(row.at_name)}</small> : null}</span><span className="pm-tick" aria-hidden="true" /></button>); })}</div>
        </section>
      ) : null}
    </>
  );
}

/** Things to add at a place in one go: an ATM, a restaurant. Each becomes its own place, waiting to be checked. */
export function NewHere({ taxonomy, host, value, onChange }: { taxonomy: Taxonomy | null; host: string; value: NewOne[]; onChange: (next: NewOne[]) => void }) {
  const kinds = kindsHere(taxonomy, host);
  if (!kinds.length) return null;
  const set = (id: string, next: Partial<NewOne>) => onChange(value.map((row) => (row.id === id ? { ...row, ...next } : row)));
  return (
    <div className="pm-newhere">
      {value.map((row) => { const kind = kindOf(taxonomy, row.type), brands = brandsFor(taxonomy, row.type); return (
        <div key={row.id} className="pm-inset pm-newone" role="group" aria-label={kind?.label}>
          <div className="pm-linkrow"><Face type={row.type} logo={brands.find((brand) => brand.id === row.brandId)?.logo_url} /><span className="pm-itemtext"><strong>{kind?.label}</strong></span><button type="button" className="pm-iconbtn" aria-label={`Remove ${kind?.label}`} onClick={() => onChange(value.filter((one) => one.id !== row.id))}><X size={20} /></button></div>
          <BrandSelect taxonomy={taxonomy} type={row.type} value={row.brandId} onChange={(brandId) => set(row.id, { brandId })} />
          {kind?.needs_brand ? null : <label className="pm-field"><span>Name{row.brandId ? "" : " *"}</span><input value={row.name} onChange={(event) => set(row.id, { name: event.target.value })} /></label>}
        </div>); })}
      <label className="pm-field"><span>{value.length ? "Add another" : "Something else here?"}</span>
        <select value="" onChange={(event) => { if (event.target.value) onChange([...value, { id: crypto.randomUUID(), type: event.target.value, brandId: "", name: "" }]); }}>
          <option value="">Choose</option>{kinds.map((row) => <option key={row.slug} value={row.slug}>{row.label}</option>)}
        </select></label>
    </div>
  );
}

/** Yes or no, one line each. */
function Ask({ type, words, busy, yes = "Yes", onYes, onNo, no = "No" }: { type: string; words: string; busy: boolean; yes?: string; onYes?: () => void; onNo: () => void; no?: string }) {
  return <li className="pm-linkrow pm-askrow"><Face type={type} /><span className="pm-itemtext"><strong>{words}</strong>{onYes ? null : <small className="pm-quiet">Add it as its own place</small>}</span><span className="pm-askbtns"><button type="button" className="pm-btn" disabled={busy} onClick={onNo}>{no}</button>{onYes ? <button type="button" className="pm-btn pm-btn-main" disabled={busy} onClick={onYes}>{yes}</button> : null}</span></li>;
}

/** On a place's page: what it is at, what is at it, and anything the map or a visitor suggests. */
export function LinksCard({ desk, taxonomy, detail, canWrite, onOpen, onChanged }: { desk: Desk; taxonomy: Taxonomy | null; detail: PlaceDetail; canWrite: boolean; onOpen: (id: string) => void; onChanged: (message: string) => void }) {
  const [step, setStep] = useState<"where" | "add" | null>(null);
  const [start, setStart] = useState<Asked | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const place = detail.place, links = detail.links, asked = detail.asked || [], kind = kindOf(taxonomy, place.place_type);
  if (!links) return null;
  const hosts = Boolean(kind?.can_host) && kindsHere(taxonomy, place.place_type).length > 0;
  const maybeAt = canWrite ? links.maybe_at : [], maybeHere = canWrite ? links.maybe_here : [], questions = canWrite ? asked : [];
  const save = async (body: LinkBody, message: string, reason = "Where it is") => {
    setBusy(true);
    setError("");
    try { await savePlace(desk.apiBase, desk.getToken, place.id, { links: body, reason }); setStep(null); onChanged(message); } catch (err) { setError((err as Error).message); }
    setBusy(false);
  };
  const row = (one: { id: string; name: string; place_type: string; status: string; logo?: string | null }, small?: string) => (
    <button key={one.id} type="button" className="pm-row" onClick={() => onOpen(one.id)}><Face type={one.place_type} logo={one.logo} /><span className="pm-itemtext">{small ? <small className="pm-quiet">{small}</small> : null}<strong>{showName(one.name)}</strong></span>{one.status === "verified" ? null : <StatusChip status={one.status} />}<ChevronRight size={18} className="pm-chev" aria-hidden="true" /></button>
  );
  const nothing = !links.at && !links.centre && !links.here.length && !maybeAt.length && !maybeHere.length && !questions.length;
  if (nothing && (!canWrite || (!kind?.can_be_at && !hosts))) return null;
  return (
    <section className="pm-linkcard" aria-label="Where it is and what is here">
      {links.centre ? row(links.centre, "In") : null}
      {links.at ? <div className="pm-linkat">{row(links.at, links.at.moved ? "At · the pin moved away" : "At")}{canWrite ? <button type="button" className="pm-btn" disabled={busy} onClick={() => setStep("where")}>Change</button> : null}</div> : null}
      {maybeAt.length ? <ul className="pm-asks">{maybeAt.slice(0, 3).map((one) => <Ask key={one.id} type={one.place_type} words={`At ${showName(one.name)}?`} busy={busy} onYes={() => void save({ at: one.id }, `At ${showName(one.name)}`)} onNo={() => void save({ not_at: [one.id] }, "Saved")} />)}</ul> : null}
      {links.here.length ? <><h3>Here</h3><div>{links.here.map((one) => row(one))}</div></> : null}
      {maybeHere.length || questions.length ? <ul className="pm-asks">
        {questions.map((one) => <Ask key={one.facility} type={one.place_type} words={`${one.label} here?`} yes="Add it" no={hosts ? "No" : "Done"} busy={busy} onYes={hosts ? () => { setStart(one); setStep("add"); } : undefined} onNo={() => void save({ no: [one.facility] }, "Saved")} />)}
        {maybeHere.slice(0, 5).map((one) => <Ask key={one.id} type={one.place_type} words={`${showName(one.name)} here?`} busy={busy} onYes={() => void save({ here: [one.id] }, `${showName(one.name)} is here`)} onNo={() => void save({ not_here: [one.id] }, "Saved")} />)}
      </ul> : null}
      {error && !step ? <p className="pm-error" role="alert">{error}</p> : null}
      {canWrite ? <div className="pm-chipset">
        {hosts ? <button type="button" className="pm-btn" disabled={busy} onClick={() => { setStart(null); setStep("add"); }}><Plus size={18} aria-hidden="true" />Add something here</button> : null}
        {!links.at && !links.centre && kind?.can_be_at && !maybeAt.length ? <button type="button" className="pm-btn" disabled={busy} onClick={() => setStep("where")}>It's at another place</button> : null}
      </div> : null}
      {step === "where" ? <WherePopup desk={desk} taxonomy={taxonomy} detail={detail} busy={busy} error={error} onClose={() => { setStep(null); setError(""); }} onSave={save} /> : null}
      {step === "add" ? <AddHerePopup taxonomy={taxonomy} detail={detail} start={start} busy={busy} error={error} onClose={() => { setStep(null); setError(""); }} onSave={save} /> : null}
    </section>
  );
}

function AddHerePopup({ taxonomy, detail, start, busy, error, onClose, onSave }: { taxonomy: Taxonomy | null; detail: PlaceDetail; start: Asked | null; busy: boolean; error: string; onClose: () => void; onSave: (body: LinkBody, message: string, reason?: string) => Promise<void> }) {
  const [rows, setRows] = useState<NewOne[]>(() => (start ? [{ id: crypto.randomUUID(), type: start.place_type, brandId: "", name: "" }] : []));
  return (
    <Popup title={`Add at ${showName(detail.place.name)}`} icon={WORK_ICON.newPlace} width={520} busy={busy} onClose={onClose} footer={<>
      <button type="button" className="pm-btn pm-notphone" disabled={busy} onClick={onClose}>Cancel</button>
      <button type="button" className="pm-btn pm-btn-main" disabled={busy || !rows.length || !freshReady(taxonomy, rows)} onClick={() => void onSave({ new: rows.map((row) => ({ id: row.id, place_type: row.type, brand_id: row.brandId || null, name: row.name.trim() || null })) }, "Added, waiting to be checked", "Added here")}>{busy ? "Saving…" : "Save"}</button>
    </>}>
      <NewHere taxonomy={taxonomy} host={detail.place.place_type} value={rows} onChange={setRows} />
      {error ? <p className="pm-error" role="alert">{error}</p> : null}
    </Popup>
  );
}

/** Move it to another place, or take it off the one it was at (and say why). */
function WherePopup({ desk, taxonomy, detail, busy, error, onClose, onSave }: { desk: Desk; taxonomy: Taxonomy | null; detail: PlaceDetail; busy: boolean; error: string; onClose: () => void; onSave: (body: LinkBody, message: string, reason?: string) => Promise<void> }) {
  const place = detail.place, now = detail.links?.at;
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<{ id: string; name: string } | null>(null);
  const [own, setOwn] = useState(false);
  const [reason, setReason] = useState("");
  useEffect(() => { const wait = window.setTimeout(() => setSearch(typed.trim()), 300); return () => window.clearTimeout(wait); }, [typed]);
  const near = useQuery({ queryKey: ["places-register", "hosts", place.id, place.lat, place.lng], enabled: place.lat != null && place.lng != null, queryFn: () => loadSpot(desk.apiBase, desk.getToken, place.lat!, place.lng!, place.place_type, place.id) });
  const found = useQuery({ queryKey: ["places-register", "find", search], enabled: search.length > 1, queryFn: () => loadRegister(desk.apiBase, desk.getToken, { q: search }) });
  const rows = search.length > 1
    ? (found.data?.rows || []).filter((row) => row.id !== place.id && kindOf(taxonomy, row.place_type)?.can_host && ["verified", "pending", "learnt"].includes(row.status || "")).slice(0, 12).map((row) => ({ id: row.id, name: row.name, type: row.place_type, note: "" }))
    : (near.data?.hosts || []).filter((row) => row.id !== now?.id).map((row) => ({ id: row.id, name: row.name, type: row.place_type, note: distanceLabel(row.distance_m) }));
  const waiting = search.length > 1 ? found.isLoading : near.isLoading;
  return (
    <Popup title="Where is it?" icon={WORK_ICON.pinChecked} width={560} full busy={busy} onClose={onClose} footer={<>
      <button type="button" className="pm-btn pm-notphone" disabled={busy} onClick={onClose}>Cancel</button>
      <button type="button" className="pm-btn pm-btn-main" disabled={busy || (!picked && !(own && reason.trim()))} onClick={() => void (own ? onSave({ at: null, not_at: now ? [now.id] : [] }, "On its own now", reason.trim()) : onSave({ at: picked!.id }, `At ${showName(picked!.name)}`))}>{busy ? "Saving…" : "Save"}</button>
    </>}>
      <div className="pm-search"><Search size={18} aria-hidden="true" /><input aria-label="Search places" placeholder="Search places" value={typed} onChange={(event) => setTyped(event.target.value)} /></div>
      <div className="pm-pickrows" role="group" aria-label="Places">
        {rows.map((row) => <button key={row.id} type="button" className="pm-row" aria-pressed={!own && picked?.id === row.id} onClick={() => { setOwn(false); setPicked(row); }}><Face type={row.type} /><span className="pm-name">{showName(row.name)}</span><span className="pm-count">{row.note}</span>{!own && picked?.id === row.id ? <Check size={20} aria-hidden="true" /> : null}</button>)}
        {rows.length ? null : <p className="pm-quiet">{waiting ? "Looking…" : search.length > 1 ? "No places match" : "Nothing close by. Search by name."}</p>}
        {now ? <button type="button" className="pm-row" aria-pressed={own} onClick={() => { setPicked(null); setOwn(true); }}><PlaceIcon name={WORK_ICON.pinChecked} /><span className="pm-name">Not at {showName(now.name)} any more</span></button> : null}
      </div>
      {own ? <Reason value={reason} onChange={setReason} /> : null}
      {error ? <p className="pm-error" role="alert">{error}</p> : null}
    </Popup>
  );
}
