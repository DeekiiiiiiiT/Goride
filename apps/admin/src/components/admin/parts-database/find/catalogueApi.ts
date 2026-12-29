// Parts by catalogue section: the server calls, and the drawings' own upload (plan docs/plans/parts-catalogue-layout.md §7).
import { useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { API_ENDPOINTS } from "../../../../services/apiConfig";
import { publicAnonKey } from "../../../../utils/supabase/info";
import { supabase } from "../../../../utils/supabase/client";
import type { FoundPartRow } from "../partsDatabaseApi";
import type { ChapterKey } from "./carChapters";
import type { MainPageRead } from "./cataloguePage";

export type Drawing = { url: string | null; width: number; height: number; site: string | null; grade?: string | null };
export type CatalogueSection = {
  id: string;
  number: string | null;
  name: string;
  chapter: ChapterKey;
  listed: boolean;
  parts: number;
  checking: number;
  components: Array<{ id: string | null; name: string; parts: number; checking: number }>;
  numbers: string[];
  drawing: Drawing | null;
  siteUrl: string | null;
};
export type UnplacedPart = {
  partId: string;
  name: string;
  number: string;
  brand: string | null;
  componentId: string | null;
  position: string | null;
  side: string | null;
  checking: boolean;
  suggest: string[];
};
export type NameToMatch = { id: string; name: string; chapter: ChapterKey; pageId: string };
export type CarCatalogue = {
  ready: boolean;
  /** The exact version its main pages are for: M900A-AGBGE. */
  version?: string | null;
  sections: CatalogueSection[];
  unplaced: UnplacedPart[];
  names: NameToMatch[];
  counts: { parts: number; placed: number; unplaced: number };
  pages: Array<{ id: string; site: string; grade: string; url: string; exact: boolean; sections: number; drawingsWanted: number; drawingsLeft: number; addedAt: string }>;
};
export type SectionNumber = {
  partId: string;
  number: string;
  name: string;
  brand: string | null;
  kind: string | null;
  tier: number;
  position: string | null;
  side: string | null;
  places: Array<{ position: string | null; side: string | null }>;
  checking: boolean;
  dates: string | null;
  grade: string | null;
  others: Array<{ grade: string | null; number: string }>;
  componentId: string | null;
  groupId: string | null;
  evidenceUrl: string | null;
  fitSource: string | null;
  via: string | null;
};
export type SectionPart = { key: string; name: string; componentId: string | null; position: string | null; side: string; codes: string[]; numbers: SectionNumber[] };
export type SectionDetail = {
  parts: SectionPart[];
  notKept: Array<{ code: string | null; name: string; number: string }>;
  lastPageId: string | null;
  drawings: Drawing[];
  /** Set when the pages added for this section are all for another version. */
  otherVersion?: { page: string; car: string } | null;
  site: { url: string; site: string } | null;
};
export type MainPageSaved = {
  pageId: string;
  added: number;
  onPage: number;
  onCar: number;
  listed: number;
  notListed: number;
  counts: CarCatalogue["counts"];
  names: NameToMatch[];
  wanted: string[];
};
export type PlacePart = { number: string; brand: string | null; position: string | null; side: string | null };

export class CatalogueError extends Error {
  constructor(message: string, readonly code: string, readonly detail: string | null) {
    super(message);
  }
}

const BASE = `${API_ENDPOINTS.catalog}/make-server-37f42386/admin/catalogue`;
async function call<T>(path: string, init: { body?: unknown; form?: FormData } = {}): Promise<T> {
  const token = (await supabase.auth.getSession()).data.session?.access_token ?? "";
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, apikey: publicAnonKey };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  const post = init.body !== undefined || init.form;
  let response: Response;
  try {
    response = await fetch(`${BASE}${path}`, { method: post ? "POST" : "GET", headers, body: init.form ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined) });
  } catch {
    throw new CatalogueError("Couldn't reach Roam. Check your internet and try again.", "OFFLINE", null);
  }
  const answer = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) throw new CatalogueError(String(answer.error ?? "That didn't work. Try again."), String(answer.code ?? ""), answer.detail ? String(answer.detail) : null);
  return answer as T;
}

