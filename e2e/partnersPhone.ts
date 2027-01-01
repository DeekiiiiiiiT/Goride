import { existsSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { expect, type Page } from "@playwright/test";

/**
 * The Android app's own files (apps/partners/dist-phone) in a page, with a stand-in for the phone: the app calls its add-ons
 * exactly as on Android, and the answers come from here. Nothing in the app knows. Build the files first:
 *   node apps/partners/scripts/build-phone-web.mjs --testcopy=b --with-alerts
 */
const PARTNERS = { files: join(__dirname, "../apps/partners/dist-phone"), id: "co.roam.plug.partners.testcopy", name: "Plug Partners TEST", build: "node apps/partners/scripts/build-phone-web.mjs --testcopy=<slot> --with-alerts" };
/** Roam Plug in the same stand-in. */
export const PLUG_APP: typeof PARTNERS = { files: join(__dirname, "../apps/plug/dist-phone"), id: "co.roam.plug.testcopy", name: "Roam Plug TEST", build: "node scripts/plug-app-check-files.mjs --slot=<slot>" };
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".png": "image/png", ".wasm": "application/wasm", ".webmanifest": "application/json", ".json": "application/json" };
export const HOME = "http://localhost";
export const RETURN = "co.roam.plug.partners.testcopy://login";
const PARTS: Record<string, string[]> = {
  App: ["getInfo", "getLaunchUrl", "minimizeApp"], Browser: ["open", "close"], Filesystem: ["writeFile", "rmdir"], Share: ["share"], SplashScreen: ["hide"], StatusBar: ["setStyle", "setBackgroundColor"],
  PushNotifications: ["checkPermissions", "requestPermissions", "register", "createChannel", "removeAllDeliveredNotifications"], PhoneBars: ["setButtons", "alertsOn", "openAlertSettings", "setLook", "locationAllowed"], PrintPage: ["print"], NativeSettings: ["openAndroid"],
};
type Call = { part: string; method: string; o: any };
export type Phone = {
  calls: Call[]; of: (part: string, method: string) => any[];
  /** Android's answer now, and what the person will say when asked. */
  allowed: "prompt" | "granted" | "denied" | "prompt-with-rationale"; says: "granted" | "denied" | "prompt-with-rationale"; /** The switch for "Reorder alerts" in the phone's settings. */ on: boolean; /** The one for "New orders". */ jobsOn: boolean;
  /** Null: Google gives this phone nothing. */ token: string | null; launch: string | null; build: string; share: "ok" | "cancel"; full: boolean;
  tell: (event: string, data?: unknown, part?: string) => Promise<void>;
  /** Away to another app (Android's settings) and back. */ away: () => Promise<void>;
};
export async function phoneApp(page: Page, o: Partial<Phone> = {}, app = PARTNERS): Promise<Phone> {
  const FILES = app.files;
  if (!existsSync(join(FILES, "roam-testcopy-build.txt"))) throw new Error(`Build the phone app's files first: ${app.build}`);
  const phone: Phone = {
    calls: [], of: (p, m) => phone.calls.filter((c) => c.part === p && c.method === m).map((c) => c.o), allowed: "prompt", says: "granted", on: true, jobsOn: true, token: `phone-${Math.random().toString(36).slice(2)}-${"t".repeat(30)}`, launch: null, build: "5", share: "ok", full: false,
    // Android keeps an event until the app listens.
    tell: async (event, data = {}, part = "App") => { await page.waitForFunction((k) => !!(window as any).__heard?.[k]?.length, `${part}:${event}`); await page.evaluate(([k, d]) => { for (const f of (window as any).__heard[k as string] ?? []) f(d); }, [`${part}:${event}`, data] as const); },
    away: () => phone.tell("appStateChange", { isActive: true }), ...o,
  };
  await page.route(`${HOME}/**`, (r) => {
    const at = decodeURIComponent(new URL(r.request().url()).pathname); const file = join(FILES, at); const real = extname(at) && existsSync(file) ? file : join(FILES, "index.html");
    return r.fulfill({ status: extname(at) && real !== file ? 404 : 200, contentType: TYPES[extname(real)] ?? "application/octet-stream", body: readFileSync(real) });
  });
  await page.exposeFunction("__phone", async (part: string, method: string, opts: any) => {
    phone.calls.push({ part, method, o: opts }); const asked = () => ({ receive: phone.allowed });
    switch (`${part}.${method}`) {
      case "App.getInfo": return { name: app.name, id: app.id, build: phone.build, version: `1.0.${phone.build}` };
      case "App.getLaunchUrl": return phone.launch ? { url: phone.launch } : null;
      case "PushNotifications.checkPermissions": return asked();
      case "PushNotifications.requestPermissions": if (phone.allowed === "prompt") phone.allowed = phone.says; return asked();
      case "PushNotifications.register": setTimeout(() => void (phone.token ? phone.tell("registration", { value: phone.token }, part) : phone.tell("registrationError", { error: "x" }, part)).catch(() => undefined), 20); return {};
      case "PhoneBars.locationAllowed": return { on: false };
      case "PhoneBars.alertsOn": return { on: (opts as { channel?: string })?.channel === "jobs" ? phone.jobsOn : (opts as { channel?: string })?.channel === "reorder" ? phone.on : true };
      case "Filesystem.writeFile": if (phone.full) throw new Error("ENOSPC"); return { uri: `file:///cache/${opts.path}` };
      case "Share.share": if (phone.share === "cancel") throw new Error("Share canceled"); return { activityType: "x" };
      default: return {};
    }
  });
  await page.addInitScript((parts) => {
    const w = window as any; w.__heard = {}; w.androidBridge = { postMessage() { /* the stand-in answers below */ } }; let n = 0;
    w.Capacitor = {
      PluginHeaders: Object.entries(parts).map(([name, methods]) => ({ name, methods: [...methods.map((m) => ({ name: m, rtype: "promise" })), { name: "addListener", rtype: "callback" }, { name: "removeListener" }] })),
      nativePromise: (part: string, method: string, o: unknown) => w.__phone(part, method, o ?? {}),
      nativeCallback: (part: string, method: string, o: any, f: any) => {
        const id = String(++n); if (method === "addListener") { f.__id = id; (w.__heard[`${part}:${o.eventName}`] ??= []).push(f); }
        if (method === "removeListener") { const k = `${part}:${o.eventName}`; w.__heard[k] = (w.__heard[k] ?? []).filter((x: any) => x.__id !== o.callbackId); }
        return id;
      },
    };
  }, PARTS);
  return phone;
}
export const back = (phone: Phone) => phone.tell("backButton", { canGoBack: true });
export const left = (phone: Phone, n = 1) => expect.poll(() => phone.of("App", "minimizeApp").length).toBe(n);
