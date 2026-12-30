import { Buffer } from "node:buffer";
import OpenAI from "npm:openai@7.5.0"; // pinned: deno.lock version (unpinned deploys broke when npm served 7.73.0 without a tarball, 11 Dec)
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { geminiBilledUsage } from "./api_pricing.ts";
import { trackedProviderCall, ProviderBlockedError } from "./api_usage_logger.ts";
import {
  type DocumentReadDeps,
  type DocumentReadError,
  type ReaderCallInput,
  DEFAULT_READER_MODEL,
  DEFAULT_READER_PROVIDER,
  jamaicaCalendarDay,
} from "./vehicle_document_read.ts";
import { loadVehiclePicturesSettings } from "./vehicle_pictures_settings.ts";

const USER_HOUR_MAX = 20;
const ORG_DAY_MAX = 200;
const READ_MS = 45_000;
/** A quick read takes about 3 seconds, so one still going after the first of these has stalled. Together under READ_MS. */
const QUICK_MS = [15_000, 25_000] as const;

export function buildProductionDocumentReadDeps(
  supabase: SupabaseClient,
  getOpenAiKey: () => string | undefined,
  getGeminiKey: () => string | undefined,
  app: "fleet" | "plug" = "fleet",
  quickMs: readonly [number, number] = QUICK_MS,
): DocumentReadDeps {
  const readOnce = async (input: ReaderCallInput, most: number): Promise<Record<string, unknown>> => {
    const provider = input.provider?.trim().toLowerCase() || DEFAULT_READER_PROVIDER;
    const base64 = Buffer.from(input.imageBytes).toString("base64");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), most);
    try {
      if (provider === "gemini") {
        const apiKey = getGeminiKey();
        if (!apiKey) throw new Error("GEMINI_API_KEY not configured");
        const url =
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(input.model)}:generateContent`;
        const response = await trackedProviderCall({
          provider: "gemini",
          service: "vision",
          route: "/make-server-37f42386/parse-document",
          model: input.model,
          for: app,
          userId: input.userId,
          orgId: input.orgId,
          run: async () => {
            const res = await fetch(url, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "x-goog-api-key": apiKey,
              },
              signal: controller.signal,
              body: JSON.stringify({
                contents: [{
                  parts: [
                    { text: input.prompt },
                    { inlineData: { mimeType: input.mime, data: base64 } },
                  ],
                }],
                generationConfig: {
                  responseMimeType: "application/json",
                  // 30 Dec: the first real label was cut off at 45 s. The worse the photo, the longer default thinking took
                  // (18 s, against 3 s on "low"). Every photo a person could read came back the same on both.
                  ...(input.quick ? { thinkingConfig: { thinkingLevel: "low" } } : {}),
                },
              }),
            });
            if (!res.ok) {
              const text = await res.text();
              throw new Error(`Gemini HTTP ${res.status}: ${text.slice(0, 300)}`);
            }
            return await res.json() as {
              usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
              candidates?: Array<{
                content?: { parts?: Array<{ text?: string }> };
              }>;
            };
          },
          extractUsage: geminiBilledUsage,
        });
        const text = response.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}";
        return JSON.parse(text) as Record<string, unknown>;
      }

      const apiKey = getOpenAiKey();
      if (!apiKey) throw new Error("OPENAI_API_KEY not configured");
      const openai = new OpenAI({ apiKey });
      const dataUrl = `data:${input.mime};base64,${base64}`;
      const response = await trackedProviderCall({
        provider: "openai",
        service: "vision",
        route: "/make-server-37f42386/parse-document",
        model: input.model,
        for: app,
        userId: input.userId,
        orgId: input.orgId,
        run: () =>
          openai.chat.completions.create(
            {
              model: input.model,
              messages: [
                {
                  role: "user",
                  content: [
                    { type: "text", text: input.prompt },
                    { type: "image_url", image_url: { url: dataUrl } },
                  ],
                },
              ],
              response_format: { type: "json_object" },
            },
            { signal: controller.signal },
          ),
        extractUsage: (r) => ({
          inputTokens: r?.usage?.prompt_tokens,
          outputTokens: r?.usage?.completion_tokens,
          requestId: r?.id,
        }),
      });
      const text = response.choices[0]?.message?.content ?? "{}";
      return JSON.parse(text) as Record<string, unknown>;
    } catch (e) {
      if (e instanceof ProviderBlockedError) throw e;
      throw e;
    } finally {
      clearTimeout(timer);
    }
  };
  return {
    now: () => new Date(),
    loadSettings: async () => {
      const s = await loadVehiclePicturesSettings();
      return {
        reader_provider: typeof s.reader_provider === "string" ? s.reader_provider : DEFAULT_READER_PROVIDER,
        reader_model: typeof s.reader_model === "string" ? s.reader_model : DEFAULT_READER_MODEL,
      };
    },
    assertUserRateLimit: async (userId) => {
      const { data, error } = await supabase
        .rpc("vehicle_document_read_counts", {
          p_user: userId,
          p_org: "",
        });
      if (error) {
        console.error("[vehicle_document_read] read_counts failed:", error.message);
        return null;
      }
      const row = Array.isArray(data) ? data[0] : data;
      const count = Number((row as { user_hour_count?: number })?.user_hour_count ?? 0);
      if (count < USER_HOUR_MAX) return null;
      return {
        ok: false,
        httpStatus: 429,
        code: "READ_LIMIT_USER",
        error: "You've scanned a lot of documents — try again in an hour, or type the details.",
      } satisfies DocumentReadError;
    },
    assertOrgRateLimit: async (orgId, _now) => {
      const { data, error } = await supabase
        .rpc("vehicle_document_read_counts", {
          p_user: "00000000-0000-0000-0000-000000000000",
          p_org: orgId,
        });
      if (error) {
        console.error("[vehicle_document_read] read_counts failed:", error.message);
        return null;
      }
      const row = Array.isArray(data) ? data[0] : data;
      const count = Number((row as { org_day_count?: number })?.org_day_count ?? 0);
      if (count < ORG_DAY_MAX) return null;
      return {
        ok: false,
        httpStatus: 429,
        code: "READ_LIMIT_ORG",
        error: "Your fleet has scanned a lot of documents today — try again tomorrow, or type the details.",
      } satisfies DocumentReadError;
    },
    recordRead: async (userId, orgId, now) => {
      const { error } = await supabase.from("fleet_vehicle_document_read_log").insert({
        user_id: userId,
        organization_id: orgId,
        read_at: now.toISOString(),
      });
      if (error) console.error("[vehicle_document_read] recordRead failed:", error.message);
    },
    callReader: async (input) => {
      if (!input.quick) return await readOnce(input, READ_MS);
      try {
        return await readOnce(input, quickMs[0]);
      } catch (e) {
        if (!(e instanceof Error && e.name === "AbortError")) throw e;
        console.warn("[vehicle_document_read] stalled, trying once more");
        return await readOnce(input, quickMs[1]);
      }
    },
  };
}