export const catalogueKey = (carId: string) => ["car-catalogue", carId] as const;
/** Drawing links last an hour, so the answer is asked for again before they run out, and on coming back to the tab. */
const FRESH = { staleTime: 5 * 60_000, refetchInterval: 25 * 60_000, refetchOnWindowFocus: true } as const;
export function useCarCatalogue(carId: string, enabled = true) {
  return useQuery({ queryKey: catalogueKey(carId), queryFn: () => call<CarCatalogue>(`/cars/${carId}`), enabled: enabled && Boolean(carId) && carId !== "any", ...FRESH });
}
export function useCatalogueSection(carId: string, sectionId: string) {
  return useQuery({ queryKey: [...catalogueKey(carId), sectionId], queryFn: () => call<SectionDetail>(`/cars/${carId}/sections/${sectionId}`), ...FRESH });
}
export const saveMainPage = (carId: string, page: MainPageRead) =>
  call<MainPageSaved>("/main-pages", { body: { carId, url: page.url, heading: page.heading, fingerprint: page.fingerprint, sections: page.sections } });
export const answerName = (name: NameToMatch, sameAs: string | null) =>
  call<{ ok: true }>(`/main-pages/${name.pageId}/names`, { body: { sectionId: name.id, sameAs } });
export const placeParts = (carId: string, sectionId: string, parts: PlacePart[]) =>
  call<{ placed: number }>("/placements", { body: { carId, sectionId, parts } });

/** The row today's part sheet opens with. */
export function asFoundRow(n: SectionNumber): FoundPartRow {
  return {
    partId: n.partId, componentId: n.componentId, name: n.name, brand: n.brand ?? "", number: n.number, tier: n.tier, reason: "",
    status: n.checking ? "needs_checking" : "verified", fitsVariantIds: [], evidenceUrl: n.evidenceUrl, position: n.position, side: n.side, groupId: n.groupId ?? "",
  } as FoundPartRow;
}

/* ---------- saving the drawings: carries on while Dominion stays open, whichever screen is showing ---------- */
export type DrawingUpload = { carId: string; total: number; saved: number; refused: number; state: "saving" | "failed" | "done"; thumbs: string[] };
let upload: DrawingUpload | null = null;
let retry: (() => void) | null = null;
/** The newest upload is the one on screen; an older one still finishes its own drawings, quietly. */
let newest = 0;
const listeners = new Set<() => void>();
const set = (next: DrawingUpload | null) => { upload = next; for (const l of listeners) l(); };

export function useDrawingUpload(carId: string): DrawingUpload | null {
  const now = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => upload);
  return now?.carId === carId ? now : null;
}
export const retryDrawings = () => retry?.();

const BATCH = 10;
const THUMBS = 6;
export async function uploadDrawings(carId: string, pageId: string, wanted: string[], drawings: Map<string, Blob>, onEnd: (ok: boolean, refused: number) => void): Promise<void> {
  for (const t of upload?.thumbs ?? []) URL.revokeObjectURL(t);
  const me = ++newest;
  let left = wanted.filter((ref) => drawings.has(ref));
  const total = left.length;
  let saved = 0;
  let refused = 0;
  let thumbs: string[] = [];
  const show = (state: DrawingUpload["state"]) => { if (me === newest) set({ carId, total, saved, refused, state, thumbs }); };
  const go = async () => {
    show("saving");
    while (left.length) {
      const batch = left.slice(0, BATCH);
      const form = new FormData();
      for (const ref of batch) {
        form.append("ref", ref);
        form.append("file", drawings.get(ref)!, "drawing");
      }
      const send = () => call<{ saved: number; refused: string[] }>(`/main-pages/${pageId}/drawings`, { form });
      try {
        const reply = await send().catch(send);
        saved += reply.saved;
        refused += reply.refused.length;
      } catch {
        show("failed");
        onEnd(false, refused);
        return;
      }
      left = left.slice(BATCH);
      if (me === newest && thumbs.length < THUMBS) thumbs = [...thumbs, ...batch.slice(0, THUMBS - thumbs.length).map((ref) => URL.createObjectURL(drawings.get(ref)!))];
      show("saving");
    }
    show("done");
    onEnd(true, refused);
  };
  retry = () => { void go(); };
  await go();
}
