// Find parts: address keys, recent cars, car list and small label helpers (plan §5.1).
import { useQuery } from "@tanstack/react-query";
import { fetchVehicleOptions, getJson } from "../partsDatabaseApi";
import { writeCatalogSearch } from "../partsCatalogUrl";

export type FpScreen = "home" | "make" | "model" | "car" | "part";

export type FpAddress = {
  fp: FpScreen;
  make: string;
  model: string;
  /** Version id, or "any" (every version of the model). */
  car: string;
  part: string;
  area: string;
  pos: string;
  side: string;
  year: string;
};

/** Reads the address. Old links: `variant=` opens the car page; `car=Make,Model,Year` opens the model page. */
export function readFp(search = window.location.search): FpAddress {
  const p = new URLSearchParams(search);
  let make = p.get("make") ?? "";
  let model = p.get("model") ?? "";
  let year = p.get("year") ?? "";
  let car = p.get("car") ?? "";
  if (car.includes(",")) {
    const [a, b, c] = car.split(",");
    make = a || make;
    model = b || model;
    year = c || year;
    car = "";
  }
  if (!car && p.get("variant")) car = p.get("variant") ?? "";
  const part = p.get("part") ?? "";
  const raw = p.get("fp") as FpScreen | null;
  const fp: FpScreen = raw && ["home", "make", "model", "car", "part"].includes(raw)
    ? raw
    : car && part ? "part" : car ? "car" : model ? "model" : make ? "make" : "home";
  return { fp, make, model, car, part, area: p.get("area") ?? "", pos: p.get("pos") ?? "", side: p.get("side") ?? "", year };
}

export function writeFp(next: Partial<FpAddress>, mode: "push" | "replace" = "push") {
  writeCatalogSearch({
    tab: "Find parts",
    variant: null,
    ...("fp" in next ? { fp: next.fp === "home" ? null : next.fp } : {}),
    ...("make" in next ? { make: next.make || null } : {}),
    ...("model" in next ? { model: next.model || null } : {}),
    ...("car" in next ? { car: next.car || null } : {}),
    ...("part" in next ? { part: next.part || null } : {}),
    ...("area" in next ? { area: next.area || null } : {}),
    ...("pos" in next ? { pos: next.pos || null } : {}),
    ...("side" in next ? { side: next.side || null } : {}),
    ...("year" in next ? { year: next.year || null } : {}),
  }, mode);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

/* ---------- recent cars (browser only, last 8) ---------- */
export type RecentCar = { id: string; label: string; make: string; model: string };
const RECENT_KEY = "dominion-find-parts-recent-cars";
export function loadRecentCars(): RecentCar[] {
  try {
    const rows = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]") as RecentCar[];
    return Array.isArray(rows) ? rows.filter((r) => r && r.id && r.label).slice(0, 8) : [];
  } catch {
    return [];
  }
}
export function rememberCar(row: RecentCar) {
  const next = [row, ...loadRecentCars().filter((r) => r.id !== row.id)].slice(0, 8);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* private window: search still works */ }
  return next;
}
export function clearRecentCars() {
  try {
    localStorage.removeItem(RECENT_KEY);
    localStorage.removeItem("dominion-find-parts-recent");
  } catch { /* ignore */ }
}

/* ---------- the car list (maker + model lines) ---------- */
export type CarLine = { make: string; model: string; yearFrom: number | null; yearTo: number | null; versions: number | null; frames: string[]; hasParts: boolean | null };

/** Every maker + model. Uses the server's `cars=1` summary; an older server only gives names (counts unknown). */
export function useCarLines() {
  return useQuery({
    queryKey: ["fp-car-lines"],
    staleTime: 10 * 60_000,
    queryFn: async (): Promise<CarLine[]> => {
      const body = await getJson<{ makes: string[]; cars?: CarLine[] }>("vehicle-options?cars=1");
      if (body.cars) return body.cars;
      const perMake = await Promise.all(body.makes.map(async (make) => {
        const r = await fetchVehicleOptions({ make });
        return r.models.map((model) => ({ make, model, yearFrom: null, yearTo: null, versions: null, frames: [], hasParts: null }));
      }));
      return perMake.flat();
    },
  });
}

export function yearsText(from: number | null | undefined, to: number | null | undefined) {
  if (!from) return "";
  if (!to) return `${from}–now`;
  return from === to ? String(from) : `${from}–${to}`;
}

/** "1.0 L petrol" from the version's engine size and fuel. */
/**
 * One plain drive name per kind, whatever spelling the catalogue uses (live has "FF" and "2WD" for the
 * same front-wheel-drive Roomy). FF / FWD / 2WD → "2WD"; FR / RWD → "2WD (rear)"; 4WD / AWD / 4x4 → "4WD".
 */
export function driveName(raw: string | null | undefined): string {
  const t = String(raw ?? "").trim();
  const k = t.toUpperCase().replace(/[\s-]/g, "");
  if (!k) return "";
  if (["FF", "FWD", "2WD", "FRONT", "FRONTWHEELDRIVE"].includes(k)) return "2WD";
  if (["FR", "RWD", "MR", "RR", "REARWHEELDRIVE"].includes(k)) return "2WD (rear)";
  if (["4WD", "AWD", "4X4", "FULLTIME4WD", "PARTTIME4WD", "ALLWHEELDRIVE"].includes(k)) return "4WD";
  return t;
}

/** Engine words plus the maker's engine code, e.g. "1.0 L turbo petrol · 1KR-VET". */
export function engineLine(row: { engine_displacement_l?: number | null; fuel_type?: string | null; engine_type?: string | null; engine_code?: string | null }) {
  return [engineText(row), String(row.engine_code ?? "").trim()].filter(Boolean).join(" · ");
}

export function engineText(row: { engine_displacement_l?: number | null; fuel_type?: string | null; engine_type?: string | null }) {
  const size = row.engine_displacement_l ? `${Number(row.engine_displacement_l).toFixed(1)} L` : "";
  const fuel = String(row.fuel_type ?? "").toLowerCase();
  const turbo = /turbo/i.test(String(row.engine_type ?? "")) ? "turbo " : "";
  const fuelWord = fuel.includes("diesel") ? "diesel" : fuel.includes("hybrid") ? "hybrid" : fuel.includes("electric") ? "electric" : fuel ? "petrol" : "";
  return [size, fuelWord ? `${turbo}${fuelWord}` : ""].filter(Boolean).join(" ");
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function monthYear(iso: string | null | undefined) {
  if (!iso) return "";
  const m = /^(\d{4})-(\d{2})/.exec(iso);
  return m ? `${MONTHS[Number(m[2]) - 1]} ${m[1]}` : "";
}

/** "Front · left and right" from a part's place. Empty when the part has no place. */
export function placeText(position?: string | null, side?: string | null) {
  const pos = String(position ?? "").toLowerCase();
  const sd = String(side ?? "").toLowerCase();
  const where = pos.includes("front") ? "Front" : pos.includes("rear") || pos.includes("back") ? "Back" : pos === "both" ? "Front and back" : "";
  const s = sd === "left" ? "left" : sd === "right" ? "right" : sd === "both" ? "left and right" : "";
  if (!where && !s) return "";
  if (!where) return s.charAt(0).toUpperCase() + s.slice(1);
  return s ? `${where} · ${s}` : where;
}
