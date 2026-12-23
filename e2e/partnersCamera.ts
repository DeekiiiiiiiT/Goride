import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "@playwright/test";

/**
 * A made-up camera for the scanner checks. The page asks for a camera as always and gets a drawn picture
 * that a test can change while it runs; the app's own reader reads it. One check in partners-scan.spec.ts
 * uses Chrome's fake camera and a video file instead, so the real camera call is covered too.
 */
const need = createRequire(join(__dirname, "../apps/partners/package.json"));
const zx = need("zxing-wasm/writer");
let ready: Promise<unknown> | null = null;
export type Format = "EAN13" | "EAN8" | "UPCA" | "UPCE" | "Code128" | "Code39" | "QRCode" | "DataMatrix";
async function draw(text: string, format: Format, gs1 = false) {
  ready ??= zx.prepareZXingModule({ overrides: { wasmBinary: readFileSync(need.resolve("zxing-wasm/writer/zxing_writer.wasm")).buffer }, fireImmediately: true });
  await ready;
  const r = await zx.writeBarcode(text, { format, scale: 1, addQuietZones: false, ...(gs1 ? { options: "gs1" } : {}) }); if (r.error) throw new Error(`${text}: ${r.error}`);
  return { w: r.symbol.width as number, h: r.symbol.height as number, dots: [...(r.symbol.data as Uint8Array)] };
}
/** 12 digits → a whole EAN-13. */
export const ean = (d: string) => d + ((10 - ([...d].reduce((s, c, i) => s + Number(c) * (i % 2 ? 3 : 1), 0) % 10)) % 10);

export async function fakeCamera(page: Page, o: { fail?: string; torch?: boolean } = {}) {
  await page.addInitScript(({ fail, torch }) => {
    const w = window as any; w.__tracks = []; w.__camera = { fail, asked: 0, buzz: 0, shown: [] };
    navigator.vibrate = () => { w.__camera.buzz++; return true; };
    const c = document.createElement("canvas"); c.width = 720; c.height = 1280; const p = c.getContext("2d")!;
    setInterval(() => {
      p.fillStyle = "#e8e8e8"; p.fillRect(0, 0, 720, 1280); p.fillStyle = "#000";
      for (const s of w.__camera.shown) {
        const tall = s.h < 5; const k = Math.max(1, Math.floor(s.wide / s.w)); const hh = tall ? 130 : s.h * k; const x0 = 360 - Math.round((s.w * k) / 2); const y0 = 640 + s.y - hh / 2;
        for (let y = 0; y < (tall ? 1 : s.h); y++) for (let x = 0; x < s.w; x++) if (!s.dots[y * s.w + x]) p.fillRect(x0 + x * k, y0 + y * k, k, tall ? hh : k);
      }
    }, 50);
    navigator.mediaDevices.getUserMedia = async () => {
      w.__camera.asked++; if (w.__camera.fail) throw new DOMException("no", w.__camera.fail);
      const s = c.captureStream(20); const t = s.getVideoTracks()[0] as any; w.__tracks.push(t);
      if (torch) { t.getCapabilities = () => ({ torch: true }); t.applyConstraints = async (x: any) => { w.__camera.light = x.advanced[0].torch; }; }
      return s;
    };
  }, o);
}
type Shown = { text: string; format?: Format; /** A label whose text is given with (01) brackets. */ gs1?: boolean; /** Up or down from the middle. */ y?: number; wide?: number };
/** Holds these in front of the camera. Nothing = looks away. */
export async function hold(page: Page, ...codes: (string | Shown)[]) {
  const shown = []; for (const c of codes) { const s = typeof c === "string" ? { text: c } : c; shown.push({ ...(await draw(s.text, s.format ?? (/^\d{13}$/.test(s.text) ? "EAN13" : "Code128"), s.gs1)), y: s.y ?? 0, wide: s.wide ?? 420 }); }
  await page.evaluate((x) => { (window as any).__camera.shown = x; }, shown);
}
export const cam = <T = any>(page: Page, key: string) => page.evaluate((k) => (window as any).__camera[k], key) as Promise<T>;
export const setCam = (page: Page, key: string, v: unknown) => page.evaluate(([k, x]) => { (window as any).__camera[k as string] = x; }, [key, v]);
/** How many cameras are on now. */
export const camerasOn = (page: Page) => page.evaluate(() => (window as any).__tracks.filter((t: MediaStreamTrack) => t.readyState === "live").length) as Promise<number>;

/** A short film of one barcode, for Chrome's own fake camera (raw y4m; it loops). */
export async function film(text: string): Promise<Buffer> {
  const { w, dots } = await draw(text, "EAN13"); const W = 640, H = 480, k = 2; // a phone shows only the middle third of this picture
  const y = Buffer.alloc(W * H, 230); const x0 = (W - w * k) >> 1;
  for (let r = 170; r < 310; r++) for (let x = 0; x < w * k; x++) if (!dots[Math.floor(x / k)]) y[r * W + x0 + x] = 20;
  const frame = Buffer.concat([Buffer.from("FRAME\n"), y, Buffer.alloc((W * H) / 2, 128)]);
  return Buffer.concat([Buffer.from(`YUV4MPEG2 W${W} H${H} F10:1 Ip A1:1 C420jpeg\n`), ...Array.from({ length: 10 }, () => frame)]);
}
