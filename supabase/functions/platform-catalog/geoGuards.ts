/** Shared map write checks. Used by the catalog routes and the Deno tests. */

export function draftDiscardStatus(message: string): number {
  return /not_a_draft|not_found/i.test(message) ? 400 : 500;
}
