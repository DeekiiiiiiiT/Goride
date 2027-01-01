/**
 * Company logos (docs/plans/dominion-logos.md). Dominion → Logos keeps them; Roam Fleet and Roam Driver read them.
 * The picture is made square on the page first and arrives as a PNG, so one shape suits every screen.
 */
import type { Context } from "npm:hono@4.3.11";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { publicMediaUrl } from "../_shared/objectStorage/index.ts";
import { contentMatches } from "../_shared/objectStorage/contentCheck.ts";
import { type PhotoFiles, photoFiles } from "../partners/photos.ts";
import { assertCatalogGovernResponse, catalogActorId } from "./catalog_access.ts";
import { assertPlatformStaffResponse, requireAuth } from "./rbac_middleware.ts";

const ROOT = "/make-server-37f42386";
const FOLDER = "catalogue/logos/platform/";
/** Older brand logos, kept by the Categories page. */
const OLD_FOLDER = "plug/brands/";
export const MAX_LOGO_BYTES = 1024 * 1024;

type RouteApp = {
  get: (path: string, ...handlers: unknown[]) => void;
  post: (path: string, ...handlers: unknown[]) => void;
};
type Row = { group: string; id: string; name: string; aliases: string[]; logo: string | null; uses: number };
type Env = (name: string) => string | undefined;

/** A stored logo as a web address: car makers keep a storage key, places keep the whole address. */
export function logoAddress(logo: string | null, env: Env = (n) => Deno.env.get(n)): string | null {
  const text = logo?.trim();
  if (!text) return null;
  if (/^https?:\/\//.test(text)) return text;
  const live = publicMediaUrl(text, env);
  if (live) return live;
  // Test copy only: its own file store on the same computer.
  const local = env("PARTNERS_LOCAL_FILES")?.trim();
  return local && !text.includes("..") ? `http://127.0.0.1:${new URL(local).port}/roam-public/${text}` : null;
}

/** The storage key of a logo Roam keeps, or null when it isn't one of ours to delete. */
export function ownKey(logo: string | null): string | null {
  const text = logo?.trim() ?? "";
  let key = text;
  if (/^https?:\/\//.test(text)) {
    try {
      key = decodeURIComponent(new URL(text).pathname).replace(/^\/(roam-public\/)?/, "");
    } catch {
      return null; // A link somebody typed wrong: not one of our files.
    }
  }
  return (key.startsWith(FOLDER) || key.startsWith(OLD_FOLDER)) && !key.includes("..") ? key : null;
}

/** The PNG the page sent, or what is wrong with it. */
export function readLogo(raw: unknown): Uint8Array | string {
  const data = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(typeof raw === "string" ? raw : "")?.[1];
  if (!data) return "Choose a logo picture";
  if (data.length > Math.ceil(MAX_LOGO_BYTES / 3) * 4) return "That picture is too big";
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0));
  } catch {
    return "That picture can't be opened";
  }
  return contentMatches("image/png", bytes) ? bytes : "That picture can't be opened";
}

export function registerLogoRoutes(app: RouteApp, supabase: SupabaseClient, files: () => PhotoFiles = photoFiles) {
  const everyone = async (): Promise<Row[]> => {
    const { data, error } = await supabase.rpc("company_logo_list");
    if (error) throw new Error(error.message);
    return (Array.isArray(data) ? data as Row[] : []).map((row) => ({ ...row, logo: logoAddress(row.logo) }));
  };
  const failed = (c: Context, error: unknown, words: string) => {
    console.error("[logos]", error instanceof Error ? error.message : error);
    return c.json({ error: words }, 500);
  };
  /** The new logo is saved by now, so a file left behind is only untidy. */
  const drop = async (key: string | null) => {
    if (key) await files().remove([key]).catch((e) => console.warn("[logos] old file not removed", e instanceof Error ? e.message : e));
  };

  /** Any signed-in app: the logos there are. Public facts only. */
  app.get(`${ROOT}/catalog/v1/logos`, requireAuth(), async (c: Context) => {
    try {
      const items = (await everyone()).filter((row) => row.logo);
      return c.json({ items: items.map(({ group, name, aliases, logo }) => ({ group, name, aliases, logo })) });
    } catch (error) {
      return failed(c, error, "Couldn't load logos");
    }
  });

  app.get(`${ROOT}/admin/catalog/logos`, requireAuth(), async (c: Context) => {
    const denied = assertPlatformStaffResponse(c);
    if (denied) return denied;
    try {
      return c.json({ items: await everyone() });
    } catch (error) {
      return failed(c, error, "Couldn't load logos");
    }
  });

  /** Keeps one company's logo. `picture: null` takes it away. */
  app.post(`${ROOT}/admin/catalog/logos`, requireAuth(), async (c: Context) => {
    const denied = assertCatalogGovernResponse(c);
    if (denied) return denied;
    const body = await c.req.json().catch(() => ({})) as { group?: unknown; id?: unknown; picture?: unknown };
    const group = String(body.group ?? ""), id = String(body.id ?? "").trim();
    if (!group || !id) return c.json({ error: "Choose a company" }, 400);
    let key: string | null = null;
    /** Sent to the database: from here a lost answer can mean "saved", so the new file is only deleted on a clear no. */
    let asked = false;
    try {
      if (body.picture !== null) {
        const bytes = readLogo(body.picture);
        if (typeof bytes === "string") return c.json({ error: bytes }, 422);
        key = `${FOLDER}${crypto.randomUUID()}.png`;
        if (!logoAddress(key)) return c.json({ error: "Pictures are switched off here" }, 503);
        await files().put(key, bytes, "image/png");
      }
      asked = true;
      const { data, error } = await supabase.rpc("company_logo_save", {
        p_group: group, p_id: id, p_key: key, p_url: logoAddress(key), p_actor: catalogActorId(c),
      });
      if (error) {
        // A code comes from the database itself: nothing was kept. No code = the answer was lost on the way.
        if (!error.code) return failed(c, error.message, "Couldn't tell if it saved. Check the logo, then try again.");
        await drop(key);
        if (error.code === "P0002") return c.json({ error: error.message }, 404);
        return failed(c, error.message, "Couldn't save. Nothing was changed.");
      }
      await drop(ownKey((data as { was?: string | null } | null)?.was ?? null));
      return c.json({ logo: logoAddress(key) });
    } catch (error) {
      if (asked) return failed(c, error, "Couldn't tell if it saved. Check the logo, then try again.");
      await drop(key);
      return failed(c, error, "Couldn't save. Nothing was changed.");
    }
  });
}
