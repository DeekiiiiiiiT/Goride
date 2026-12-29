import { readFileSync } from "node:fs";
import { join } from "node:path";
import { TESTCOPY_SLOT } from "./testcopySlot";
/** The test copy's address and public key, for building the website against it. */
export function websiteEnv(api: string): Record<string, string> {
  const own = readFileSync(join(__dirname, `../apps/plug/.env.testcopy${TESTCOPY_SLOT === "a" ? "" : `-${TESTCOPY_SLOT}`}`), "utf8"), of = (k: string) => new RegExp(`^${k}=(.*)$`, "m").exec(own)?.[1].trim() ?? "";
  return { VITE_SUPABASE_URL: api, VITE_SUPABASE_PUBLISHABLE_KEY: of("VITE_SUPABASE_PUBLISHABLE_KEY") };
}
