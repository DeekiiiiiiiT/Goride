/** Shared map write checks. Used by the catalog routes and the Deno tests. */

export function draftDiscardStatus(message: string): number {
  return /not_a_draft|not_found/i.test(message) ? 400 : 500;
}

/** Plain words for what the small border functions refuse. Anything else is our fault, not the person's. */
export function smallBorderError(message: string): [{ error: string; message: string }, 400 | 404 | 409 | 500] {
  const known: Record<string, [400 | 404 | 409, string]> = {
    invalid_shape: [400, "That shape doesn't work. Check that its lines don't cross."],
    too_many_points: [400, "That shape has too many points. Use a simpler one."],
    outside_country: [400, "That shape isn't in Jamaica."],
    warnings_not_accepted: [400, "Tick every warning first."],
    place_not_found: [404, "That community isn't on the map any more."],
    version_not_found: [404, "That border isn't there any more. Refresh and try again."],
    not_live: [409, "That border isn't live any more. Refresh to see the latest."],
    not_a_draft: [409, "Only a draft can be discarded."],
  };
  const key = Object.keys(known).find((word) => message.includes(word));
  return key ? [{ error: key, message: known[key][1] }, known[key][0]] : [{ error: "failed", message: "That didn't work. Try again." }, 500];
}

/** A map file can't change a small community: its row is marked, and the other areas go on as normal. */
export function leaveOutSmall<T extends { level?: number | null; matched?: boolean }>(rows: T[]): (T & { small?: boolean })[] {
  return rows.map((row) => (row.level === 4 ? { ...row, matched: false, small: true } : row));
}
