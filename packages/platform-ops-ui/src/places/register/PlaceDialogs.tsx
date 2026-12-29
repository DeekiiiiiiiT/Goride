import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftRight, CircleCheck, CircleX, Search } from "lucide-react";
import type { Taxonomy } from "../placesApi";
import { PlaceIcon } from "../look/PlaceIcon";
import { Popup } from "../look/Popup";
import { WORK_ICON, iconFor, typeTint } from "../look/placeIcons";
import { PinMap } from "./PinMap";
import { PinPicker, type At, type Desk } from "./PinPicker";
import { brandRows, facilityRows, PickList, Reason, StatusChip, TypePicker } from "./placeParts";
import { bulkPlaces, loadPlace, loadRegister, loadSpot, markDifferent, mergePlaces, savePlace, verifyPlace, type PlaceDetail } from "./registerApi";
import { distanceLabel, metresApart, notReady, showName, type RegisterRow } from "./registerFormat";

/** Verify said no: what is missing, each with the button that fixes it. */
export function NotReady({ desk, taxonomy, detail, missing, onClose, onChanged, onEdit, onJoin, onVerified, onVerify, onBrand }: {
  desk: Desk; taxonomy: Taxonomy | null; detail: PlaceDetail; missing: string[]; onClose: () => void; onChanged: () => void; onEdit: () => void; onJoin: () => void; onVerified: () => void;
  /** Review passes its own: approving there also closes the suggestion. */
  onVerify?: () => Promise<string[]>;
  /** For a form behind this one that shows the brand too. */
  onBrand?: (id: string) => void;
}) {
  const place = detail.place;
  const [left, setLeft] = useState(missing);
  const [fixing, setFixing] = useState<"brand" | "pin" | null>(null);
  const [brandId, setBrandId] = useState("");
  const [at, setAt] = useState<At | null>(place.lat != null && place.lng != null ? { lat: place.lat, lng: place.lng } : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const rows = notReady(left);
  const word = taxonomy?.placeTypes.find((row) => row.slug === place.place_type)?.brand_label || "Brand";
  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    try { await work(); } catch (err) { setError((err as Error).message); }
    setBusy(false);
  }
  const fix = (body: Record<string, unknown>, done: string[]) => run(async () => {
    await savePlace(desk.apiBase, desk.getToken, place.id, body);
    setLeft((now) => now.filter((item) => !done.includes(item)));
    setFixing(null);
    if (body.brandId) onBrand?.(String(body.brandId));
    onChanged();
  });
  const verify = () => run(async () => {
    const still = await (onVerify ? onVerify() : verifyPlace(desk.apiBase, desk.getToken, place.id));
    if (still.length) setLeft(still); else onVerified();
  });
  const wrong = error ? <p className="pm-error" role="alert">{error}</p> : null;
  if (fixing === "brand") {
    return (
      <Popup title={`Pick a ${word.toLowerCase()}`} icon={WORK_ICON.brand} colour="#fff2cc" width={520} busy={busy} onClose={() => setFixing(null)} footer={<>
        <button type="button" className="pm-btn" disabled={busy} onClick={() => setFixing(null)}>Back</button>
        <button type="button" className="pm-btn pm-btn-main" disabled={busy || !brandId} onClick={() => void fix({ brandId, reason: `${word} picked` }, ["Brand", word])}>Save</button>
      </>}><PickList label={`Find a ${word.toLowerCase()}`} rows={brandRows(taxonomy, place.place_type)} value={brandId} onChange={setBrandId} />{wrong}</Popup>
    );
  }
  if (fixing === "pin") {
    const moved = at && (at.lat !== place.lat || at.lng !== place.lng);
    return (
      <Popup title="Is the pin right?" icon={WORK_ICON.pinChecked} colour="#f8cecc" width={640} full busy={busy} onClose={() => setFixing(null)} footer={<>
        <button type="button" className="pm-btn" disabled={busy} onClick={() => setFixing(null)}>Back</button>
        <button type="button" className="pm-btn pm-btn-main" disabled={busy || !at} onClick={() => void fix({ ...(moved ? { lat: at.lat, lng: at.lng } : {}), pinState: "confirmed", reason: "Confirm pin" }, ["Pin checked", "Pin", "Pin inside the country"])}>Pin is here</button>
      </>}><PinPicker desk={desk} at={at} type={place.place_type} except={place.id} icon={iconFor("place_type", place.place_type)} radius={place.geofence_m || 50} height={340} onMove={setAt} />{wrong}</Popup>
    );
  }
  return (
    <Popup title={rows.length ? "Not ready to verify" : "Ready to verify"} icon={rows.length ? WORK_ICON.attention : WORK_ICON.verified} colour={rows.length ? "#fef3c7" : "#d5e8d4"} width={520} busy={busy} onClose={onClose} footer={<>
      <button type="button" className="pm-btn" disabled={busy} onClick={onClose}>Close</button>
      <button type="button" className="pm-btn pm-btn-main" disabled={busy || rows.length > 0} onClick={() => void verify()}>Verify</button>
    </>}>
      <div className="pm-thing"><PlaceIcon name={iconFor("place_type", place.place_type)} colour={typeTint(place.place_type)} /><span>{showName(place.name)}<small className="pm-quiet pm-block-line">{place.parish}</small></span></div>
      <ul className="pm-checks">
        {rows.some((row) => row.fix === "pin" && row.button === "Move pin") ? null : <li><CircleCheck size={22} className="pm-yes" aria-hidden="true" /><span>On the map</span></li>}
        {rows.map((row) => (
          <li key={row.text}><CircleX size={22} className="pm-no" aria-hidden="true" /><span>{row.text}</span>
            {row.fix ? <button type="button" className="pm-btn" disabled={busy} onClick={() => (row.fix === "edit" ? onEdit() : row.fix === "join" ? onJoin() : setFixing(row.fix as "brand" | "pin"))}>{row.button}</button> : null}</li>
        ))}
      </ul>
      {wrong}
    </Popup>
  );
}

