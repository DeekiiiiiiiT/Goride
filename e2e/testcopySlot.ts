import { homedir } from "node:os";
import { join } from "node:path";

/**
 * Which local test-copy slot the Playwright checks run against: TESTCOPY_SLOT=a|b|c (default a).
 * Same numbers as scripts/lib/testcopySlots.mjs (keep the two in step):
 *   a  apps 5180-5184, Supabase 54321, database container supabase_db_Goride,   logins.json
 *   b  apps 5190-5194, Supabase 54421, database container supabase_db_Goride_b, logins-b.json
 *   c  apps 5200-5204, Supabase 54521, database container supabase_db_Goride_c, logins-c.json
 *
 *   $env:TESTCOPY_SLOT = "b"; pnpm check:fleet-settings
 */
const IDS = ["a", "b", "c"] as const;
export type SlotId = (typeof IDS)[number];

function slotId(): SlotId {
  const raw = (process.env.TESTCOPY_SLOT ?? "a").trim().toLowerCase();
  if (!(IDS as readonly string[]).includes(raw)) {
    throw new Error(`TESTCOPY_SLOT must be a, b or c (got "${raw}")`);
  }
  return raw as SlotId;
}

export const TESTCOPY_SLOT: SlotId = slotId();
const n = IDS.indexOf(TESTCOPY_SLOT);
const appBase = 5180 + n * 10;

export const TESTCOPY_PORTS = {
  dominion: appBase,
  fleet: appBase + 1,
  driver: appBase + 2,
  plug: appBase + 3,
  partners: appBase + 4,
  api: 54321 + n * 100,
} as const;

/** App link on this slot; host defaults to 127.0.0.1 (some checks use localhost). */
export function testcopyUrl(app: "dominion" | "fleet" | "driver" | "plug" | "partners" | "api", host = "127.0.0.1"): string {
  return `http://${host}:${TESTCOPY_PORTS[app]}`;
}

export const TESTCOPY_API = testcopyUrl("api");
export const TESTCOPY_DB_CONTAINER = TESTCOPY_SLOT === "a" ? "supabase_db_Goride" : `supabase_db_Goride_${TESTCOPY_SLOT}`;

/** The slot's private logins file (ROAM_TESTCOPY_LOGINS still wins when set). */
export const TESTCOPY_LOGINS =
  process.env.ROAM_TESTCOPY_LOGINS ||
  join(homedir(), ".roam-testcopy", TESTCOPY_SLOT === "a" ? "logins.json" : `logins-${TESTCOPY_SLOT}.json`);
