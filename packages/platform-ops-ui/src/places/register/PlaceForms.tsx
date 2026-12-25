import { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import type { Taxonomy } from "../placesApi";
import { PlaceIcon } from "../look/PlaceIcon";
import { Popup } from "../look/Popup";
import { iconFor, typeTint } from "../look/placeIcons";
import { PinPicker, type At, type Desk } from "./PinPicker";
import { BrandSelect, FacilityChips, Reason, TypePicker } from "./placeParts";
import { savePlace, type PlaceDetail, type Spot } from "./registerApi";
import { facilitiesAfterTypeChange, pinPlaced } from "./registerFormat";

type Fields = { type: string; name: string; brandId: string; address: string; phone: string; website: string; circle: string; at: At | null; facilities: string[] };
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

function Texts({ value, set, taxonomy, address = true, circle }: { value: Fields; set: (next: Partial<Fields>) => void; taxonomy: Taxonomy | null; address?: boolean; circle?: number }) {
  return (
    <>
      <label className="pm-field"><span>Name *</span><input value={value.name} onChange={(event) => set({ name: event.target.value })} /></label>
      <BrandSelect taxonomy={taxonomy} value={value.brandId} onChange={(brandId) => set({ brandId })} />
      {address ? <label className="pm-field"><span>Address</span><input value={value.address} onChange={(event) => set({ address: event.target.value })} /></label> : null}
      <label className="pm-field"><span>Phone</span><input type="tel" value={value.phone} onChange={(event) => set({ phone: event.target.value })} /></label>
      <label className="pm-field"><span>Website</span><input type="url" inputMode="url" placeholder="Optional" value={value.website} onChange={(event) => set({ website: event.target.value })} /></label>
      {circle ? <label className="pm-field"><span>Circle around the pin (m)</span><input inputMode="numeric" placeholder={`${circle} for this type`} value={value.circle} onChange={(event) => set({ circle: event.target.value.replace(/\D/g, "") })} /></label> : null}
    </>
  );
}

export function EditPlace({ desk, taxonomy, detail, onClose, onSaved }: { desk: Desk; taxonomy: Taxonomy | null; detail: PlaceDetail; onClose: () => void; /** With the name and type that changed, for a form behind this one that shows them too. */
  onSaved: (message: string, saved: { name?: string; type?: string }) => void }) {
  const place = detail.place;
  const start: Fields = {
    type: place.place_type, name: place.name, brandId: place.brand_id || "", address: place.address || "", phone: place.phone || "", website: place.website || "",
    circle: place.geofence_m ? String(place.geofence_m) : "", at: place.lat != null && place.lng != null ? { lat: place.lat, lng: place.lng } : null,
    facilities: (place.place_facility || []).map((row) => row.facility_type),
  };
  const [first] = useState(start);
  const [value, setValue] = useState(start);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (next: Partial<Fields>) => setValue((now) => ({ ...now, ...next }));
  const type = typeRow(taxonomy, value.type);
  const foreign = type?.default_facilities.length ? value.facilities.filter((slug) => first.facilities.includes(slug) && value.type !== first.type && !type.default_facilities.includes(slug)) : [];
  const moved = value.at?.lat !== first.at?.lat || value.at?.lng !== first.at?.lng;
  const facilitiesChanged = [...value.facilities].sort().join() !== [...first.facilities].sort().join();
  const body: Record<string, unknown> = {
    ...(value.type !== first.type ? { placeType: value.type } : {}), ...(value.name.trim() !== first.name ? { name: value.name.trim() } : {}),
    ...(value.brandId !== first.brandId ? { brandId: value.brandId || null } : {}), ...(value.address !== first.address ? { address: value.address } : {}),
    ...(value.phone !== first.phone ? { phone: value.phone } : {}), ...(value.website !== first.website ? { website: value.website } : {}),
    ...(value.circle !== first.circle ? { geofenceM: value.circle } : {}), ...(moved && value.at ? { lat: value.at.lat, lng: value.at.lng } : {}),
    ...(facilitiesChanged ? { facilities: value.facilities } : {}),
  };
  const changed = Object.keys(body).length > 0;
  const pinOk = !moved || pinPlaced(value.at?.lat ?? null, value.at?.lng ?? null);
  async function save() {
    setBusy(true);
    setError("");
    try {
      await savePlace(desk.apiBase, desk.getToken, place.id, { ...body, reason: reason.trim() });
      onSaved("Saved", { ...("name" in body ? { name: value.name.trim() } : {}), ...("placeType" in body ? { type: value.type } : {}) });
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
      <TypePicker taxonomy={taxonomy} value={value.type} onChange={(slug) => set({ type: slug, facilities: facilitiesAfterTypeChange(value.facilities, typeRow(taxonomy, slug)?.default_facilities || []) })} />
      <div className="pm-two"><Texts value={value} set={set} taxonomy={taxonomy} circle={type?.default_geofence_m || 50} /></div>
      <h3>Pin</h3>
      <PinPicker desk={desk} at={value.at} type={value.type} except={place.id} icon={iconFor("place_type", value.type)} radius={Number(value.circle) || type?.default_geofence_m || 50} onMove={(at) => set({ at })} />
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

export function AddPlace({ desk, taxonomy, onClose, onOpen, onCreated }: {
  desk: Desk; taxonomy: Taxonomy | null; onClose: () => void; onOpen: (id: string) => void; onCreated: (id: string, missing: string[], verified: boolean) => void;
}) {
  const phone = usePhone();
  const [step, setStep] = useState(1);
  const [value, setValue] = useState<Fields>({ type: "", name: "", brandId: "", address: "", phone: "", website: "", circle: "", at: null, facilities: [] });
  const [spot, setSpot] = useState<Spot | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (next: Partial<Fields>) => setValue((now) => ({ ...now, ...next }));
  const type = typeRow(taxonomy, value.type);
  const placed = pinPlaced(value.at?.lat ?? null, value.at?.lng ?? null);
  const copy = Boolean(spot?.duplicates.length);
  const ready = Boolean(value.type && value.name.trim() && placed && spot && !copy);
  async function save(verify: boolean) {
    setBusy(true);
    setError("");
    try {
      // Staff placed this pin by hand on the map, so "Save and verify" counts it as checked.
      const saved = await savePlace(desk.apiBase, desk.getToken, null, {
        placeType: value.type, name: value.name.trim(), brandId: value.brandId || null, address: value.address, phone: value.phone, website: value.website,
        lat: value.at?.lat, lng: value.at?.lng, geofenceM: null, facilities: value.facilities, verify, ...(verify ? { pinState: "confirmed" } : {}), reason: verify ? "Verified" : "Created",
      });
      onCreated(saved.id, saved.missing || [], verify);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  const what = <TypePicker taxonomy={taxonomy} value={value.type} onChange={(slug) => set({ type: slug })} />;
  const where = <PinPicker desk={desk} at={value.at} type={value.type} icon={iconFor("place_type", value.type)} radius={type?.default_geofence_m || 50} height={phone ? 420 : 300} onMove={(at) => set({ at })} onSpot={setSpot} onOpenCopy={(place) => onOpen(place.id)} />;
  const facilities = <><h3>Facilities</h3><FacilityChips key={value.type} taxonomy={taxonomy} type={value.type} value={value.facilities} onChange={(next) => set({ facilities: next })} /></>;
  const wrong = error ? <p className="pm-error" role="alert">{error}</p> : null;
  const saves = <>
    <button type="button" className="pm-btn" disabled={busy || !ready} onClick={() => void save(false)}>Save for later</button>
    <button type="button" className="pm-btn pm-btn-main" disabled={busy || !ready} onClick={() => void save(true)}>{busy ? "Saving…" : "Save and verify"}</button>
  </>;
  if (phone) {
    return (
      <Popup title="Add a place" full busy={busy} onClose={onClose} footer={step === 3 ? saves : (
        <button type="button" className="pm-btn pm-btn-main" disabled={step === 1 ? !value.type : !placed || !spot || copy} onClick={() => setStep(step + 1)}>{step === 1 ? "Next" : "Pin is here"}</button>
      )}>
        <div className="pm-steps" role="img" aria-label={`Step ${step} of 3`}>{[1, 2, 3].map((n) => <span key={n} data-on={n <= step || undefined} />)}</div>
        {step > 1 ? <button type="button" className="pm-btn pm-back" disabled={busy} onClick={() => setStep(step - 1)}><ArrowLeft size={18} aria-hidden="true" />Back</button> : null}
        {step === 1 ? <><h3>What is it?</h3>{what}</> : step === 2 ? <><h3>Where is it?</h3>{where}</> : <>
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
