import { useState } from "react";
import { ArrowDown, ArrowRight, Camera, Check, CircleAlert, CircleCheck, Clock, Ellipsis, Info, MapPin, Merge, PersonStanding, Phone, Plus, SkipForward, Store, Users, X } from "lucide-react";
import type { Taxonomy } from "../placesApi";
import { PlaceIcon } from "../look/PlaceIcon";
import { iconFor, typeTint } from "../look/placeIcons";
import { NewHere, WhereAndHere } from "../register/LinkParts";
import { brandsFor, filledName, kindsHere, type LinkPicks } from "../register/linkPicks";
import { BrandSelect } from "../register/placeParts";
import { PinMap } from "../register/PinMap";
import type { Guest, Host } from "../register/registerApi";
import { areaLine, distanceLabel, formatWhen, showName, stripLeadingPlusCode } from "../register/registerFormat";
import { facilityWords, groupOf, nameOf, openingWords, peopleLabel, serviceSlug, sureOf, type ReviewItem } from "./reviewFormat";

export type Draft = { name: string; type: string; brandId: string };

export function ReviewBand({ item, taxonomy, place }: { item: ReviewItem; taxonomy: Taxonomy | null; place: string }) {
  const type = item.place?.place_type || "";
  const tint = typeTint(type);
  const label = item.place?.type_label || taxonomy?.placeTypes.find((row) => row.slug === type)?.label || "Place";
  return (
    <div className="pm-hero" style={tint ? { ["--pm-group" as string]: tint } : undefined}>
      <PlaceIcon name={iconFor("place_type", type)} colour={tint} size="hero" />
      <div className="pm-herotext"><h2>{showName(nameOf(item))}</h2><p className="pm-path">{label} · {areaLine(item.place || {})}</p></div>
      <span className="pm-chip pm-count1">{place}</span>
    </div>
  );
}

function Sure({ item }: { item: ReviewItem }) {
  const sure = sureOf(item);
  const best = item.best_accuracy_m != null ? `best ±${Math.round(item.best_accuracy_m)} m` : "";
  const said = [peopleLabel(item.distinct_users), best].filter(Boolean).join(", ");
  const words = { right: "Looks right", copy: "Maybe a copy of a place already here", weak: "Check closely", none: groupOf(item) === "learnt" ? "Found by the apps" : "Not sure yet" }[sure];
  const Icon = sure === "right" ? CircleCheck : sure === "none" ? Info : CircleAlert;
  return <p className="pm-sure" data-sure={sure}><Icon size={20} aria-hidden="true" />{words}{said ? `: ${said}` : ""}</p>;
}

