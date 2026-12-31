/** One drawn picture with nothing behind it, for cars and for parts: a PNG that sits on any colour in any app. */
import { estimateCostUSD } from "./api_pricing.ts";
import { trackedProviderCall } from "./api_usage_logger.ts";
import { NotSeeThroughError } from "./vehicle_picture_errors.ts";

export const PICTURE_MODEL = "gemini-nano-banana-3";
/** The one before it, still named in the live settings. It can't leave the background out, and costs twice as much. */
const OLD_PICTURE_MODEL = "gemini-3.1-flash-image";
/** The model a setting means: the old name, or none, is today's. */
export function pictureModel(set: unknown): string {
  const name = typeof set === "string" ? set.trim() : "";
  return name && name !== OLD_PICTURE_MODEL ? name : PICTURE_MODEL;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** A PNG with see-through parts: colour type 4 or 6 in its header. */
const isSeeThroughPng = (b: Uint8Array) => b.length > 25 && PNG_SIGNATURE.every((v, i) => b[i] === v) && (b[25] === 4 || b[25] === 6);

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x4000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x4000));
  return btoa(binary);
}

type Answer = { steps?: Array<{ type?: string; content?: Array<{ type?: string; data?: string }> }> };

export async function drawSeeThrough(o: {
  apiKey: string | undefined;
  model: string;
  prompt: string;
  /** What it should look at first, such as the maker's diagram. */
  images?: { contentType: string; bytes: Uint8Array }[];
  shape: "4:3" | "1:1";
  route: string;
  timeoutMs: number;
}): Promise<{ bytes: Uint8Array; costUsd: number }> {
  const { apiKey } = o;
  if (!apiKey) throw new Error("GEMINI_API_KEY not configured");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), o.timeoutMs);
  try {
    const answer = await trackedProviderCall({
      for: "roam",
      provider: "gemini",
      service: "image",
      route: o.route,
      model: o.model,
      images: 1,
      run: async () => {
        // Only this address can be asked for a see-through PNG; generateContent can't.
        const res = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          signal: controller.signal,
          body: JSON.stringify({
            model: o.model,
            input: o.images?.length
              ? [{ type: "text", text: o.prompt }, ...o.images.map((i) => ({ type: "image", mime_type: i.contentType, data: toBase64(i.bytes) }))]
              : o.prompt,
            store: false,
            response_format: { type: "image", mime_type: "image/png", aspect_ratio: o.shape, background: "transparent" },
          }),
        });
        if (!res.ok) throw new Error(`Imagen HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
        return await res.json() as Answer;
      },
      extractUsage: () => ({ images: 1 }),
    });
    const drawn = (answer.steps ?? []).filter((s) => s.type === "model_output").flatMap((s) => s.content ?? []).find((p) => p.type === "image" && p.data);
    if (!drawn?.data) throw new Error("Imagen returned no image");
    const bytes = Uint8Array.from(atob(drawn.data), (c) => c.charCodeAt(0));
    // Anything else would show as a box in the apps, so it's made again.
    if (!isSeeThroughPng(bytes)) throw new NotSeeThroughError();
    return { bytes, costUsd: estimateCostUSD("gemini", o.model, "image", { images: 1 }) };
  } finally {
    clearTimeout(timer);
  }
}
