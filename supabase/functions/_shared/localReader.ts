/**
 * Test copy only: the document reader's calls go to the stand-in reader on the same computer (`MANUAL_LOCAL_READER`,
 * scripts/testcopy-reader.mjs), so checks cost nothing and never send a file out. Only a local address is taken, so the
 * setting can never point live anywhere else. Unset (live): null, and the real reader is called as always.
 */
const LOCAL = new Set(["host.docker.internal", "127.0.0.1", "localhost"]);

export function localReaderFetch(env: (name: string) => string | undefined = (n) => Deno.env.get(n)): typeof fetch | null {
  const local = env("MANUAL_LOCAL_READER")?.trim();
  if (!local) return null;
  const to = new URL(local);
  if (to.protocol !== "http:" || !LOCAL.has(to.hostname)) {
    throw new Error("MANUAL_LOCAL_READER is for a test copy on this computer only");
  }
  return (input, init) => fetch(new URL(`/reader${new URL(String(input)).pathname}`, to), init);
}
