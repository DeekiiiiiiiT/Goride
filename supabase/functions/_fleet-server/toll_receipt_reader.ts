/**
 * Phone checklist (18 Dec): the driver never types a toll amount. A phone cash toll sent without
 * one is read off its receipt photo on arrival; a photo that can't be read goes to Fleet
 * ("Amount not read", Toll Reconciliation), where Fleet types the amount from the photo.
 */
import OpenAI from "npm:openai@7.5.0"; // pinned: see fuel_photo_reader_routes.ts
import { trackedProviderCall } from "./api_usage_logger.ts";
import { bytesToDataUrl } from "./fuel_photo_reader.ts";

const MAX_PHOTO_BYTES = 6 * 1024 * 1024;
/** Short: the phone is waiting on this reply while it sends. */
const READ_LIMIT_MS = 12_000;

export const TOLL_AMOUNT_PROMPT = `
You are reading a Jamaican highway toll receipt.
Return a valid JSON object: { "amount": number | null } — the total toll paid in Jamaican dollars
(number only, e.g. 370). If the photo is not a toll receipt or the amount is not clearly printed,
return { "amount": null }. Output only valid JSON.
`.trim();

/**
 * Only this company's own uploaded photo is read (the upload route stores it under
 * evidence/<org>/…); any other address — another company's file, a web address — is not fetched.
 */
export function receiptUrlBelongs(url: string, orgId: string | null | undefined): boolean {
  if (!orgId) return false;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return false;
    const key = u.searchParams.get("k") || "";
    const org = orgId.replace(/[^a-zA-Z0-9_-]/g, "_").replace(/^[_-]+/, "") || "no-org";
    return key.startsWith(`evidence/${org}/`) && !key.includes("..");
  } catch {
    return false;
  }
}

/** The model's JSON → J$ minor units, or null when there is no clear positive amount. */
export function parseTollAmount(text: string): number | null {
  try {
    const raw = (JSON.parse(text || "{}") as { amount?: unknown }).amount;
    const n = typeof raw === "string" ? Number(raw.replace(/[^0-9.]/g, "")) : Number(raw);
    if (!Number.isFinite(n) || n <= 0 || n > 100_000) return null;
    return Math.round(n * 100);
  } catch {
    return null;
  }
}

/** Reads the amount off the receipt at `url` (https only). Null when it can't be read in time. */
export async function readTollAmountFromReceipt(url: string, orgId: string | null | undefined, userId?: string): Promise<number | null> {
  const apiKey = Deno.env.get("OPENAI_API_KEY");
  if (!apiKey || !receiptUrlBelongs(url, orgId)) return null;
  const started = Date.now();
  const res = await fetch(url, { signal: AbortSignal.timeout(READ_LIMIT_MS), redirect: "follow" });
  if (!res.ok) return null;
  const type = (res.headers.get("content-type") || "image/jpeg").split(";")[0].trim();
  if (!type.startsWith("image/")) return null;
  if (Number(res.headers.get("content-length") || 0) > MAX_PHOTO_BYTES) return null;
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_PHOTO_BYTES) return null;
  const left = READ_LIMIT_MS - (Date.now() - started);
  if (left < 2_000) return null;
  const openai = new OpenAI({ apiKey });
  // deno-lint-ignore no-explicit-any
  const response: any = await trackedProviderCall({
    provider: "openai",
    service: "vision",
    route: "toll/driver-cash/amount",
    for: "fleet",
    userId,
    orgId,
    model: "gpt-4o",
    run: () =>
      openai.chat.completions.create(
        {
          model: "gpt-4o",
          messages: [{
            role: "user",
            content: [
              { type: "text", text: TOLL_AMOUNT_PROMPT },
              { type: "image_url", image_url: { url: bytesToDataUrl(bytes, type) } },
            ],
          }],
          response_format: { type: "json_object" },
        },
        { signal: AbortSignal.timeout(left) },
      ),
    // deno-lint-ignore no-explicit-any
    extractUsage: (r: any) => ({
      inputTokens: r?.usage?.prompt_tokens,
      outputTokens: r?.usage?.completion_tokens,
      requestId: r?.id,
    }),
  });
  return parseTollAmount(response?.choices?.[0]?.message?.content || "{}");
}
