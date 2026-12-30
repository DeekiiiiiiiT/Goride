/** No call may send more than it needs to: one limit before anything is read into memory. */
export const JSON_MOST = 256 * 1024;

/** Reads at most `most` bytes. Null when there is more. */
export async function readMost(stream: ReadableStream<Uint8Array>, most: number): Promise<Uint8Array | null> {
  const parts: Uint8Array[] = [], reader = stream.getReader(); let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > most) { await reader.cancel().catch(() => undefined /* the sender hung up first */); return null; }
    parts.push(value);
  }
  const all = new Uint8Array(size); let at = 0;
  for (const p of parts) { all.set(p, at); at += p.byteLength; }
  return all;
}

/** `most` says how many bytes this address may take; null leaves it to the route itself. */
type Ctx = { req: { method: string; path: string; raw: Request; header: (name: string) => string | undefined }; json: (body: { error: string; code: string }, status: 413) => Response };
export function bodyLimit(most: (path: string) => number | null): (c: Ctx, next: () => Promise<void>) => Promise<Response | void> {
  return async (c, next) => {
    const max = ["GET", "HEAD", "OPTIONS"].includes(c.req.method) ? null : most(c.req.path);
    if (max == null || !c.req.raw.body) return await next();
    const tooBig = () => c.json({ error: "That's too much at once. Try again with less.", code: "too_big" }, 413);
    const said = c.req.header("content-length");
    if (said != null) { if (!(Number(said) <= max)) return tooBig(); return await next(); }
    // It didn't say how much is coming, so it's counted.
    const bytes = await readMost(c.req.raw.body, max);
    if (!bytes) return tooBig();
    c.req.raw = new Request(c.req.raw.url, { method: c.req.raw.method, headers: c.req.raw.headers, body: bytes as BodyInit });
    await next();
  };
}