export function ReviewBody({ item, taxonomy, draft, onDraft, own, around, picks, onPicks, canWrite, error }: { item: ReviewItem; taxonomy: Taxonomy | null; draft: Draft; onDraft: (next: Draft) => void; /** The kind this change really is, when it is a place of its own. */ own: string; around: { hosts: Host[]; guests: Guest[] }; picks: LinkPicks; onPicks: (next: LinkPicks) => void; canWrite: boolean; error: string }) {
  const [broken, setBroken] = useState(false);
  const [big, setBig] = useState(false);
  const wrong = error ? <p className="pm-error" role="alert">{error}</p> : null;
  const facility = (slug: string) => taxonomy?.facilityTypes.find((row) => row.slug === slug)?.label || slug;

  if (groupOf(item) === "moved") {
    const at = item.place;
    return (
      <div className="pm-reviewbody">
        <p className="pm-sure" data-sure="weak"><CircleAlert size={20} aria-hidden="true" />The pin moved. It is now {distanceLabel(item.payload.distance_m || 0)} from {showName(item.payload.host_name || "")}</p>
        {at?.lat != null && at.lng != null ? <PinMap height={260} radius={at.geofence_display || 50} pins={[{ lat: at.lat, lng: at.lng, icon: iconFor("place_type", at.place_type) }]} /> : null}
        {wrong}
      </div>
    );
  }
  if (groupOf(item) === "spot") {
    const at = item.place, there = item.payload, icon = iconFor("place_type", at?.place_type || "");
    return (
      <div className="pm-reviewbody">
        <p className="pm-sure" data-sure="weak"><CircleAlert size={20} aria-hidden="true" />{peopleLabel(item.distinct_users) || "Someone"} stood {distanceLabel(there.distance_m || 0)} from the pin</p>
        {there.lat != null && there.lng != null ? <><PinMap height={260} radius={at?.geofence_display || 50} link={false} label="Where people stood" pins={[{ lat: there.lat, lng: there.lng, icon }, ...(at?.lat != null && at.lng != null ? [{ lat: at.lat, lng: at.lng, icon: null, dot: true }] : [])]} />
          <p className="pm-said"><MapPin size={18} aria-hidden="true" />{there.plus_code} · The dot is the pin now</p>
          <a className="pm-btn" href={`https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${there.lat},${there.lng}`} target="_blank" rel="noopener noreferrer"><PersonStanding size={18} aria-hidden="true" />Street View</a></> : null}
        {wrong}
      </div>
    );
  }
  if (own) {
    return (
      <div className="pm-reviewbody">
        <p className="pm-said"><Users size={18} aria-hidden="true" />{peopleLabel(item.distinct_users) || "Someone"} said this · {formatWhen(item.created_at)}</p>
        {!canWrite ? null : !kindsHere(taxonomy, item.place?.place_type || "").length ? <p>Nothing can be at this kind of place. Add it as its own place in Places, then reject this.</p> : <><h3>Which one is it?</h3><NewHere taxonomy={taxonomy} host={item.place?.place_type || ""} value={picks.fresh} onChange={(fresh) => onPicks({ ...picks, fresh })} /></>}
        {wrong}
      </div>
    );
  }
  if (groupOf(item) === "facility") {
    const slug = item.payload.facility_type || "";
    const remove = item.kind === "facility_remove";
    const now = [...new Set(item.facilities)];
    const tile = (one: string, state?: "add" | "gone") => (
      <li key={one} data-state={state}><PlaceIcon name={iconFor("facility_type", one)} size={state ? "type" : "row"} /><span>{facility(one)}</span>
        {state ? <span className="pm-mark" aria-label={state === "add" ? "Added" : "Removed"}>{state === "add" ? <Plus size={14} strokeWidth={3} /> : <X size={14} strokeWidth={3} />}</span> : null}</li>
    );
    const rest = now.filter((one) => one !== slug);
    return (
      <div className="pm-reviewbody">
        <div className="pm-beforeafter">
          <section className="pm-inset" aria-label="Now"><h3>Now</h3>{now.length ? <ul>{now.map((one) => tile(one))}</ul> : <p className="pm-quiet">No facilities</p>}</section>
          <span className="pm-arrow" aria-hidden="true"><ArrowRight size={20} className="pm-notphone" /><ArrowDown size={20} className="pm-onlyphone" /></span>
          <section className="pm-inset" aria-label="After"><h3>After</h3><ul>{rest.map((one) => tile(one))}{tile(slug, remove ? "gone" : "add")}</ul></section>
        </div>
        {!remove && now.includes(slug) ? <div className="pm-warn"><span>This place already has it</span></div> : null}
        {remove && !now.includes(slug) ? <div className="pm-warn"><span>This place doesn't have it</span></div> : null}
        <p className="pm-said"><Users size={18} aria-hidden="true" />{peopleLabel(item.distinct_users) || "Someone"} said this · {formatWhen(item.created_at)}</p>
        {wrong}
      </div>
    );
  }

  const lat = item.place?.lat ?? item.payload.lat, lng = item.place?.lng ?? item.payload.lng;
  const photo = item.payload.photoUrl;
  const phone = item.payload.phone || item.place?.phone;
  const address = stripLeadingPlusCode(item.place?.address || "");
  const type = draft.type || item.place?.place_type || "";
  return (
    <div className="pm-reviewbody">
      <Sure item={item} />
      <div className={photo ? "pm-look" : "pm-look pm-look-one"}>
        <div className="pm-lookmap">
          {lat != null && lng != null ? <PinMap height={240} radius={item.place?.geofence_display || 50} link={false} pins={[{ lat, lng, icon: iconFor("place_type", type) }, ...item.spots.map((spot) => ({ ...spot, icon: null, dot: true }))]} /> : <div className="pm-warn"><span>No pin yet</span></div>}
          {lat != null && lng != null ? <a className="pm-btn" href={`https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat},${lng}`} target="_blank" rel="noopener noreferrer"><PersonStanding size={18} aria-hidden="true" />Street View</a> : null}
        </div>
        {photo ? <button type="button" className="pm-photo" aria-label={big ? "Make the photo smaller" : "Make the photo bigger"} aria-pressed={big} onClick={() => setBig(!big)}>{broken ? <span><Camera size={28} aria-hidden="true" />Couldn't load the photo</span> : <img src={photo} alt="Sent with this suggestion" onError={() => setBroken(true)} />}</button> : null}
      </div>
      {canWrite ? (
        <><div className="pm-two">
          <label className="pm-field"><span>Name</span><input value={draft.name} onChange={(event) => onDraft({ ...draft, name: event.target.value })} /></label>
          <label className="pm-field"><span>Type</span><span className="pm-typebox"><PlaceIcon name={iconFor("place_type", type)} colour={typeTint(type)} size="peek" />
            <select value={type} onChange={(event) => { const next = event.target.value; onDraft({ ...draft, type: next, brandId: brandsFor(taxonomy, next).some((row) => row.id === draft.brandId) ? draft.brandId : "" }); }}>{(taxonomy?.placeTypes || []).map((row) => <option key={row.slug} value={row.slug}>{row.label}</option>)}</select></span></label>
          <BrandSelect taxonomy={taxonomy} type={type} value={draft.brandId} onChange={(brandId) => onDraft({ ...draft, brandId, name: filledName(taxonomy, type, brandId) || draft.name })} />
        </div>
        <WhereAndHere hosts={around.hosts} guests={around.guests} picks={picks} onChange={onPicks} /></>
      ) : null}
      <ul className="pm-saidfacts">
        {item.payload.hours || item.payload.opening ? <li><Clock size={18} aria-hidden="true" />{item.payload.hours || openingWords(item.payload.opening)}</li> : null}
        {item.payload.note ? <li><Info size={18} aria-hidden="true" />{item.payload.note}</li> : null}
        {phone ? <li><Phone size={18} aria-hidden="true" />{phone}</li> : null}
        {address ? <li><MapPin size={18} aria-hidden="true" />{address}</li> : null}
        {item.payload.brand ? <li><Store size={18} aria-hidden="true" />{item.payload.brand}</li> : null}
        {photo ? null : <li><Camera size={18} aria-hidden="true" />No photo</li>}
      </ul>
      {item.payload.services?.length ? <div className="pm-chipset">{item.payload.services.map((service) => { const known = serviceSlug(service, taxonomy?.facilityTypes || []); return <span key={service} className="pm-chip">{known ? <PlaceIcon name={iconFor("facility_type", known.slug)} size="peek" /> : null}{known?.label || service}</span>; })}</div> : null}
      {wrong}
    </div>
  );
}

export function ReviewButtons({ item, taxonomy, busy, unsaid, phone, canSkip, onReject, onApprove, onJoin, onSkip }: {
  item: ReviewItem; taxonomy: Taxonomy | null; busy: boolean; /** Something still has to be picked first. */ unsaid: boolean; phone: boolean; canSkip: boolean; onReject: () => void; onApprove: () => void; onJoin: () => void; onSkip: () => void;
}) {
  const [menu, setMenu] = useState(false);
  const moved = groupOf(item) === "moved", spot = groupOf(item) === "spot", facility = moved || spot || groupOf(item) === "facility";
  const label = moved ? "Still there" : spot ? "Move the pin" : facility ? facilityWords(item, (slug) => taxonomy?.facilityTypes.find((row) => row.slug === slug)?.label || slug) : "Approve";
  return (
    <>
      <button type="button" className="pm-btn pm-btn-stop pm-first" disabled={busy} onClick={onReject}>{moved ? "Not there" : spot ? "Keep the pin" : "Reject"}</button>
      {phone ? null : <>
        {facility ? null : <button type="button" className="pm-btn" disabled={busy} onClick={onJoin}>Join to another place</button>}
        <button type="button" className="pm-btn" disabled={busy || !canSkip} onClick={onSkip}>Skip</button>
      </>}
      <button type="button" className="pm-btn pm-btn-main" disabled={busy || unsaid} onClick={onApprove}><Check size={18} aria-hidden="true" />{busy ? "Saving…" : label}</button>
      {phone ? (
        <div className="pm-add">
          <button type="button" className="pm-iconbtn pm-round" aria-label="More" aria-expanded={menu} disabled={busy} onClick={() => setMenu(!menu)}><Ellipsis size={20} /></button>
          {menu ? <><div className="pm-scrim" onClick={() => setMenu(false)} /><div className="pm-menu pm-menu-up">
            <button type="button" disabled={!canSkip} onClick={() => { setMenu(false); onSkip(); }}><SkipForward size={20} aria-hidden="true" />Skip</button>
            {facility ? null : <button type="button" onClick={() => { setMenu(false); onJoin(); }}><Merge size={20} aria-hidden="true" />Join to another place</button>}
          </div></> : null}
        </div>
      ) : null}
    </>
  );
}
