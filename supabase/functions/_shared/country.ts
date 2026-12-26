/** Which country is a pin in? The database decides (geo.country_at), so a new country needs no change here. */

// deno-lint-ignore no-explicit-any
type Db = { schema: (name: string) => { rpc: (fn: string, args: Record<string, unknown>) => any } };

/** Said wherever a pin is refused. */
export const NO_COUNTRY = "Pin isn't in a country Roam covers";

const number = (v: unknown) => (v == null || v === "" ? Number.NaN : Number(v));

/** The two-letter code, or null for a pin that is missing, wrong or in no country. */
export async function countryAt(sb: Db, lat: unknown, lng: unknown): Promise<string | null> {
  const p_lat = number(lat);
  const p_lng = number(lng);
  if (!(Math.abs(p_lat) <= 90) || !(Math.abs(p_lng) <= 180)) return null;
  const { data, error } = await sb.schema("geo").rpc("country_at", { p_lat, p_lng });
  if (error) throw new Error(error.message || "Could not check the pin");
  return (data as string | null) ?? null;
}
