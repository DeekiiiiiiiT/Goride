/**
 * Each person's and company's share of AI (docs/plans/ai-allowance.md). The database checks the limits and counts the
 * read in one step (take_ai_read), so many taps at once can't slip past.
 */
import type { Context } from "npm:hono@4.3.11";
import type { Provider } from "./api_pricing.ts";
import { AiAllowanceError, blockedAnswer, type ProviderBlockedError } from "./ai_blocked.ts";
import type { RbacUser } from "./rbac_middleware.ts";
import { getServiceClient } from "./service_client.ts";

/** Whose AI use this is. fleet: a driver or fleet user and their company. plug: a Roam Plug user. roam: our own work. */
export type AiFor = "fleet" | "plug" | "roam";
/** Every call says who it is for. "roam" work is never counted against a person or company. */
export type AiCaller = { for: AiFor; userId?: string; orgId?: string | null };

type Rpc = (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
const serviceRpc: Rpc = (fn, args) => getServiceClient().rpc(fn, args);

/**
 * Counts one read, or throws AiAllowanceError. Answers a function that gives the read back when the AI service fails.
 * If the counter can't be reached the read goes ahead: the shared limits still protect the bill.
 */
export async function takeAiRead(provider: Provider, who: AiCaller, rpc: Rpc = serviceRpc): Promise<() => Promise<void>> {
  const nothing = () => Promise.resolve();
  if (who.for === "roam") return nothing;
  if (!who.userId && !who.orgId) {
    console.warn("[ai-allowance] a customer's read with no person and no company");
    return nothing;
  }
  const args = { p_for: who.for, p_user: who.userId ?? null, p_org: who.orgId ?? null };
  let row: { allowed?: boolean; reason?: string; retry_at?: string; day?: string; month?: string } | undefined;
  try {
    const { data, error } = await rpc("take_ai_read", args);
    if (error) throw new Error(error.message);
    row = (Array.isArray(data) ? data[0] : data) as typeof row;
  } catch (e) {
    console.warn("[ai-allowance] counter not reached, reading anyway:", e instanceof Error ? e.message : e);
    return nothing;
  }
  if (!row) return nothing;
  if (row.allowed === false) {
    throw new AiAllowanceError(provider, row.reason === "person_day" ? "allowance_day" : "allowance_month", row.retry_at ?? null);
  }
  const { day, month } = row;
  return async () => {
    try {
      const { error } = await rpc("give_back_ai_read", { ...args, p_day: day, p_month: month });
      if (error) throw new Error(error.message);
    } catch (e) {
      console.warn("[ai-allowance] read not given back:", e instanceof Error ? e.message : e);
    }
  };
}

/** The route's answer when a paid call was refused: plain words, and when to try again. */
export function blockedReply(c: Context, e: ProviderBlockedError, app: "fleet" | "plug" = "fleet") {
  const { body, status } = blockedAnswer(e, app);
  return c.json(body, status as 429);
}

/** The signed-in person and their company. */
export function aiCallerOf(c: Context): AiCaller {
  const user = c.get("rbacUser") as RbacUser | undefined;
  return { for: "fleet", userId: user?.userId, orgId: user?.organizationId ?? null };
}
