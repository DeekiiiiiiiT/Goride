/** Where the files of part and shop photos go. Plan §16.16. Reading what the app sent: _shared/photoPair.ts. */
import { R2Client, r2ConfigFromEnv } from "../_shared/objectStorage/r2Client.ts";
export { BAD_PHOTO, type BadPhoto, MAX_BIG, MAX_BYTES, MAX_SMALL, type Picture, readPhoto } from "../_shared/photoPair.ts";

/** One day: a deleted photo can't stay in caches for long. */
const CACHE = "public, max-age=86400";

export type PhotoFiles = {
  put: (key: string, bytes: Uint8Array, type: string) => Promise<void>;
  remove: (keys: string[]) => Promise<void>;
};

const LOCAL = new Set(["host.docker.internal", "127.0.0.1", "localhost"]);
/**
 * Where the files are kept. Live: Roam's public picture storage.
 * Test copy: `PARTNERS_LOCAL_FILES`, a small file store on the same computer. Only a local address is taken, so this
 * setting can never send live photos somewhere else.
 */
export function photoFiles(env: (name: string) => string | undefined = (n) => Deno.env.get(n)): PhotoFiles {
  const local = env("PARTNERS_LOCAL_FILES")?.trim();
  let r2: R2Client;
  if (local) {
    const to = new URL(local);
    if (to.protocol !== "http:" || !LOCAL.has(to.hostname)) throw new Error("PARTNERS_LOCAL_FILES is for a test copy on this computer only");
    r2 = new R2Client({ accountId: "testcopy", accessKeyId: "testcopy", secretAccessKey: "testcopy", publicBaseUrl: null },
      (url, init) => fetch(new URL(new URL(String(url)).pathname, to), init));
  } else r2 = new R2Client(r2ConfigFromEnv(env));
  return {
    put: (key, bytes, type) => r2.put("public", key, bytes, type, CACHE),
    remove: (keys) => r2.remove("public", keys),
  };
}
