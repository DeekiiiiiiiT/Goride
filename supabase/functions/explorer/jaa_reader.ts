/**
 * Reads JAA's public gas price page (docs/plans/dominion-jaa.md §8). JAA has agreed Roam may use the data.
 *
 * - The address is fixed; no address ever comes from a person or a database row.
 * - An honest name, no cookies and nothing about Roam's stations or customers is sent.
 * - One small request first; the full read (about 12 requests, one a second) only when JAA has a new upload.
 * - Everything is checked before it is handed over. Any doubt throws, and the last good upload stays.
 * - 401, 403 and 429 stop the read. Roam never tries to get round a block.
 */
export type JaaRow = {
  id: string;
  company: string;
  station: string;
  address: string;
  parish: string;
  fuel: string;
  price: number;
  price_date: string;
};
export type JaaUpload = { batchId: string; uploadedAt: string | null; rows: JaaRow[] };

export class JaaReadError extends Error {
  constructor(message: string, readonly blocked = false) {
    super(message);
  }
}

const LIVE = "https://www.calljaa.com";
/** The test copy reads a pretend JAA page on this computer, never the real one. */
const TEST = "http://host.docker.internal:54990";
export const FUELS = ["E10 - 87", "E10 - 90", "Diesel", "ULSD", "OCTANE 93"];
const PER_PAGE = 100;
const MAX_ROWS = 2000;
const LIMIT_MS = 15_000;

export function jaaOrigin(supabaseUrl: string): string {
  try {
    return /^(kong|localhost|127\.0\.0\.1|host\.docker\.internal|supabase_kong.*)$/.test(new URL(supabaseUrl).hostname) ? TEST : LIVE;
  } catch {
    return LIVE;
  }
}

type Deps = { fetch: typeof fetch; wait: (ms: number) => Promise<void> };
const defaults: Deps = { fetch: (...a) => fetch(...a), wait: (ms) => new Promise((r) => setTimeout(r, ms)) };

async function ask(deps: Deps, url: string, init: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await deps.fetch(url, {
      ...init,
      headers: { "User-Agent": "RoamDominion", ...(init.headers || {}) },
      redirect: "error",
      signal: AbortSignal.timeout(LIMIT_MS),
    });
  } catch {
    throw new JaaReadError("JAA's page didn't answer.");
  }
  if ([401, 403, 429].includes(res.status)) throw new JaaReadError("JAA's page refused the check.", true);
  if (!res.ok) throw new JaaReadError(`JAA's page had a problem (${res.status}).`);
  return res;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max).trim() : "");

/** One JAA row, or an error when anything needed is missing. JAA's text stays plain text. */
export function rowOf(raw: Record<string, unknown>, fuel: string): JaaRow & { batch: string; uploaded: string } {
  const row = {
    id: String(raw.id ?? "").slice(0, 40),
    company: str(raw.company_name, 120),
    station: str(raw.station_name, 200),
    address: str(raw.address, 300),
    parish: str(raw.region_name, 60),
    fuel: str(raw.fuel_type, 40),
    price: Number(raw.fuel_price),
    price_date: str(raw.price_date, 10),
    batch: str(raw.batch_id, 80),
    uploaded: str(raw.created_at, 30),
  };
  const good = row.id && row.company && row.station && row.parish && row.fuel === fuel && row.batch && Number.isFinite(row.price) && row.price > 0 &&
    DAY.test(row.price_date) && !Number.isNaN(Date.parse(row.price_date));
  if (!good) throw new JaaReadError("JAA's page has changed. Nothing was saved.");
  return row;
}

/** "2026-12-15 05:22:51" (JAA's server clock, UTC) as an ISO time. */
export function uploadedAt(raw: string): string | null {
  const ms = Date.parse(`${raw.replace(" ", "T")}Z`);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

/** The new upload, or null when it is the one we already have. */
export async function readJaa(origin: string, haveBatch: string | null, deps: Deps = defaults): Promise<JaaUpload | null> {
  const page = await (await ask(deps, `${origin}/fuel-prices/`, {})).text();
  const code = page.match(/jaaFuel\s*=\s*\{[^}]*"nonce"\s*:\s*"([A-Za-z0-9]+)"/)?.[1];
  if (!code) throw new JaaReadError("JAA's page has changed. Nothing was saved.");

  const list = async (fuel: string, perPage: number, offset: number) => {
    const res = await ask(deps, `${origin}/wp-admin/admin-ajax.php`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        action: "jaa_fuel_fetch_prices",
        nonce: code,
        fuel_type: fuel,
        region: "",
        company: "",
        order_by: "",
        per_page: String(perPage),
        offset: String(offset),
      }).toString(),
    });
    const body = (await res.json().catch(() => null)) as { success?: boolean; data?: { rows?: unknown; total?: unknown } } | null;
    const total = Number(body?.data?.total);
    if (body?.success !== true || !Array.isArray(body.data?.rows) || !Number.isInteger(total) || total < 0 || total > MAX_ROWS) {
      throw new JaaReadError("JAA's page has changed. Nothing was saved.");
    }
    return { total, rows: (body.data.rows as Record<string, unknown>[]).map((r) => rowOf(r ?? {}, fuel)) };
  };

  const first = await list(FUELS[0], 1, 0);
  if (!first.rows[0]) throw new JaaReadError("JAA's list is empty. Nothing was saved.");
  const batchId = first.rows[0].batch;
  if (batchId === haveBatch) return null;

  const rows: JaaRow[] = [];
  const seen = new Set<string>();
  for (const fuel of FUELS) {
    let got = 0;
    for (let offset = 0, total = 1; offset < total; offset += PER_PAGE) {
      await deps.wait(1000);
      const part = await list(fuel, PER_PAGE, offset);
      total = part.total;
      for (const { batch, uploaded: _u, ...row } of part.rows) {
        if (batch !== batchId) throw new JaaReadError("JAA was updating its list. Try again later.");
        if (seen.has(row.id)) throw new JaaReadError("JAA's list repeated a row. Nothing was saved.");
        seen.add(row.id);
        rows.push(row);
        got++;
      }
      if (offset + PER_PAGE >= total && got !== total) throw new JaaReadError("JAA's list was cut short. Nothing was saved.");
    }
  }
  return { batchId, uploadedAt: uploadedAt(first.rows[0].uploaded), rows };
}
