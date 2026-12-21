/**
 * Shared CORS method/header defaults — Hono-free so npm and deno.land helpers stay in sync.
 * Union of monolith (make-server) + historical shared defaults — do not swap one for the other.
 */
export const CORS_DEFAULT_METHODS = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "OPTIONS",
] as const;

export const CORS_DEFAULT_HEADERS = [
  "Content-Type",
  "Authorization",
  "apikey",
  "x-client-info",
  "x-request-id",
  "X-Roam-Product-Line",
  "X-Roam-Settings-Segment",
  // Fuel finalize (and reopen) send these. Without them the browser
  // completes the preflight and then drops the POST as "Failed to fetch".
  "Idempotency-Key",
  "If-Match",
  "X-Fuel-Force-Client-Money",
  // T-Tag extension ticket-only save/state routes (no user session in the extension).
  "X-TTag-Pull-Ticket",
  "X-JAA-Pull-Ticket",
  // WRA-27: Week Reconciliation sends the open week's version on toll / fuel / settlement changes.
  "x-recon-week",
] as const;

export const CORS_EXPOSE_HEADERS = [
  "Content-Length",
  "X-Cache",
  "X-Total-Count",
  "X-Request-Id",
  // Week Reconciliation: the week's version after a saved change (recon_week_version_guard.ts).
  "X-Recon-Week-Version",
] as const;

export const CORS_MAX_AGE = 600;
