/**
 * Private staff-only files (catalogue drawings). Live: the private R2 bucket.
 * Test copy: `CATALOGUE_LOCAL_FILES`, the small file store on the same computer. Only a local address is taken, so this
 * setting can never send live drawings somewhere else.
 */
import { R2Client, r2ConfigFromEnv } from "./r2Client.ts";

const LOCAL = new Set(["host.docker.internal", "127.0.0.1", "localhost"]);
const LINK_SECONDS = 3600;
/** Links are dated to the last half hour, so the same drawing keeps the same address and the browser can reuse it. */
const LINK_STEP_MS = 30 * 60_000;

export type PrivateFiles = {
  /** The storage client, for code that already takes one (private bucket only). */
  client: R2Client;
  link(key: string): Promise<string>;
};

export function privateFiles(env: (name: string) => string | undefined = (n) => Deno.env.get(n)): PrivateFiles | null {
  const local = env("CATALOGUE_LOCAL_FILES")?.trim();
  if (local) {
    const to = new URL(local);
    if (to.protocol !== "http:" || !LOCAL.has(to.hostname)) {
      throw new Error("CATALOGUE_LOCAL_FILES is for a test copy on this computer only");
    }
    const client = new R2Client(
      { accountId: "testcopy", accessKeyId: "testcopy", secretAccessKey: "testcopy", publicBaseUrl: null },
      (url, init) => fetch(new URL(new URL(String(url)).pathname, to), init),
    );
    return {
      client,
      link: (key) => Promise.resolve(`http://127.0.0.1:${to.port}${new URL(client.objectUrl("private", key)).pathname}`),
    };
  }
  let client: R2Client;
  try {
    client = new R2Client(r2ConfigFromEnv(env));
  } catch {
    return null;
  }
  return {
    client,
    link: (key) =>
      client.presignDownload("private", key, LINK_SECONDS, undefined, new Date(Math.floor(Date.now() / LINK_STEP_MS) * LINK_STEP_MS)),
  };
}
