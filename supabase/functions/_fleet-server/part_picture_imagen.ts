/**
 * The one Gemini image call per part picture (§3.3). The same call as a car picture (gemini_picture.ts),
 * but the request carries the catalogue diagram as inline image data and asks for a square picture.
 */
import { drawSeeThrough } from "./gemini_picture.ts";

export type PartPictureImageInput = { contentType: string; bytes: Uint8Array };

export type PartPictureResult = {
  bytes: Uint8Array;
  imageExt: "png" | "jpg";
  imageContentType: "image/png" | "image/jpeg";
  costUsd: number;
  prompt: string;
};

export type PartPictureCaller = (opts: {
  model: string;
  prompt: string;
  images: PartPictureImageInput[];
  timeoutMs: number;
}) => Promise<PartPictureResult>;

/** One picture is allowed to take this long; the worker's row lease is longer than this. */
const DEFAULT_TIMEOUT_MS = 50_000;

const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function isPngSignature(bytes: Uint8Array): boolean {
  if (bytes.length < PNG_SIGNATURE.length) return false;
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return false;
  }
  return true;
}

/** The model returns PNG or JPEG; the stored extension always comes from the bytes (PP-21: no WebP encoder). */
export function imageFormat(bytes: Uint8Array): { ext: "png" | "jpg"; contentType: "image/png" | "image/jpeg" } | null {
  if (isPngSignature(bytes)) return { ext: "png", contentType: "image/png" };
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { ext: "jpg", contentType: "image/jpeg" };
  }
  return null;
}

export function createProductionPartPictureCaller(getApiKey: () => string | undefined): PartPictureCaller {
  return async ({ model, prompt, images, timeoutMs }) => {
    const { bytes, costUsd } = await drawSeeThrough({ apiKey: getApiKey(), model, prompt, images, shape: "1:1", route: "/part-pictures/imagen", timeoutMs });
    return { bytes, imageExt: "png", imageContentType: "image/png", costUsd, prompt };
  };
}

export type PartPictureStubFail =
  | { kind: "content" }
  | { kind: "key"; status?: 401 | 403 }
  | { kind: "outage"; status?: number }
  | { kind: "timeout" }
  | { kind: "message"; message: string };

/** Fake caller for tests: fails in one of the classes the worker must tell apart. */
export function stubPartPictureFail(fail: PartPictureStubFail): PartPictureCaller {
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

/** Fake caller for tests: returns the given bytes (a PNG signature by default) after an optional delay. */
export function stubPartPictureCaller(opts: {
  bytes?: Uint8Array;
  delayMs?: number;
  costUsd?: number;
} = {}): PartPictureCaller {
  const bytes = opts.bytes ?? new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  return async ({ prompt }) => {
    if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs));
    const fmt = imageFormat(bytes);
    if (!fmt) throw new Error("Imagen returned no image");
    return {
      bytes,
      imageExt: fmt.ext,
      imageContentType: fmt.contentType,
      costUsd: opts.costUsd ?? 0.04,
      prompt,
    };
  };
}

export { DEFAULT_TIMEOUT_MS as PART_PICTURE_TIMEOUT_MS };
