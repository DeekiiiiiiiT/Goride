/**
 * The one dashboard-photo reader (Roam Fleet, Roam Driver and Roam Plug): photo in, odometer out.
 *
 * Gemini Flash-Lite since 28 Dec 2026: on 56 real dashboard photos it gave the saved reading every time, at about a
 * fifth of gpt-4o's price. Pump photos stay on the bigger model (gemini_service.ts): Flash-Lite loses decimal points.
 */
import { parseOdometerVision, ODOMETER_VISION_PROMPT } from "../_shared/odometerVision.ts";
import type { AiCaller } from "./ai_allowance.ts";
import { geminiBilledUsage } from "./api_pricing.ts";
import { trackedProviderCall } from "./api_usage_logger.ts";
import { GEMINI_LITE_MODEL } from "./gemini_models.ts";

/** For all tries together. */
const READ_LIMIT_MS = 40_000;
/** A busy service (429 or 5xx) gets two more tries: the fill would otherwise be saved with no odometer. */
const RETRY_WAITS_MS = [500, 1500];

type Answer = {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
};

/** False when the server has no key: say so before counting a scan. */
export const canReadOdometer = () => Boolean(Deno.env.get("GEMINI_API_KEY"));

/** Reads one dashboard photo (a data URL). Throws when the reader can't be reached or answers with nonsense. */
export async function readOdometerPhoto(
  dataUrl: string,
  about: AiCaller & { route: string },
  fetchImpl: typeof fetch = fetch,
  seams: { guards?: () => Promise<void>; log?: () => Promise<void>; wait?: (ms: number) => Promise<void> } = {},
) {
  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) throw new Error("Gemini API key not configured");
  const photo = dataUrl.match(/^data:([^;,]+);base64,(.+)$/s);
  if (!photo) throw new Error("Not a photo");
  const answer = await trackedProviderCall<Answer>({
    provider: "gemini",
    service: "vision",
    model: GEMINI_LITE_MODEL,
    ...about,
    guards: seams.guards,
    log: seams.log,
    run: async () => {
      const wait = seams.wait ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
      const signal = AbortSignal.timeout(READ_LIMIT_MS);
      const send = () => fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_LITE_MODEL}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        signal,
        body: JSON.stringify({
          contents: [{ parts: [{ text: ODOMETER_VISION_PROMPT }, { inlineData: { mimeType: photo[1], data: photo[2] } }] }],
          generationConfig: { responseMimeType: "application/json" },
        }),
      });
      let res = await send();
      for (const ms of RETRY_WAITS_MS) {
        if (res.status !== 429 && res.status < 500) break;
        await res.body?.cancel();
        await wait(ms);
        res = await send();
      }
      if (!res.ok) {
        // The service's own words go to the log only: the scan routes send this message to the phone.
        console.error("[odometer-read] Gemini HTTP", res.status, (await res.text()).slice(0, 300));
        throw new Error("Couldn't read the odometer photo");
      }
      return await res.json() as Answer;
    },
    extractUsage: geminiBilledUsage,
  });
  return parseOdometerVision((answer.candidates?.[0]?.content?.parts ?? []).map((part) => part.text ?? "").join(""));
}
