/**
 * Keeps the database's own words out of what a caller reads. Hundreds of older handlers answer a
 * failure with the raw message, which names tables, columns and rules. The kernel passes every
 * failed JSON answer through here; our own sentences go through untouched.
 */
const DATABASE_WORDS = [
  /\b(relation|column|function|schema|constraint|type|operator|trigger|policy) "?[\w.]+"?.{0,40}\b(does not exist|already exists)/i,
  /\bviolates? (unique|foreign key|check|not-null|exclusion|row-level security)/i,
  /\bduplicate key value\b/i,
  /\bpermission denied for (table|schema|function|relation|sequence|view)/i,
  /\binvalid input (syntax|value) for\b/i,
  /\bnull value in column\b/i,
  /\bsyntax error at or near\b/i,
  /\bCould not find the .{1,80}\bschema cache\b/i,
  /\bPGRST\d+\b/,
  /\bcanceling statement due to\b/i,
  /\bdeadlock detected\b/i,
  /\berror sending request for url\b/i,
  /\bcould not (connect to|serialize access)\b/i,
];

export const PLAIN_SERVER_ERROR = "Something went wrong. Try again.";

const isDatabaseTalk = (v: unknown): boolean => typeof v === "string" && DATABASE_WORDS.some((r) => r.test(v));

/** The body to send instead, or null when nothing in it needs hiding. */
export function plainErrorBody(body: unknown): Record<string, unknown> | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const rec = body as Record<string, unknown>;
  const out: Record<string, unknown> = { ...rec };
  let changed = false;
  for (const field of ["error", "message"]) {
    if (isDatabaseTalk(rec[field])) {
      out[field] = PLAIN_SERVER_ERROR;
      changed = true;
    }
  }
  for (const field of ["details", "hint", "detail"]) {
    if (changed && field in out || isDatabaseTalk(rec[field])) {
      delete out[field];
      changed = true;
    }
  }
  return changed ? out : null;
}

/** The same answer without database talk, and what it said for our own log. null = leave the answer alone. */
export async function plainServerError(res: Response): Promise<{ res: Response; said: string } | null> {
  if (res.status < 400 || !(res.headers.get("content-type") || "").includes("application/json")) return null;
  let body: unknown;
  try {
    body = await res.clone().json();
  } catch {
    return null; // Not JSON after all: nothing of ours to tidy.
  }
  const plain = plainErrorBody(body);
  if (!plain) return null;
  const headers = new Headers(res.headers);
  headers.delete("content-length");
  const rec = body as Record<string, unknown>;
  const said = [rec.error, rec.message, rec.details, rec.hint].filter((v) => typeof v === "string").join(" | ");
  return { res: new Response(JSON.stringify(plain), { status: res.status, headers }), said };
}
