/**
 * Why a paid AI call wasn't made, and what the person is told. No imports that do anything: the photo
 * readers use this without a network or a database.
 */
import type { Provider } from "./api_pricing.ts";

export type BlockReason = "killswitch" | "budget_monthly" | "budget_daily" | "allowance_day" | "allowance_month";

/** Midnight UTC: when the shared daily limits start again. */
const nextUtcDay = (now = new Date()) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString();

/** `message` is for the log. People see `blockedAnswer`. */
export class ProviderBlockedError extends Error {
  public code: string;
  public httpStatus = 503;
  /** When a waiting photo can be read. Null when only a person can end the wait. */
  public retryAt: string | null;
  constructor(public provider: Provider, public reason: BlockReason, message: string, retryAt?: string | null) {
    super(message);
    this.code = `PROVIDER_BLOCKED_${reason.toUpperCase()}`;
    this.retryAt = retryAt ?? (reason === "budget_daily" ? nextUtcDay() : null);
  }
  /** The month is used up: a waiting fill goes to a person instead of waiting for weeks. */
  get monthUsed(): boolean {
    return this.reason === "budget_monthly" || this.reason === "allowance_month";
  }
}

/** This person or company has used its share (docs/plans/ai-allowance.md). */
export class AiAllowanceError extends ProviderBlockedError {
  constructor(provider: Provider, reason: "allowance_day" | "allowance_month", retryAt: string | null) {
    super(provider, reason, `AI ${reason} used up`, retryAt);
    this.code = `AI_${reason.toUpperCase()}`;
    this.httpStatus = 429;
  }
}

export const MONTH_USED_REASON = "This month's photo reading is used up. Type the numbers from the photo.";

/** The plain answer for the person who pressed the button. */
export function blockedAnswer(e: ProviderBlockedError, app: "fleet" | "plug" = "fleet") {
  const typeIt = app === "plug" ? "Type the reading." : "Type it in.";
  const error = e.reason === "allowance_day"
    ? app === "plug" ? `That's today's photo limit. ${typeIt}` : "Today's reading is used up. Type it in, or try again tomorrow."
    : e.reason === "allowance_month"
    ? app === "plug" ? `That's this month's photo limit. ${typeIt}` : `This month's photo reading is used up. ${typeIt}`
    : `Photo reading isn't available right now. ${typeIt}`;
  return { body: { error, code: e.code, retryAt: e.retryAt }, status: e.httpStatus };
}