/** Two records of one place: pick the other one from the places close by, choose which stays, join. */
export function JoinPlaces({ desk, id, other, onClose, onDone }: { desk: Desk; id: string; other?: string; onClose: () => void; onDone: (keep: string, message: string) => void }) {
  const [otherId, setOtherId] = useState(other || "");
  const [keepFirst, setKeepFirst] = useState(true);
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { const wait = window.setTimeout(() => setSearch(typed.trim()), 300); return () => window.clearTimeout(wait); }, [typed]);
  const read = (which: string) => ({ queryKey: ["places-register", "place", which], queryFn: () => loadPlace(desk.apiBase, desk.getToken, which), enabled: Boolean(which) });
  const one = useQuery(read(id)), two = useQuery(read(otherId));
  const a = one.data?.place, b = otherId ? two.data?.place : undefined;
  const near = useQuery({ queryKey: ["places-register", "near", id], enabled: Boolean(a?.lat != null && !otherId), queryFn: () => loadSpot(desk.apiBase, desk.getToken, a!.lat!, a!.lng!, a!.place_type, id) });
  const found = useQuery({ queryKey: ["places-register", "find", search], enabled: search.length > 1 && !otherId, queryFn: () => loadRegister(desk.apiBase, desk.getToken, { q: search }) });
  if (one.isError || two.isError) return <Popup title="Same place twice?" onClose={onClose}><p className="pm-error" role="alert">Couldn't load these places</p></Popup>;
  if (!a) return <Popup title="Same place twice?" onClose={onClose}><div className="pm-skel" style={{ height: 200 }} /></Popup>;
  if (!otherId) {
    const rows = search.length > 1
      ? (found.data?.rows || []).filter((row) => row.id !== id).slice(0, 12).map((row) => ({ id: row.id, name: row.name, type: row.place_type, note: a.lat != null && row.lat != null && row.lng != null ? distanceLabel(metresApart({ lat: a.lat!, lng: a.lng! }, { lat: row.lat, lng: row.lng })) : "" }))
      : (near.data?.nearby || []).map((row) => ({ id: row.id, name: row.name, type: row.place_type, note: distanceLabel(row.distance_m) }));
    const waiting = search.length > 1 ? found.isLoading : near.isLoading;
    return (
      <Popup title={`Which place is ${showName(a.name)} the same as?`} icon={iconFor("place_type", a.place_type) || undefined} colour={typeTint(a.place_type)} width={560} full onClose={onClose}>
        <div className="pm-search"><Search size={18} aria-hidden="true" /><input aria-label="Search places" placeholder="Search places" value={typed} onChange={(event) => setTyped(event.target.value)} /></div>
        <p className="pm-kicker">{search.length > 1 ? "Results" : "Close by"}</p>
        <div className="pm-pickrows">
          {rows.map((row) => <button key={row.id} type="button" className="pm-row" onClick={() => setOtherId(row.id)}><PlaceIcon name={iconFor("place_type", row.type)} colour={typeTint(row.type)} /><span className="pm-name">{showName(row.name)}</span><span className="pm-count">{row.note}</span></button>)}
          {rows.length ? null : <p className="pm-quiet">{waiting ? "Looking…" : search.length > 1 ? "No places match" : "Nothing within 1 km. Search by name."}</p>}
        </div>
      </Popup>
    );
  }
  if (!b) return <Popup title="Same place twice?" onClose={onClose}><div className="pm-skel" style={{ height: 200 }} /></Popup>;
  const metres = a.lat != null && a.lng != null && b.lat != null && b.lng != null ? metresApart({ lat: a.lat, lng: a.lng }, { lat: b.lat, lng: b.lng }) : null;
  const keep = keepFirst ? a : b, drop = keepFirst ? b : a;
  const run = async (work: () => Promise<unknown>, message: string, stay: string) => {
    setBusy(true);
    setError("");
    try { await work(); onDone(stay, message); } catch (err) { setError((err as Error).message); setBusy(false); }
  };
  const card = (place: typeof a, first: boolean) => {
    const on = keepFirst === first;
    return (
      <button type="button" className="pm-pick pm-joincard" aria-pressed={on} onClick={() => setKeepFirst(first)}>
        <span className="pm-jointop"><PlaceIcon name={iconFor("place_type", place.place_type)} colour={typeTint(place.place_type)} /><span className={`pm-chip${on ? " pm-chip-main" : ""}`}>{on ? "Keep this one" : "Joins into it"}</span></span>
        <strong>{showName(place.name)}</strong>
        <StatusChip status={place.status} />
        <small>{(place.place_facility || []).length} facilities · {(place.place_alias || []).length} other names</small>
      </button>
    );
  };
  return (
    <Popup title="Same place twice?" width={820} full busy={busy} onClose={onClose} footer={<>
      <button type="button" className="pm-btn" disabled={busy || !reason.trim()} onClick={() => void run(() => markDifferent(desk.apiBase, desk.getToken, a.id, b.id, reason.trim()), "Kept as two places", a.id)}>Not the same place</button>
      <button type="button" className="pm-btn pm-btn-main" disabled={busy || !reason.trim()} onClick={() => void run(() => mergePlaces(desk.apiBase, desk.getToken, id, keep.id, drop.id, reason.trim()), `Joined into ${showName(keep.name)}`, keep.id)}>{busy ? "Saving…" : "Join them"}</button>
    </>}>
      {metres == null ? null : <PinMap height={170} line={distanceLabel(metres)} pins={[{ lat: a.lat!, lng: a.lng!, icon: iconFor("place_type", a.place_type), main: keepFirst }, { lat: b.lat!, lng: b.lng!, icon: iconFor("place_type", b.place_type), main: !keepFirst }]} />}
      {a.place_type !== b.place_type ? <div className="pm-warn"><span>These are two different types of place</span></div> : null}
      <div className="pm-join">{card(a, true)}<button type="button" className="pm-iconbtn pm-round" aria-label="Swap which one stays" onClick={() => setKeepFirst(!keepFirst)}><ArrowLeftRight size={20} /></button>{card(b, false)}</div>
      <p>Names, facilities and history move over.</p>
      <Reason value={reason} onChange={setReason} />
      {error ? <p className="pm-error" role="alert">{error}</p> : null}
    </Popup>
  );
}

