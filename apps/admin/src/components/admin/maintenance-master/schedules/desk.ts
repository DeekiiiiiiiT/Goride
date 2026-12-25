import { createContext, useContext, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { listVehicleCatalogPicker } from "../../../../services/vehicleCatalogService";
import { fetchCarSchedule, fetchMaintenanceRules, fetchReviewList, fetchScheduleOverview, type MaintenanceRule } from "../maintenanceMasterApi";
import { inUse, type CatalogCar } from "./scheduleWords";

/** What is open, kept in the page address so Back, reload and a copied link work. */
export const ADDRESS = {
  tab: "schedules", view: "car", models: "", group: "scheduled", area: "", q: "", src: "", who: "", sure: "", status: "",
  car: "", part: "", show: "", use: "", schedule: "", wait: "", item: "", kind: "all", days: "30", find: "",
};
export type Filters = Record<string, string>;

export type FormPreset = { rule?: MaintenanceRule; componentId?: string; car?: CatalogCar };
export type Desk = {
  token: string;
  canWrite: boolean;
  owner: boolean;
  phone: boolean;
  filters: Filters;
  go: (partial: Filters, push?: boolean) => void;
  openSchedule: (id: string) => void;
  closeSchedule: () => void;
  say: (text: string, bad?: boolean) => void;
  form: (preset: FormPreset) => void;
  leaveTo: (page: string, params?: Record<string, string>) => void;
};
export const DeskContext = createContext<Desk | null>(null);
export function useDesk(): Desk {
  const desk = useContext(DeskContext);
  if (!desk) throw new Error("Service schedules: no desk");
  return desk;
}

const KEY = "service-schedules";
const always = { staleTime: 60_000, networkMode: "always", retry: 1 } as const;
export const useOverview = (token: string) => useQuery({ queryKey: [KEY, "overview"], queryFn: () => fetchScheduleOverview(token), enabled: Boolean(token), ...always });
export const useRules = (token: string, enabled = true) => useQuery({ queryKey: [KEY, "rules"], queryFn: () => fetchMaintenanceRules(token), enabled: enabled && Boolean(token), ...always });
export const useReview = (token: string) => useQuery({ queryKey: [KEY, "review"], queryFn: () => fetchReviewList(token), enabled: Boolean(token), ...always });
export const useCarSchedule = (token: string, car: string) => useQuery({ queryKey: [KEY, "car", car], queryFn: () => fetchCarSchedule(token, car), enabled: Boolean(token && car), ...always });
export function useCars(token: string) {
  const query = useQuery({ queryKey: ["vehicle-catalog-picker"], queryFn: () => listVehicleCatalogPicker(token), enabled: Boolean(token), ...always, staleTime: 600_000 });
  const cars = useMemo(() => ((query.data?.items ?? []) as CatalogCar[]).filter(inUse), [query.data]);
  return { query, cars };
}
export function useRefresh() {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: [KEY] });
}

/** Cars opened lately, in this browser only. */
export type Lately = { id: string; name: string; line: string; body: string | null };
const LATELY = "dominion-schedules-lately";
export function lately(): Lately[] {
  try { return (JSON.parse(localStorage.getItem(LATELY) ?? "[]") as Lately[]).filter((c) => c?.id && c.name); } catch { return []; }
}
export function rememberCar(car: Lately) {
  try { localStorage.setItem(LATELY, JSON.stringify([car, ...lately().filter((c) => c.id !== car.id)].slice(0, 6))); } catch { /* private window */ }
}
