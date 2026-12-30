/**
 * The one list of cars a checked maker's manual backs. Every Vehicles screen reads this list, so the badge can never say
 * one thing on one screen and another thing on the next. Dominion only.
 */
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { API_ENDPOINTS } from "../../../services/apiConfig";
import { publicAnonKey } from "../../../utils/supabase/info";
import { loadPendingCatalogCounts, pendingCatalogTotal } from "./pendingCatalogCounts";
import { supabase } from "../../../utils/supabase/client";

export type ManualState = "verified" | "other_years" | "none";
export type ManualIndex = {
  verified: string[];
  other_years: string[];
  /** "toyota|roomy" → [cars a manual backs, all its cars] */
  models: Record<string, [number, number]>;
};
export type SectionCounts = {
  cars: number;
  models: number;
  verified: number;
  otherYears: number;
  noManual: number;
  forAPerson: number;
  hidden: number;
  noPlatform: number;
  noFrameCode: number;
  doubles: number;
  manuals: number;
  carsWithParts: number;
  partsOnFile: number;
  updating: number;
  updateFailed: number;
};
export type CarDouble = {
  keep_id: string;
  drop_id: string;
  car: string;
  details: string;
  /** field → [the car that stays, the other] */
  differs: Record<string, [string | null, string | null]> | null;
  keep_verified: boolean;
  drop_verified: boolean;
  drop_in_use: boolean;
};
export type JoinedCar = {
  id: string;
  make: string;
  model: string;
  chassis_code: string | null;
  engine_code: string | null;
  production_start_year: number | null;
  production_end_year: number | null;
  merged_into_id: string;
  retired_at: string | null;
};

/** The words on every screen, in one place. */
export const MANUAL_WORDS: Record<ManualState, string> = {
  verified: "Verified by manual",
  other_years: "No manual for these years",
  none: "No manual yet",
};

const BASE = `${API_ENDPOINTS.catalog}/make-server-37f42386/admin/catalog/vehicle-ledger`;
async function call<T>(path: string, body?: unknown): Promise<T> {
  const token = (await supabase.auth.getSession()).data.session?.access_token ?? "";
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, apikey: publicAnonKey };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, { method: body !== undefined ? "POST" : "GET", headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch {
    throw new Error("No connection. Nothing was changed. Try again.");
  }
  const answer = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(answer.error || "That didn't work. Try again.");
  return answer as T;
}

/** An answer without its main part is no answer: the badge stays away, and the page around it carries on. */
async function callFor<T extends object>(path: string, part: keyof T & string): Promise<T> {
  const answer = await call<T>(path);
  if (answer?.[part] == null) throw new Error("That didn't load. Try again.");
  return answer;
}

export const LEDGER_KEY = ["vehicle-ledger"] as const;
export const modelKey = (make: string | null | undefined, model: string | null | undefined) =>
  `${String(make ?? "").trim().toLowerCase()}|${String(model ?? "").trim().toLowerCase()}`;

export function useManualIndex() {
  const query = useQuery({ queryKey: [...LEDGER_KEY, "manuals"], queryFn: () => callFor<ManualIndex>("/manuals", "verified"), staleTime: 60_000 });
  const data = query.data;
  return useMemo(() => {
    if (!data) return { ready: false as const, car: () => null, model: () => null };
    const verified = new Set(data.verified);
    const other = new Set(data.other_years ?? []);
    return {
      ready: true as const,
      car: (id: string | null | undefined): ManualState | null => (!id ? null : verified.has(id) ? "verified" : other.has(id) ? "other_years" : "none"),
      model: (make: string | null | undefined, model: string | null | undefined): [number, number] | null => data.models?.[modelKey(make, model)] ?? null,
    };
  }, [data]);
}

export function useSectionCounts() {
  return useQuery({ queryKey: [...LEDGER_KEY, "counts"], queryFn: () => callFor<SectionCounts>("/counts", "cars"), staleTime: 60_000, retry: 1 });
}
/** What waits for a person: the same total as the Pending catalog tabs and the menu badge. */
export function useWaitingTotal(token: string, enabled = true) {
  return useQuery({
    queryKey: [...LEDGER_KEY, "waiting"],
    queryFn: async () => {
      const c = await loadPendingCatalogCounts(token);
      if (c.parts == null || c.vehicles == null || c.matches == null) throw new Error("Could not count what is waiting");
      return pendingCatalogTotal({ parts: c.parts, vehicles: c.vehicles, matches: c.matches });
    },
    enabled: enabled && Boolean(token),
    staleTime: 60_000,
  });
}
export function useDoubles() {
  return useQuery({ queryKey: [...LEDGER_KEY, "doubles"], queryFn: () => callFor<{ doubles: CarDouble[]; joined: JoinedCar[] }>("/doubles", "doubles"), staleTime: 0 });
}
export const joinCars = (keepId: string, dropId: string) => call<{ ok: true }>("/join", { keepId, dropId });
export const notSameCar = (keepId: string, dropId: string) => call<{ ok: true }>("/not-same", { keepId, dropId });
export const unjoinCar = (id: string) => call<{ ok: true }>(`/unjoin/${id}`, {});
