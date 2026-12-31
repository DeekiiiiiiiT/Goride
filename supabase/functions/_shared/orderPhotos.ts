/**
 * Photos of a mechanic's order: the problem, and what the shop found. Private files: people get a link that lasts 10 minutes.
 * The database keeps the names and says who may see which. Plan: docs/plans/plug-mechanics.md §7.2.
 */
import { privateFiles } from "./objectStorage/privateFiles.ts";
import type { Picture } from "./photoPair.ts";

export type OrderFiles = {
  put: (key: string, bytes: Uint8Array, type: string) => Promise<void>;
  remove: (keys: string[]) => Promise<void>;
  link: (key: string) => Promise<string>;
};
const SECONDS = 600;
/** Dated to the last 5 minutes, so a page that asks again gets the same address and doesn't load the picture again. */
const STEP_MS = 5 * 60_000;
export const isOrderPhoto = (key: unknown): key is string => typeof key === "string" && /^jobs\/[0-9a-f-]{36}(-s)?\.(webp|jpg|png)$/.test(key);

export function orderFiles(env: (name: string) => string | undefined = (n) => Deno.env.get(n)): OrderFiles {
  const files = privateFiles(env);
  if (!files) throw new Error("no private storage settings");
  const local = !!env("CATALOGUE_LOCAL_FILES")?.trim();
  const ours = (key: string) => { if (!isOrderPhoto(key)) throw new Error("not an order photo"); return key; };
  return {
    put: (key, bytes, type) => files.client.put("private", ours(key), bytes, type, "private, max-age=600"),
    remove: (keys) => files.client.remove("private", keys.map(ours)),
    link: (key) => local ? files.link(ours(key)) : files.client.presignDownload("private", ours(key), SECONDS, undefined, new Date(Math.floor(Date.now() / STEP_MS) * STEP_MS)),
  };
}

export type Stored = { id: string; big: string; small: string; width: number; height: number };
/** Every photo in an answer gets its links instead of its names. Without storage the order still opens, without photos. */
export async function withLinks<T>(files: () => OrderFiles, value: T): Promise<T> {
  let store: OrderFiles | null = null;
  const one = async (p: Stored) => { store ??= files(); return { ...p, big: await store.link(p.big), small: await store.link(p.small) }; };
  const walk = async (v: unknown): Promise<unknown> => {
    if (Array.isArray(v)) return await Promise.all(v.map(walk));
    if (!v || typeof v !== "object") return v;
    if (isOrderPhoto((v as Stored).big)) return await one(v as Stored);
    return Object.fromEntries(await Promise.all(Object.entries(v).map(async ([k, x]) => {
      if (k !== "photos") return [k, await walk(x)] as const;
      try { return [k, await walk(x)] as const; } catch (e) {
        console.error("[order photos] no links", e instanceof Error ? e.message : "unknown");
        return [k, []] as const;
      }
    })));
  };
  return await walk(value) as T;
}
export const storePair = (files: OrderFiles, at: { big: string; small: string }, photo: { big: Picture; small: Picture }) =>
  Promise.all([files.put(at.big, photo.big.bytes, photo.big.type), files.put(at.small, photo.small.bytes, photo.small.type)]);
