import { useEffect, useState } from "react";
import { ArrowLeft, Check, Clock, Ellipsis } from "lucide-react";
import type { Taxonomy } from "../placesApi";
import { AttributeFields } from "../AttributeFields";
import { PlaceIcon } from "../look/PlaceIcon";
import { Popup } from "../look/Popup";
import { iconFor, typeTint } from "../look/placeIcons";
import { NewHere, WhereAndHere } from "./LinkParts";
import { brandsFor, filledName, freshReady, linkBody, mustSay, noPicks } from "./linkPicks";
import { PinPicker, type At, type Desk } from "./PinPicker";
import { BrandSelect, FacilityChips, Reason, TypePicker } from "./placeParts";
import { savePlace, type PlaceDetail, type Spot } from "./registerApi";
import { facilitiesAfterTypeChange, pinPlaced } from "./registerFormat";

type Fields = { type: string; name: string; brandId: string; address: string; phone: string; website: string; circle: string; at: At | null; facilities: string[]; extra: Record<string, unknown> };
export const usePhone = () => {
  const [phone, setPhone] = useState(() => window.matchMedia("(max-width: 767px)").matches);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 767px)");
    const change = () => setPhone(query.matches);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);
  return phone;
};
const typeRow = (taxonomy: Taxonomy | null, slug: string) => taxonomy?.placeTypes.find((row) => row.slug === slug);

function Texts({ value, set, taxonomy, brand = true, circle }: { value: Fields; set: (next: Partial<Fields>) => void; taxonomy: Taxonomy | null; brand?: boolean; circle?: number }) {
  return (
    <>
      {brand ? <BrandSelect taxonomy={taxonomy} type={value.type} value={value.brandId} onChange={(brandId) => set({ brandId })} /> : null}
      <label className="pm-field"><span>Name *</span><input value={value.name} onChange={(event) => set({ name: event.target.value })} /></label>
      <label className="pm-field"><span>Address</span><input value={value.address} onChange={(event) => set({ address: event.target.value })} /></label>
      <label className="pm-field"><span>Phone</span><input type="tel" value={value.phone} onChange={(event) => set({ phone: event.target.value })} /></label>
      <label className="pm-field"><span>Website</span><input type="url" inputMode="url" placeholder="Optional" value={value.website} onChange={(event) => set({ website: event.target.value })} /></label>
      <AttributeFields key={value.type} schema={typeRow(taxonomy, value.type)?.attribute_schema} value={value.extra} onChange={(extra) => set({ extra })} />
      {circle ? <label className="pm-field"><span>Circle around the pin (m)</span><input inputMode="numeric" placeholder={`${circle} for this type`} value={value.circle} onChange={(event) => set({ circle: event.target.value.replace(/\D/g, "") })} /></label> : null}
    </>
  );
}

