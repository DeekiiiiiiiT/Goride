import { drawSeeThrough } from "./gemini_picture.ts";
import { buildPicturePrompt, PROMPT_VERSION } from "../_shared/vehiclePictures/prompt.ts";
import type { VehicleLook } from "../_shared/vehiclePictures/lookKey.ts";

export type ImagenResult = {
  pngBytes: Uint8Array;
  imageExt: "png";
  imageContentType: "image/png";
  costUsd: number;
  prompt: string;
  promptVersion: number;
};

export type ImagenCaller = (opts: {
  model: string;
  look: VehicleLook;
  timeoutMs: number;
}) => Promise<ImagenResult>;

const DEFAULT_TIMEOUT_MS = 50_000;

export function createProductionImagenCaller(getApiKey: () => string | undefined): ImagenCaller {
  return async ({ model, look, timeoutMs }) => {
    const prompt = buildPicturePrompt(look);
    const { bytes, costUsd } = await drawSeeThrough({ apiKey: getApiKey(), model, prompt, shape: "4:3", route: "/vehicle-pictures/imagen", timeoutMs });
    return { pngBytes: bytes, imageExt: "png", imageContentType: "image/png", costUsd, prompt, promptVersion: PROMPT_VERSION };
  };
}

export type ImagenStubFail =
  | { kind: "content" }
  | { kind: "key"; status?: 401 | 403 }
  | { kind: "outage"; status?: number }
  | { kind: "timeout" }
  | { kind: "message"; message: string };

export function stubImagenFail(fail: ImagenStubFail): ImagenCaller {
  return async () => {
    switch (fail.kind) {
      case "content":
        throw new Error("Imagen returned no image");
      case "key":
        throw new Error(`Imagen HTTP ${fail.status ?? 401}: invalid key`);
      case "outage":
        throw new Error(`Imagen HTTP ${fail.status ?? 500}: upstream error`);
      case "timeout": {
        const err = new Error("The operation was aborted");
        err.name = "AbortError";
        throw err;
      }
      case "message":
        throw new Error(fail.message);
    }
  };
}

export function stubImagenCaller(delayMs: number, png?: Uint8Array): ImagenCaller {
  const bytes = png ?? new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return async ({ look }) => {
    if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
    return {
      pngBytes: bytes,
      imageExt: "png",
      imageContentType: "image/png",
      costUsd: 0.04,
      prompt: buildPicturePrompt(look),
      promptVersion: PROMPT_VERSION,
    };
  };
}

export { DEFAULT_TIMEOUT_MS as IMAGEN_TIMEOUT_MS };