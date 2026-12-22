import { decodePlusCode, isFullPlusCode, isValidPlusCode, recoverShortCode, stationFuelService } from "@roam/platform-ops-ui";

export const NOT_A_CODE = "That isn't a plus code. Example: 7794WR3W+X66 or VQ85+WMP, Hayes";
export const CODE_UNREADABLE = "Couldn't read that plus code. Try the full code, like 7794WR3W+X66.";

/** Same box the server checks. */
export const insideJamaica = (lat: number, lng: number) =>
  Number.isFinite(lat) && Number.isFinite(lng) && lat >= 17.6 && lat <= 18.6 && lng >= -78.5 && lng <= -76.1;

/** A typed plus code ("WWWG+CQF, Old Harbour" or the full code) → its spot. Throws the line to show. */
export async function spotFromPlusCode(typed: string, near: { lat: number; lng: number }): Promise<{ lat: number; lng: number }> {
  const m = typed.trim().match(/^([^\s,]+)[\s,]*(.*)$/);
  const part = (m?.[1] || "").toUpperCase();
  const town = (m?.[2] || "").trim();
  if (!isValidPlusCode(part)) throw new Error(NOT_A_CODE);
  let full: string = part;
  if (!isFullPlusCode(part)) {
    const ref = town ? await stationFuelService.geocodeAddress(`${town}, Jamaica`).catch(() => near) : near;
    full = recoverShortCode(part, ref.lat, ref.lng) || "";
  }
  const p = full ? decodePlusCode(full) : null;
  if (!p) throw new Error(CODE_UNREADABLE);
  return { lat: Number(p.lat.toFixed(7)), lng: Number(p.lng.toFixed(7)) };
}