export function EditPlace({ desk, taxonomy, detail, onClose, onSaved }: { desk: Desk; taxonomy: Taxonomy | null; detail: PlaceDetail; onClose: () => void; /** With the name and type that changed, for a form behind this one that shows them too. */
  onSaved: (message: string, saved: { name?: string; type?: string; brandId?: string }) => void }) {
  const place = detail.place;
  const start: Fields = {
    type: place.place_type, name: place.name, brandId: place.brand_id || "", address: place.address || "", phone: place.phone || "", website: place.website || "",
    circle: place.geofence_m ? String(place.geofence_m) : "", at: place.lat != null && place.lng != null ? { lat: place.lat, lng: place.lng } : null,
    facilities: (place.place_facility || []).map((row) => row.facility_type), extra: place.attributes || {},
  };
  const [first] = useState(start);
  const [value, setValue] = useState(start);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (next: Partial<Fields>) => setValue((now) => ({ ...now, ...next }));
  // A gas station's pin is only ever moved by staff who know the spot.
  const [seen, setSeen] = useState(place.place_type === "gas_station" && place.pin_state === "confirmed");
  const type = typeRow(taxonomy, value.type);
  const foreign = type?.default_facilities.length ? value.facilities.filter((slug) => first.facilities.includes(slug) && value.type !== first.type && !type.default_facilities.includes(slug)) : [];
  const moved = value.at?.lat !== first.at?.lat || value.at?.lng !== first.at?.lng;
  const facilitiesChanged = [...value.facilities].sort().join() !== [...first.facilities].sort().join();
  const body: Record<string, unknown> = {
    ...(value.type !== first.type ? { placeType: value.type } : {}), ...(value.name.trim() !== first.name ? { name: value.name.trim() } : {}),
    ...(value.brandId !== first.brandId ? { brandId: value.brandId || null } : {}), ...(value.address !== first.address ? { address: value.address } : {}),
    ...(value.phone !== first.phone ? { phone: value.phone } : {}), ...(value.website !== first.website ? { website: value.website } : {}),
    ...(value.circle !== first.circle ? { geofenceM: value.circle } : {}), ...(moved && value.at ? { lat: value.at.lat, lng: value.at.lng, pinState: seen ? "confirmed" : "unchecked" } : {}),
    ...(facilitiesChanged ? { facilities: value.facilities } : {}), ...(JSON.stringify(value.extra) !== JSON.stringify(first.extra) ? { attributes: value.extra } : {}),
  };
  const changed = Object.keys(body).length > 0;
  const pinOk = !moved || pinPlaced(value.at?.lat ?? null, value.at?.lng ?? null);
  async function save() {
    setBusy(true);
    setError("");
    try {
      await savePlace(desk.apiBase, desk.getToken, place.id, { ...body, reason: reason.trim() });
      onSaved("Saved", { ...("name" in body ? { name: value.name.trim() } : {}), ...("placeType" in body ? { type: value.type } : {}), ...("brandId" in body ? { brandId: value.brandId } : {}) });
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <Popup title="Edit place" side full width={720} busy={busy} onClose={onClose} footer={<>
      <button type="button" className="pm-btn pm-notphone" disabled={busy} onClick={onClose}>Cancel</button>
      <button type="button" className="pm-btn pm-btn-main" disabled={busy || !changed || !pinOk || !value.name.trim() || !reason.trim()} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</button>
    </>}>
      <h3>Type</h3>
      <TypePicker taxonomy={taxonomy} value={value.type} onChange={(slug) => set({ type: slug, ...(brandsFor(taxonomy, slug).some((row) => row.id === value.brandId) ? {} : { brandId: "" }), facilities: facilitiesAfterTypeChange(value.facilities, typeRow(taxonomy, slug)?.default_facilities || []) })} />
      <div className="pm-two"><Texts value={value} set={set} taxonomy={taxonomy} circle={type?.default_geofence_m || 50} /></div>
      <h3>Pin</h3>
      <PinPicker desk={desk} at={value.at} type={value.type} except={place.id} brand={value.brandId} icon={iconFor("place_type", value.type)} radius={Number(value.circle) || type?.default_geofence_m || 50} onMove={(at) => set({ at })} />
      {moved ? <label className="pm-tickbox pm-tickline"><input type="checkbox" checked={seen} onChange={(event) => setSeen(event.target.checked)} />I checked this new spot</label> : null}
      <h3>Facilities</h3>
      <FacilityChips key={value.type} taxonomy={taxonomy} type={value.type} value={value.facilities} onChange={(facilities) => set({ facilities })} />
      {foreign.length ? (
        <div className="pm-warn"><span>{foreign.map((slug) => taxonomy?.facilityTypes.find((row) => row.slug === slug)?.label || slug).join(", ")}: not usual for this type</span>
          <button type="button" className="pm-btn" onClick={() => set({ facilities: value.facilities.filter((slug) => !foreign.includes(slug)) })}>Remove</button></div>
      ) : null}
      <Reason value={reason} onChange={setReason} />
      {error ? <p className="pm-error" role="alert">{error}</p> : null}
    </Popup>
  );
}

/** What is already known when the form opens: a place on the "To visit" list. */
export type AddStart = { type?: string; brandId?: string; name?: string; address?: string; at?: At | null; near?: At; lead?: string };

export function AddPlace({ desk, taxonomy, start, onClose, onOpen, onCreated }: {
  desk: Desk; taxonomy: Taxonomy | null; start?: AddStart; onClose: () => void; onOpen: (id: string) => void; onCreated: (id: string, missing: string[], said: string) => void;
}) {
  const phone = usePhone();
  // One id for the whole form: a save sent again after a lost signal adds nothing twice.
  const [id] = useState(() => crypto.randomUUID());
  const [step, setStep] = useState(start?.type ? 2 : 1);
  const [value, setValue] = useState<Fields>({ type: start?.type || "", name: start?.name || filledName(taxonomy, start?.type || "", start?.brandId || ""), brandId: start?.brandId || "", address: start?.address || "", phone: "", website: "", circle: "", at: start?.at || null, facilities: [], extra: {} });
  const [spot, setSpot] = useState<Spot | null>(null);
  const [picks, setPicks] = useState(noPicks);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // The name follows the kind and the brand until somebody types one.
  const set = (next: Partial<Fields>) => setValue((now) => {
    const then = { ...now, ...next };
    if (next.type && next.type !== now.type) { if (!brandsFor(taxonomy, next.type).some((row) => row.id === then.brandId)) then.brandId = ""; then.extra = {}; }
    if (next.name === undefined && (!now.name.trim() || now.name === filledName(taxonomy, now.type, now.brandId))) then.name = filledName(taxonomy, then.type, then.brandId);
    return then;
  });
  const type = typeRow(taxonomy, value.type);
  const placed = pinPlaced(value.at?.lat ?? null, value.at?.lng ?? null);
  const around = { hosts: spot?.hosts || [], guests: spot?.guests || [] };
  const copy = Boolean(spot?.duplicates.some((row) => !picks.another.includes(row.id)));
  const unsaid = mustSay(picks, around);
  const branded = !type?.needs_brand || Boolean(value.brandId);
  const ready = Boolean(value.type && value.name.trim() && branded && placed && spot && !copy && !unsaid && freshReady(taxonomy, picks.fresh));
  // A gas station goes live only once it is checked: fuel cards and prices depend on it.
  const fuel = value.type === "gas_station";
  const [menu, setMenu] = useState(false);
  async function save(how: "later" | "show" | "checked") {
    const live = how !== "later", checked = how === "checked";
    setMenu(false);
    setBusy(true);
    setError("");
    try {
      const saved = await savePlace(desk.apiBase, desk.getToken, null, {
        id, placeType: value.type, name: value.name.trim(), brandId: value.brandId || null, address: value.address, phone: value.phone, website: value.website, attributes: value.extra,
        lat: value.at?.lat, lng: value.at?.lng, geofenceM: null, facilities: value.facilities, links: linkBody(picks, around, start?.lead), verify: live, ...(checked ? { pinState: "confirmed" } : {}), reason: checked ? "Verified" : live ? "Shown on Roam Plug" : "Created",
      });
      onCreated(saved.id, saved.missing || [], fuel ? (live ? "Saved and verified" : "Saved, waiting to be verified") : checked ? "Saved as checked" : live ? "Saved. It's on Roam Plug" : "Saved for later");
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  const pickBrand = type?.needs_brand ? <BrandSelect taxonomy={taxonomy} type={value.type} value={value.brandId} onChange={(brandId) => set({ brandId })} /> : null;
  const what = <TypePicker taxonomy={taxonomy} value={value.type} onChange={(slug) => { set({ type: slug }); setPicks(noPicks()); }} />;
  const where = <>
    <PinPicker desk={desk} at={value.at} type={value.type} brand={value.brandId} start={start?.near} known={picks.another} icon={iconFor("place_type", value.type)} radius={type?.default_geofence_m || 50} height={phone ? 340 : 300} onMove={(at) => set({ at })} onSpot={setSpot} onOpenCopy={(place) => onOpen(place.id)} onAnother={(place) => setPicks((now) => ({ ...now, another: [...now.another, place.id] }))} />
    {placed && spot ? <WhereAndHere hosts={around.hosts} guests={around.guests} picks={picks} onChange={setPicks} /> : null}
  </>;
  const facilities = <>
    <NewHere taxonomy={taxonomy} host={value.type} value={picks.fresh} onChange={(fresh) => setPicks((now) => ({ ...now, fresh }))} />
    <h3>Facilities</h3><FacilityChips key={value.type} taxonomy={taxonomy} type={value.type} value={value.facilities} onChange={(next) => set({ facilities: next })} />
  </>;
  const wrong = error ? <p className="pm-error" role="alert">{error}</p> : null;
  const off = busy || !ready;
  const later = <button type="button" className="pm-btn" disabled={off} onClick={() => void save("later")}>Save for later</button>;
  const main = <button type="button" className="pm-btn pm-btn-main" disabled={off} onClick={() => void save(fuel ? "checked" : "show")}>{busy ? "Saving…" : fuel ? "Save and verify" : "Save and show"}</button>;
  const saves = fuel ? <>{later}{main}</> : phone ? <>
    <div className="pm-add">
      <button type="button" className="pm-iconbtn pm-round" aria-label="More ways to save" aria-expanded={menu} disabled={off} onClick={() => setMenu(!menu)}><Ellipsis size={20} /></button>
      {menu ? <><div className="pm-scrim" onClick={() => setMenu(false)} /><div className="pm-menu pm-menu-up">
        <button type="button" onClick={() => void save("checked")}><Check size={20} aria-hidden="true" />Save as checked</button>
        <button type="button" onClick={() => void save("later")}><Clock size={20} aria-hidden="true" />Save for later</button>
      </div></> : null}
    </div>{main}
  </> : <>{later}<button type="button" className="pm-btn" disabled={off} onClick={() => void save("checked")}>Save as checked</button>{main}</>;
  if (phone) {
    return (
      <Popup title="Add a place" full busy={busy} onClose={onClose} footer={step === 3 ? saves : (
        <button type="button" className="pm-btn pm-btn-main" disabled={step === 1 ? !value.type || !branded : !placed || !spot || copy || unsaid} onClick={() => setStep(step + 1)}>{step === 1 ? "Next" : "Pin is here"}</button>
      )}>
        <div className="pm-steps" role="img" aria-label={`Step ${step} of 3`}>{[1, 2, 3].map((n) => <span key={n} data-on={n <= step || undefined} />)}</div>
        {step > 1 ? <button type="button" className="pm-btn pm-back" disabled={busy} onClick={() => setStep(step - 1)}><ArrowLeft size={18} aria-hidden="true" />Back</button> : null}
        {step === 1 ? <><h3>What is it?</h3>{what}{pickBrand}</> : step === 2 ? <><h3>Where is it?</h3>{where}</> : <>
          <div className="pm-thing"><PlaceIcon name={iconFor("place_type", value.type)} colour={typeTint(value.type)} /><span>{type?.label}<small className="pm-quiet pm-block-line">{spot?.parish}</small></span></div>
          <Texts value={value} set={set} taxonomy={taxonomy} />{facilities}{wrong}
        </>}
      </Popup>
    );
  }
  return (
    <Popup title="Add a place" width={960} busy={busy} onClose={onClose} footer={<><button type="button" className="pm-btn" disabled={busy} onClick={onClose}>Cancel</button>{saves}</>}>
      <div className="pm-addcols">
        <div><h3>What is it?</h3>{what}<Texts value={value} set={set} taxonomy={taxonomy} /></div>
        <div><h3>Where is it?</h3>{where}{facilities}</div>
      </div>
      {wrong}
    </Popup>
  );
}
