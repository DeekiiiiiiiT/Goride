/**
 * The engine in car words (bulk upload, finding 4): "1.8 hybrid", "1.2 turbo petrol", "2.0 hybrid".
 *
 * The size comes from the car's own `engine_displacement_l` (`litres`) and the fuel from `fuel_type`; the free-text
 * `type` is only the fallback when there is no size. The code stays in small print on the screen, never first.
 */
export type EngineLike = {
  code?: string;
  type: string | null;
  cars?: number;
  litres?: number | null;
  fuel?: string | null;
};

/** The one answer that settles the question without picking an engine. */
export const EVERY_ENGINE_LABEL = "It covers every engine";

/** 1.8 → "1.8"; 2 → "2.0"; 1.196 (the book's 1196 cc) → "1.2"; nothing usable → "". */
function sizeWord(litres: number | null | undefined): string {
  if (litres == null) return "";
  const n = Number(litres);
  if (!Number.isFinite(n) || n <= 0) return "";
  // The books print their sizes in cc (`1196cc`, `996cc`) and the catalogue keeps them as litres: one decimal is how a
  // person says the engine ("1.2 hybrid", "1.0 turbo petrol"), never "1.196".
  const rounded = Math.round(n * 10) / 10;
  return rounded % 1 === 0 ? `${rounded}.0` : String(rounded);
}

/** The engine's plain words: size, turbo, fuel. */
export function engineWords(engine: EngineLike): string {
  const type = String(engine.type ?? "").trim();
  const size = sizeWord(engine.litres);
  if (!size) return type || String(engine.fuel ?? "").trim();

  const both = `${engine.fuel ?? ""} ${type}`.toLowerCase();
  const hybrid = /hybrid|ハイブリッド/.test(both);
  const turbo = /turbo|ターボ/.test(both);
  const electric = /electric|\bev\b|電気自動車/.test(both);
  const diesel = /diesel|ディーゼル/.test(both);
  const petrol = /petrol|gasoline|ガソリン/.test(both);
  const fuelWord = hybrid ? "hybrid" : electric ? "electric" : diesel ? "diesel" : petrol ? "petrol" : "";
  const words = [size, turbo && !hybrid ? "turbo" : "", fuelWord].filter(Boolean).join(" ");
  return words || type;
}

/** A choice card: "1.8 hybrid · 3 cars". The screen prints the code small underneath. */
export function engineChoiceLabel(engine: EngineLike & { cars: number }): string {
  const cars = Number(engine.cars) || 0;
  return `${engineWords(engine)} · ${cars} car${cars === 1 ? "" : "s"}`;
}
