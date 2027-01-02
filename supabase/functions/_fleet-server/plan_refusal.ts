type Json = Record<string, unknown>;
const STATUS: Record<string, number> = { gone: 404, changed: 409, used: 409, state: 409, has: 409, taken_away: 409, lines: 409, stuck: 409, waiting: 409, sum_changed: 409, not_allowed: 403, look_only: 403 };

export type DbError = { message?: string; details?: string | null; hint?: string | null };
/** "PLAN:<code>" is a refusal with words for the person. Anything else is a fault and is not shown as it is. */
export function planRefusal(e: DbError): { status: number; body: Json } | null {
  const code = /^PLAN:(\w+)/.exec(e.message ?? "")?.[1];
  if (!code) return null;
  let more: Json = {};
  try { if (e.hint) more = JSON.parse(e.hint) as Json; } catch { /* no extras */ }
  return { status: STATUS[code] ?? 422, body: { ...more, error: e.details || "That can't be done.", code } };
}
