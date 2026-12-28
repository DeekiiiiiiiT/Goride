import { useEffect, useState } from "react";
import { LoaderCircle, Search } from "lucide-react";
import { stationFuelService } from "../../services/stationFuelService";
import { decodePlusCode, isFullPlusCode, isValidPlusCode, recoverShortCode } from "../../utils/plusCode";
import { PinMap, type Pin } from "./PinMap";
import { loadSpot, type NearPlace, type Spot } from "./registerApi";
import { countryFor, outsideLine, pinPlaced } from "./registerFormat";

export type Desk = { apiBase: string; getToken: () => Promise<string | null> };
export type At = { lat: number; lng: number };

/** An address, a plus code, or "18.01, -76.80" → its spot. */
async function findSpot(typed: string, near: At, country: string): Promise<At> {
  const pair = typed.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (pair) return { lat: Number(pair[1]), lng: Number(pair[2]) };
  const code = (typed.trim().split(/[\s,]+/)[0] || "").toUpperCase();
  if (isValidPlusCode(code)) {
    const town = typed.trim().slice(code.length).replace(/^[\s,]+/, "");
    const from = !isFullPlusCode(code) && town ? await stationFuelService.geocodeAddress(`${town}, ${country}`) : near;
    const full = isFullPlusCode(code) ? code : recoverShortCode(code, from.lat, from.lng);
    const spot = full ? decodePlusCode(full) : null;
    if (spot) return spot;
  }
  return stationFuelService.geocodeAddress(`${typed.trim()}, ${country}`);
}

/** Search an address or move the pin on the map. Says which parish it is in and shows a copy that is already here. */
export function PinPicker({ desk, at, type, except, icon, radius, height = 260, country, others = [], known = [], copyLabel = "Open", street, onMove, onSpot, onOpenCopy }: {
  desk: Desk; at: At | null; type: string; except?: string; icon: string | null; radius: number; height?: number; /** Two letters: where to look before there is a pin. */ country?: string; /** Other places to see beside the pin. */ others?: Pin[]; /** Copies the page already lists itself. */ known?: string[]; copyLabel?: string; /** A button that opens Street View at the pin. */ street?: boolean;
  onMove: (at: At) => void; onSpot?: (spot: Spot | null) => void; onOpenCopy?: (place: NearPlace) => void;
}) {
  const [typed, setTyped] = useState("");
  const [finding, setFinding] = useState(false);
  const [error, setError] = useState("");
  const [spot, setSpot] = useState<Spot | null>(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const lat = at?.lat, lng = at?.lng;
  const inside = pinPlaced(lat ?? null, lng ?? null);

  useEffect(() => {
    let off = false;
    setSpot(null);
    setFailed(false);
    onSpot?.(null);
    if (!inside || lat == null || lng == null) return;
    const wait = window.setTimeout(() => {
      loadSpot(desk.apiBase, desk.getToken, lat, lng, type, except).then((next) => { if (!off) { setSpot(next); onSpot?.(next); } }).catch(() => { if (!off) setFailed(true); });
    }, 250);
    return () => { off = true; window.clearTimeout(wait); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lat, lng, type, except, inside, tries]);

  const move = (next: At) => { setError(""); onMove({ lat: Number(next.lat.toFixed(7)), lng: Number(next.lng.toFixed(7)) }); };
  async function search() {
    if (!typed.trim() || finding) return;
    setFinding(true);
    setError("");
    try {
      const here = countryFor(at?.lat ?? null, at?.lng ?? null, country);
      const next = await findSpot(typed, at || { lat: (here.min_lat! + here.max_lat!) / 2, lng: (here.min_lng! + here.max_lng!) / 2 }, here.name);
      if (pinPlaced(next.lat, next.lng)) move(next); else setError(`That address is o${outsideLine().slice(1)}`);
    } catch {
      setError(`Couldn't find “${typed.trim()}”. Tap the map instead.`);
    } finally {
      setFinding(false);
    }
  }
  const copy = spot?.duplicates.find((d) => !known.includes(d.id));
  return (
    <div className="pm-pinpick">
      <div className="pm-findrow">
        <div className="pm-search">
          <Search size={18} aria-hidden="true" />
          <input aria-label="Search an address" placeholder="Search an address" value={typed} onChange={(event) => setTyped(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void search(); } }} />
        </div>
        <button type="button" className="pm-btn" disabled={!typed.trim() || finding} onClick={() => void search()}>{finding ? <LoaderCircle size={18} className="pm-turn" aria-label="Finding" /> : "Find"}</button>
      </div>
      {error ? <p className="pm-error" role="alert">{error}</p> : null}
      <PinMap pins={at ? [{ ...at, icon }, ...others.map((o) => ({ ...o, main: false }))] : []} link={false} radius={radius} height={height} street={street} onPick={(a, b) => move({ lat: a, lng: b })}
        label={!at ? "Tap the map to drop the pin" : !inside ? outsideLine() : spot?.parish || undefined} />
      {failed ? (
        <div className="pm-warn" role="alert"><span>Couldn't check this spot</span><button type="button" className="pm-btn" onClick={() => setTries(tries + 1)}>Try again</button></div>
      ) : null}
      {copy ? (
        <div className="pm-warn" role="status">
          <span><strong>{copy.name}</strong> is already here</span>
          {onOpenCopy ? <button type="button" className="pm-btn" onClick={() => onOpenCopy(copy)}>{copyLabel}</button> : null}
        </div>
      ) : null}
    </div>
  );
}
