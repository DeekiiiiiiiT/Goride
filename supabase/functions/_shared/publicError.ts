/** What a caller may read when something goes wrong. Our own words go out; anything else is written to the log only. */
type Status = 400 | 401 | 403 | 404 | 409 | 413 | 422 | 429 | 500 | 503;

/** A refusal in words meant for the person. */
export class Refusal extends Error {
  constructor(message: string, readonly status: Status = 400, readonly code?: string) { super(message); }
}

/** `fallback` is what they read when it isn't one of ours. */
export function publicError(where: string, err: unknown, fallback: string): { status: Status; body: { error: string; code?: string } } {
  if (err instanceof Refusal) return { status: err.status, body: { error: err.message, ...(err.code ? { code: err.code } : {}) } };
  const { code = "", message = "" } = (err && typeof err === "object" ? err : {}) as { code?: string; message?: string };
  // Database functions that answer a person say it with PT and the number.
  const said = /^PT(404|409)$/.exec(String(code));
  if (said && message) return { status: Number(said[1]) as Status, body: { error: message } };
  console.error(`[${where}]`, message || "failed", code || "");
  // Something they sent can't be right, however often it's sent again. Anything else may work next time.
  const theirs = err instanceof SyntaxError || /^(22|23|P0)/.test(String(code));
  return theirs ? { status: 400, body: { error: fallback, code: "not_saved" } } : { status: 500, body: { error: fallback, code: "try_again" } };
}

/** The JSON someone sent, or a refusal. */
export async function readJson(c: { req: { json: () => Promise<unknown> } }): Promise<Record<string, unknown>> {
  const v = await c.req.json().catch(() => null /* not JSON: refused below */);
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Refusal("Try again", 400, "bad_json");
  return v as Record<string, unknown>;
}
