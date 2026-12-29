import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, CircleDot, Clock, Ellipsis, Eye, EyeOff, Fuel, Globe, History, Info, ListChecks, Map as MapIcon, MapPin, Merge, Pencil, Phone, Store, Tag, UserPlus, type LucideIcon } from "lucide-react";
import type { Taxonomy } from "../placesApi";
import { PlaceIcon } from "../look/PlaceIcon";
import { Popup } from "../look/Popup";
import { WORK_ICON, iconFor, typeTint } from "../look/placeIcons";
import { LinksCard } from "./LinkParts";
import { PinMap } from "./PinMap";
import type { Desk } from "./PinPicker";
import { StatusChip } from "./placeParts";
import { answerNotHere, hidePlace, loadPlace, savePlace, verifyPlace, type PlaceDetail } from "./registerApi";
import { SOURCE_LABEL, areaLine, changeTitle, countryName, formatUpdated, formatWhen, gradeLabel, issueChips, moneySign, showName, stripLeadingPlusCode } from "./registerFormat";
import { EditPlace, usePhone } from "./PlaceForms";
import { JoinPlaces, NotReady } from "./PlaceDialogs";

type Tab = "details" | "facilities" | "prices" | "history";
export type Go = (page: string, params?: Record<string, string>) => void;

export function PlaceSheet({ desk, id, taxonomy, canWrite: mayWrite, startMissing, onClose, onOpen, onChanged, onNavigate }: {
  desk: Desk; id: string; taxonomy: Taxonomy | null; canWrite: boolean; startMissing?: string[]; onClose: () => void; onOpen: (id: string) => void; onChanged: (message: string) => void; onNavigate?: Go;
}) {
  const query = useQuery({ queryKey: ["places-register", "place", id], queryFn: () => loadPlace(desk.apiBase, desk.getToken, id) });
  const phone = usePhone();
  const [tab, setTab] = useState<Tab>("details");
  const [menu, setMenu] = useState(false);
  const [step, setStep] = useState<"edit" | "join" | "gone" | null>(null);
  const [missing, setMissing] = useState<string[] | null>(startMissing?.length ? startMissing : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const detail = query.data;
  if (!detail) {
    return (
      <Popup title="Place" side width={520} onClose={onClose}>
        {query.isError ? <div className="pm-empty" role="alert"><PlaceIcon name={WORK_ICON.noConnection} colour="#f8cecc" size="hero" /><h3>Couldn't load this place</h3><button type="button" className="pm-btn pm-btn-main" onClick={() => void query.refetch()}>Try again</button></div>
          : <div role="status" aria-label="Loading"><div className="pm-skel" style={{ height: 420 }} /></div>}
      </Popup>
    );
  }
  const place = detail.place;
  // A Plug Partners shop is kept by its store. The database refuses changes from here, so nothing here offers one.
  const keptByStore = place.origin_app === "plug_partners";
  const canWrite = mayWrite && !keptByStore;
  const listed = detail.listed;
  const type = taxonomy?.placeTypes.find((row) => row.slug === place.place_type);
  const typeName = listed?.type_label || type?.label || place.place_type;
  const area = listed ? areaLine(listed) : place.parish || "No area yet";
  const picture = iconFor("place_type", place.place_type);
  const tint = typeTint(place.place_type);
  // The ones that are places of their own are asked about under Where it is.
  const own = new Set((taxonomy?.facilityTypes || []).filter((row) => row.own_type).map((row) => row.slug));
  const facilities = (place.place_facility || []).filter((row) => !own.has(row.facility_type));
  const fuel = place.place_type === "gas_station";
  const checked = place.pin_state === "confirmed";
  const live = place.status === "verified", said = Boolean(place.hidden_at) && place.hidden_why === "reports";
  const todo = listed ? issueChips(listed) : [];
  const canVerify = canWrite && place.status !== "verified" && place.status !== "duplicate";
  const circle = place.geofence_m || type?.default_geofence_m || 50;

  async function run(work: () => Promise<void>) {
    setMenu(false);
    setBusy(true);
    setError("");
    try { await work(); } catch (err) { setError((err as Error).message); }
    setBusy(false);
  }
  const verify = () => run(async () => {
    const left = await verifyPlace(desk.apiBase, desk.getToken, id);
    if (left.length) setMissing(left); else onChanged(fuel ? "Verified" : "It's on Roam Plug");
  });
  const hide = (off: boolean) => run(async () => { await hidePlace(desk.apiBase, desk.getToken, id, off); onChanged(off ? "Hidden from Roam Plug" : "It's on Roam Plug again"); });
  const answer = (gone: boolean) => run(async () => { await answerNotHere(desk.apiBase, desk.getToken, id, gone); setStep(null); onChanged(gone ? "Closed" : "It's on Roam Plug again"); });
  const pinRight = () => run(async () => { await savePlace(desk.apiBase, desk.getToken, id, { pinState: "confirmed", reason: "Confirm pin" }); onChanged("Marked as checked"); });
  const code = place.pcode || "";
  const actions: [string, LucideIcon, () => void][] = [
    ...(canWrite ? [["Edit", Pencil, () => { setMenu(false); setStep("edit"); }] as [string, LucideIcon, () => void]] : []),
    ...(canWrite && !checked && place.lat != null ? [["Mark as checked", MapPin, () => void pinRight()] as [string, LucideIcon, () => void]] : []),
    ...(canWrite && live && !said ? [(place.hidden_at ? ["Show on Roam Plug", Eye, () => void hide(false)] : ["Hide from Roam Plug", EyeOff, () => void hide(true)]) as [string, LucideIcon, () => void]] : []),
    ...(canWrite && place.status !== "duplicate" ? [["Join with another place", Merge, () => { setMenu(false); setStep("join"); }] as [string, LucideIcon, () => void]] : []),
    ...(code && onNavigate ? [["Open on the map", MapIcon, () => onNavigate("world-jamaica", { area: code })] as [string, LucideIcon, () => void]] : []),
    ...(fuel && onNavigate ? [["Open in Fuel", Fuel, () => onNavigate("fuel-stations", { station: id })] as [string, LucideIcon, () => void]] : []),
  ];
  const tabs: [Tab, string, LucideIcon][] = [["details", "Details", Info], ["facilities", `Facilities ${facilities.length}`, ListChecks], ...(fuel ? [["prices", "Prices", Tag] as [Tab, string, LucideIcon]] : []), ["history", "History", History]];
  const edit = <button type="button" className={`pm-btn${canVerify ? " pm-notphone" : " pm-btn-main"}`} disabled={busy} onClick={() => setStep("edit")}><Pencil size={18} aria-hidden="true" />Edit</button>;

  return (
    <>
      <Popup title={showName(place.name)} side width={520} busy={busy} onClose={onClose} band={(
        <div className="pm-hero" style={tint ? { ["--pm-group" as string]: tint } : undefined}>
          <PlaceIcon name={picture} colour={tint} size="hero" />
          <div className="pm-herotext">
            <h2>{showName(place.name)}</h2>
            <p className="pm-path">{typeName} · {area}</p>
            <div className="pm-chips">
              <StatusChip status={place.status} unchecked={!checked} hidden={Boolean(place.hidden_at)} />
              {detail.public ? <span className="pm-chip pm-chip-plug"><Globe size={14} aria-hidden="true" />On Roam Plug</span> : null}
              {todo.map((chip) => <span key={chip} className="pm-chip pm-chip-fix">{chip}</span>)}
            </div>
          </div>
        </div>
      )} footer={<>
        {tab === "prices" && onNavigate ? <button type="button" className="pm-btn pm-btn-main pm-grow" onClick={() => onNavigate("fuel-stations", { station: id })}><Fuel size={18} aria-hidden="true" />Open in Fuel</button> : canWrite ? <>
          {canVerify ? <button type="button" className="pm-btn pm-btn-main pm-grow" disabled={busy} onClick={() => void verify()}><Check size={18} aria-hidden="true" />{fuel ? "Verify" : "Show on Roam Plug"}</button> : null}{edit}
        </> : null}
        {actions.length ? (
          <div className="pm-add">
            <button type="button" className="pm-iconbtn pm-round" aria-label="More" aria-expanded={menu} disabled={busy} onClick={() => setMenu(!menu)}><Ellipsis size={20} /></button>
            {menu ? <><div className="pm-scrim" onClick={() => setMenu(false)} /><div className="pm-menu pm-menu-up">{actions.map(([label, Icon, act]) => <button key={label} type="button" onClick={act}><Icon size={20} aria-hidden="true" />{label}</button>)}</div></> : null}
          </div>
        ) : null}
      </>}>
        <div className="pm-tabs" role="tablist" aria-label="Place">
          {tabs.map(([key, label, Icon]) => <button key={key} type="button" role="tab" aria-selected={tab === key} className="pm-tab" onClick={() => setTab(key)}><Icon size={16} aria-hidden="true" />{label}</button>)}
        </div>
        {error ? <p className="pm-error" role="alert">{error}</p> : null}
        {keptByStore ? <p className="pm-kept"><Store size={18} aria-hidden="true" />Kept in Roam Plug Partners. Change it there.</p> : null}
        {said ? <div className="pm-warn pm-warnask"><span>People said it isn't there. It's off Roam Plug until you decide</span>{canWrite ? <><button type="button" className="pm-btn" disabled={busy} onClick={() => void answer(false)}>It's there</button><button type="button" className="pm-btn pm-btn-stop" disabled={busy} onClick={() => setStep("gone")}>It's gone</button></> : null}</div> : null}
        <div className="pm-tabpage" key={tab} role="tabpanel" aria-label={tab}>
          {tab === "details" ? <Details detail={detail} area={area} circle={circle} picture={picture} checked={checked} height={phone ? 180 : 220} type={type} links={<LinksCard desk={desk} taxonomy={taxonomy} detail={detail} canWrite={canWrite} onOpen={onOpen} onChanged={onChanged} />} /> : null}
          {tab === "facilities" ? (facilities.length ? (
            <ul className="pm-cards">{facilities.map((row) => <li key={row.id}><PlaceIcon name={iconFor("facility_type", row.facility_type)} /><span>{row.label || taxonomy?.facilityTypes.find((f) => f.slug === row.facility_type)?.label || row.facility_type}</span></li>)}</ul>
          ) : <div className="pm-empty"><PlaceIcon name={WORK_ICON.facilityChange} size="hero" /><h3>No facilities yet</h3>{canWrite ? <button type="button" className="pm-btn" onClick={() => setStep("edit")}>Add facilities</button> : null}</div>) : null}
          {tab === "prices" ? (detail.prices.length ? (
            <ul className="pm-cards">{detail.prices.map((row) => <li key={row.grade} className="pm-price"><span>{gradeLabel(row.grade)}</span><strong>{moneySign(place.country)}{Number(row.price_per_litre).toFixed(2)}</strong><small>per litre{row.observed_at ? ` · ${formatUpdated(row.observed_at)}` : ""}</small></li>)}</ul>
          ) : <div className="pm-empty"><PlaceIcon name={picture} colour={tint} size="hero" /><h3>No prices yet</h3></div>) : null}
          {tab === "history" ? <Timeline detail={detail} /> : null}
        </div>
      </Popup>
      {step === "edit" ? <EditPlace desk={desk} taxonomy={taxonomy} detail={detail} onClose={() => setStep(null)} onSaved={(message) => { setStep(null); onChanged(message); }} /> : null}
      {step === "gone" ? <Popup title={`Close ${showName(place.name)}?`} icon={WORK_ICON.attention} colour="#f8cecc" busy={busy} onClose={() => setStep(null)} footer={<><button type="button" className="pm-btn" disabled={busy} onClick={() => setStep(null)}>Cancel</button><button type="button" className="pm-btn pm-btn-stopmain" disabled={busy} onClick={() => void answer(true)}>{busy ? "Saving…" : "It's gone"}</button></>}><p>It stays off Roam Plug for good.</p>{error ? <p className="pm-error" role="alert">{error}</p> : null}</Popup> : null}
      {step === "join" ? <JoinPlaces desk={desk} id={id} onClose={() => setStep(null)} onDone={(keep, message) => { setStep(null); onChanged(message); if (keep !== id) onOpen(keep); }} /> : null}
      {missing && !step ? <NotReady desk={desk} taxonomy={taxonomy} detail={detail} missing={missing} onClose={() => setMissing(null)} onChanged={() => onChanged("Saved")} onEdit={() => { setMissing(null); setStep("edit"); }} onJoin={() => { setMissing(null); setStep("join"); }} onVerified={() => { setMissing(null); onChanged("Verified"); }} /> : null}
    </>
  );
}

function Details({ detail, area, circle, picture, checked, height, type, links }: { detail: PlaceDetail; area: string; circle: number; picture: string | null; checked: boolean; height: number; type?: Taxonomy["placeTypes"][number]; links: React.ReactNode }) {
  const place = detail.place;
  const brand = Array.isArray(place.brand) ? place.brand[0] : place.brand, source = Array.isArray(place.source) ? place.source[0] : place.source;
  const extra = Object.entries(type?.attribute_schema?.properties || {}).map(([key, field]) => { const now = place.attributes?.[key]; const said = Array.isArray(now) ? now.join(", ") : now === true ? "Yes" : now == null || now === false ? "" : String(now); return [Info, field.title || key, said && `${field.title || key}: ${said}`] as [LucideIcon, string, React.ReactNode]; });
  const web = place.website ? (/^https?:\/\//i.test(place.website) ? place.website : `https://${place.website}`) : "";
  const from = place.origin_app === "plug_partners" ? "Roam Plug Partners" : SOURCE_LABEL[String(detail.listed?.source || "manual")] || "Roam staff";
  const facts: [LucideIcon, string, React.ReactNode][] = [
    [MapPin, "Address", stripLeadingPlusCode(place.address || "") || null], [Phone, "Phone", place.phone], [Globe, "Website", web ? <a href={web} target="_blank" rel="noopener noreferrer">{place.website}</a> : null],
    [Store, type?.brand_label || "Brand", brand?.name], [MapIcon, "Area", [countryName(place.country), ...area.split(", ").reverse()].filter(Boolean).join(" › ")], [CircleDot, "Circle around the pin", `Circle around the pin: ${circle} m`],
    [MapPin, "Plus code", place.plus_code], [UserPlus, "Added from", `Added from: ${from}${source?.name ? ` · ${source.name}` : ""}`], ...extra,
    [Clock, "Dates", [place.checked_at ? `Pin checked ${formatUpdated(place.checked_at)}` : "", place.verified_at ? `Live since ${formatUpdated(place.verified_at)}` : "", place.updated_at ? `Updated ${formatUpdated(place.updated_at)}` : ""].filter(Boolean).join(" · ")],
  ];
  const names = [...new Set((place.place_alias || []).map((row) => row.raw_value).filter((name): name is string => Boolean(name)))];
  return (
    <>
      {place.lat != null && place.lng != null ? <PinMap pins={[{ lat: place.lat, lng: place.lng, icon: picture }]} radius={circle} height={height} label={checked ? "Pin checked" : "Unchecked"} /> : <div className="pm-warn"><span>No pin yet</span></div>}
      {links}
      <dl className="pm-list">{facts.filter(([, , value]) => value).map(([Icon, label, value]) => <div key={label}><dt><Icon size={18} aria-hidden="true" /><span className="sr-only">{label}</span></dt><dd>{value}</dd></div>)}</dl>
      {names.length ? <section><h3>Also known as</h3><div className="pm-chipset">{names.map((name) => <span key={name} className="pm-chip pm-chip-wrap">{name}</span>)}</div></section> : null}
    </>
  );
}

function Timeline({ detail }: { detail: PlaceDetail }) {
  const rows = [
    ...detail.history.map((row) => { const said = changeTitle(row); return { at: row.created_at, ...said, icon: said.title === "Added" ? WORK_ICON.newPlace : said.title === "Verified" ? WORK_ICON.verified : said.title === "Pin checked" ? WORK_ICON.pinChecked : WORK_ICON.borderDraft }; }),
    ...detail.evidence.map((row) => ({ at: row.created_at, title: row.note || "Proof from an app", note: row.accuracy_m != null ? `Pin within ${Math.round(row.accuracy_m)} m` : "", icon: WORK_ICON.foundByApps })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  if (!rows.length) return <div className="pm-empty"><PlaceIcon name={WORK_ICON.waiting} size="hero" /><h3>No history yet</h3></div>;
  return <ol className="pm-timeline">{rows.map((row, index) => <li key={`${row.at}${index}`}><PlaceIcon name={row.icon} size="small" /><div><strong>{row.title}</strong>{row.note ? <p>{row.note}</p> : null}<small>{formatWhen(row.at)}</small></div></li>)}</ol>;
}