export type Bulk = "set_brand" | "pin_confirmed" | "verify" | "type" | "add-facility" | "remove-facility" | "duplicate_of";
const BULK: Record<Bulk, { title: string; go: string; icon: string; tint: string; extra?: string }> = {
  set_brand: { title: "Set brand on", go: "Set on", icon: WORK_ICON.brand, tint: "#ffe6cc", extra: "brandId" },
  pin_confirmed: { title: "Pins are right on", go: "Confirm", icon: WORK_ICON.pinChecked, tint: "#f8cecc" },
  verify: { title: "Verify", go: "Verify", icon: WORK_ICON.verified, tint: "#d5e8d4" },
  type: { title: "Change type on", go: "Change", icon: "card-index-dividers", tint: "#dbe6ff", extra: "placeType" },
  "add-facility": { title: "Add a facility to", go: "Add to", icon: WORK_ICON.facilityChange, tint: "#fff2cc", extra: "facility" },
  "remove-facility": { title: "Remove a facility from", go: "Remove from", icon: WORK_ICON.facilityChange, tint: "#fff2cc", extra: "facility" },
  duplicate_of: { title: "Join", go: "Join", icon: "round-pushpin", tint: "#dbe6ff", extra: "duplicateOf" },
};

export function ChangeMany({ desk, taxonomy, action, picked, onClose, onDone, onPartly }: { desk: Desk; taxonomy: Taxonomy | null; action: Bulk; picked: RegisterRow[]; onClose: () => void; onDone: (message: string) => void; onPartly: () => void }) {
  const [extra, setExtra] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [blocked, setBlocked] = useState<{ row: RegisterRow; why: string }[] | null>(null);
  const spec = BULK[action];
  const many = `${picked.length} ${picked.length === 1 ? "place" : "places"}`;
  async function save() {
    setBusy(true);
    setError("");
    try {
      const result = await bulkPlaces(desk.apiBase, desk.getToken, { action, ids: picked.map((row) => row.id), reason: reason.trim(), ...(spec.extra ? { [spec.extra]: extra } : {}) });
      const no = (result.blocked || []).map((id) => ({ row: picked.find((row) => row.id === id)!, why: notReady(result.why?.[id] || []).map((item) => item.text).join(", ") })).filter((item) => item.row);
      if (no.length) { setBlocked(no); setBusy(false); onPartly(); } else onDone(`${many} changed`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
      onPartly(); // some may already be saved: show what is true now
    }
  }
  if (blocked) {
    const ok = picked.length - blocked.length;
    return (
      <Popup title={`${ok} verified, ${blocked.length} not ready`} icon={WORK_ICON.attention} colour="#fef3c7" width={560} onClose={() => onDone(`${ok} verified`)} footer={<button type="button" className="pm-btn pm-btn-main" onClick={() => onDone(`${ok} verified`)}>Done</button>}>
        <ul className="pm-checks">{blocked.map((item) => <li key={item.row.id}><PlaceIcon name={iconFor("place_type", item.row.place_type)} colour={typeTint(item.row.place_type)} size="small" /><span>{showName(item.row.name)}<small className="pm-quiet pm-block-line">{item.why}</small></span></li>)}</ul>
      </Popup>
    );
  }
  return (
    <Popup title={`${spec.title} ${many}`} icon={spec.icon} colour={spec.tint} width={560} busy={busy} onClose={onClose} footer={<>
      <button type="button" className="pm-btn pm-notphone" disabled={busy} onClick={onClose}>Cancel</button>
      <button type="button" className="pm-btn pm-btn-main" disabled={busy || !reason.trim() || Boolean(spec.extra && !extra)} onClick={() => void save()}>{busy ? "Saving…" : `${spec.go} ${many}`}</button>
    </>}>
      {action === "set_brand" ? <PickList label="Find a brand" rows={brandRows(taxonomy)} value={extra} onChange={setExtra} /> : null}
      {spec.extra === "facility" ? <PickList label="Find a facility" rows={facilityRows(taxonomy)} value={extra} onChange={setExtra} /> : null}
      {action === "type" ? <TypePicker taxonomy={taxonomy} value={extra} onChange={setExtra} /> : null}
      {action === "duplicate_of" ? <><h3>Which one stays?</h3><div className="pm-pickrows" role="group" aria-label="Which one stays?">{picked.map((row) => (
        <button key={row.id} type="button" className="pm-row" aria-pressed={extra === row.id} onClick={() => setExtra(row.id)}><PlaceIcon name={iconFor("place_type", row.place_type)} colour={typeTint(row.place_type)} /><span className="pm-name">{showName(row.name)}</span>{extra === row.id ? <span className="pm-chip pm-chip-main">Keep</span> : null}</button>
      ))}</div></> : (
        <div className="pm-chipset">{picked.slice(0, 8).map((row) => <span key={row.id} className="pm-chip"><PlaceIcon name={iconFor("place_type", row.place_type)} colour={typeTint(row.place_type)} size="peek" />{showName(row.name)}</span>)}{picked.length > 8 ? <span className="pm-chip">+{picked.length - 8} more</span> : null}</div>
      )}
      <Reason value={reason} onChange={setReason} />
      {error ? <p className="pm-error" role="alert">{error}</p> : null}
    </Popup>
  );
}
