import { useEffect, useState } from "react";
import { stationFuelService } from "../../services/stationFuelService";
import { PinMap, type Pin } from "./PinMap";
import { PlaceFinder } from "./PlaceFinder";
import { loadSpot, type NearPlace, type Spot } from "./registerApi";
import { countryFor, outsideLine, pinPlaced } from "./registerFormat";

export type Desk = { apiBase: string; getToken: () => Promise<string | null> };
export type At = { lat: number; lng: number };

/** Search a place or move the pin on the map. Says which parish it is in and shows a copy that is already here. */
export function PinPicker({ desk, at, type, except, icon, radius, height = 260, country, others = [], known = [], copyLabel = "Open", google, brand = "", start, onMove, onSpot, onOpenCopy, onAnother }: {
  desk: Desk; at: At | null; type: string; except?: string; icon: string | null; radius: number; height?: number; /** Two letters: where to look before there is a pin. */ country?: string; /** Other places to see beside the pin. */ others?: Pin[]; /** Copies the page already lists itself. */ known?: string[]; copyLabel?: string; /** A button that opens Google Maps at the pin. */ google?: boolean; /** Another brand here is another place, so it is no copy. */ brand?: string; /** Where to look first, before there is a pin. */ start?: At;
  onMove: (at: At) => void; onSpot?: (spot: Spot | null) => void; onOpenCopy?: (place: NearPlace) => void; /** It looks the same, but it is a second one. */ onAnother?: (place: NearPlace) => void;
}) {
  const [spot, setSpot] = useState<Spot | null>(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const [goes, setGoes] = useState(0);
  const [hand, setHand] = useState(0);
  const lat = at?.lat, lng = at?.lng;
  const inside = pinPlaced(lat ?? null, lng ?? null);

  useEffect(() => {
    let off = false;
    setSpot(null);
    setFailed(false);
    onSpot?.(null);
    if (!inside || lat == null || lng == null) return;
    const wait = window.setTimeout(() => {
      loadSpot(desk.apiBase, desk.getToken, lat, lng, type, except, { brand, circle: radius }).then((next) => { if (!off) { setSpot(next); onSpot?.(next); } }).catch(() => { if (!off) setFailed(true); });
    }, 250);
    return () => { off = true; window.clearTimeout(wait); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lat, lng, type, except, brand, inside, tries]);

  const move = (next: At) => onMove({ lat: Number(next.lat.toFixed(7)), lng: Number(next.lng.toFixed(7)) });
  const here = countryFor(lat ?? null, lng ?? null, country);
  const copy = spot?.duplicates.find((d) => !known.includes(d.id));
  return (
    <div className="pm-pinpick">
      <PlaceFinder country={here} near={inside ? at : null} hand={hand} other={(typed) => stationFuelService.geocodeAddress(`${typed}, ${here.name}`)} onPick={(next) => { setGoes((n) => n + 1); move(next); }} />
      <PinMap pins={at ? [{ ...at, icon }, ...others.map((o) => ({ ...o, main: false }))] : []} link={false} radius={radius} height={height} start={start} google={google} goes={goes} onPick={(a, b) => { setHand((n) => n + 1); move({ lat: a, lng: b }); }}
        label={!at ? "Tap the map to drop the pin" : !inside ? outsideLine() : spot?.parish || undefined} />
      {failed ? (
        <div className="pm-warn" role="alert"><span>Couldn't check this spot</span><button type="button" className="pm-btn" onClick={() => setTries(tries + 1)}>Try again</button></div>
      ) : null}
      {copy ? (
        <div className="pm-warn" role="status">
          <span><strong>{copy.name}</strong> is already here</span>
          {onAnother ? <button type="button" className="pm-btn" onClick={() => onAnother(copy)}>It's another one</button> : null}
          {onOpenCopy ? <button type="button" className="pm-btn" onClick={() => onOpenCopy(copy)}>{copyLabel}</button> : null}
        </div>
      ) : null}
    </div>
  );
}
