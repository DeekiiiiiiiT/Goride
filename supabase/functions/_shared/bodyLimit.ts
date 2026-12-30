/** No call may send more than it needs to: one limit before anything is read into memory. */
export const JSON_MOST = 256 * 1024;

/** Reads at most `most` bytes. Null when there is more: the rest is given up, or with `leave` left for whoever reads on. */
export async function readMost(stream: ReadableStream<Uint8Array>, most: number, leave = false): Promise<Uint8Array | null> {
  const parts: Uint8Array[] = [], reader = stream.getReader(); let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > most && leave) { reader.releaseLock(); return null; }
    if (size > most) { await reader.cancel().catch(() => undefined /* the sender hung up first */); return null; }
    parts.push(value);
  }
  const all = new Uint8Array(size); let at = 0;
  for (const p of parts) { all.set(p, at); at += p.byteLength; }
  return all;
}

/** The live server never delivers an answer while part of what was sent is still unread: the phone waits 160 seconds and gets nothing.
 *  So whatever a refusal left behind is read and thrown away, never kept in memory. */
const DRAIN_MOST = 32 * 1024 * 1024;
async function drain(req: Request): Promise<void> {
  // Not `bodyUsed`: that is already true when only part of it was read.
  if (!req.body || req.body.locked) return;
  const reader = req.body.getReader(); let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      size += value.byteLength;
      if (size > DRAIN_MOST) { await reader.cancel(); return; }
    }
  } catch { /* the sender hung up first: nobody is waiting for the answer */ }
}

/** `most` says how many bytes this address may take; null leaves it to the route itself. */
type Ctx = { req: { method: string; path: string; raw: Request; header: (name: string) => string | undefined }; json: (body: { error: string; code: string }, status: 413) => Response };
export function bodyLimit(most: (path: string) => number | null): (c: Ctx, next: () => Promise<void>) => Promise<Response | void> {
  const check = async (c: Ctx, next: () => Promise<void>): Promise<Response | void> => {
    const max = most(c.req.path);
    if (max == null) return await next();
    const tooBig = () => c.json({ error: "That's too much at once. Try again with less.", code: "too_big" }, 413);
    const said = c.req.header("content-length");
    if (said != null) { if (!(Number(said) <= max)) return tooBig(); return await next(); }
    // It didn't say how much is coming, so it's counted.
    const bytes = await readMost(c.req.raw.body!, max, true);
    if (!bytes) return tooBig();
    c.req.raw = new Request(c.req.raw.url, { method: c.req.raw.method, headers: c.req.raw.headers, body: bytes as BodyInit });
    await next();
  };
  return async (c, next) => {
    if (["GET", "HEAD", "OPTIONS"].includes(c.req.method) || !c.req.raw.body) return await next();
    const sent = c.req.raw;
    try { return await check(c, next); } finally { await drain(sent); }
  };
}
