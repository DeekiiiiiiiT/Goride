/** Which pump a car fills at in Jamaica: 87, 90, diesel or ULSD. Null when it isn't clear: nothing is highlighted then. */
export type PumpGrade = "e10_87" | "e10_90" | "diesel" | "ulsd";

/** The fuel a maker's book prints, in English or Japanese. */
function fromBook(words: string): PumpGrade | null {
  const w = words.toLowerCase();
  if (/hydrogen|natural gas|\bcng\b|\blpg\b|水素|天然ガス/.test(w)) return null;
  if (/diesel|軽油/.test(w)) return /ultra[- ]?low|ulsd|s10|10 ?ppm/.test(w) ? "ulsd" : "diesel";
  // A book that takes either prints regular first: regular is all it needs.
  if (/regular|レギュラー/.test(w)) return "e10_87";
  // Japan's premium and Europe's 95 and 98 need the best one sold here.
  if (/premium|high[- ]octane|プレミアム|ハイオク/.test(w)) return "e10_90";
  const ron = /\bron\s*(\d{2,3})\b|\b(\d{2,3})\s*ron\b/.exec(w); const n = ron ? Number(ron[1] ?? ron[2]) : 0;
  return n >= 95 ? "e10_90" : n >= 89 && n <= 92 ? "e10_87" : null;
}

/** The maker's book wins. Books that disagree say nothing. Without one, the car list's own number, where it can only mean one pump. */
export function pumpGrade(car: { fuel_type?: unknown; fuel_grade?: unknown } | null | undefined, books: unknown[] = []): PumpGrade | null {
  const type = String(car?.fuel_type ?? "").toLowerCase();
  const diesel = type.includes("diesel"), petrol = type.includes("petrol") || type.includes("gasoline");
  if (!diesel && !petrol) return null;
  const said = new Set(books.map((b) => fromBook(String((b as { value?: unknown } | null)?.value ?? ""))).filter((g) => g && (g === "diesel" || g === "ulsd") === diesel));
  if (said.size > 1) return null;
  if (said.size === 1) return [...said][0]!;
  if (diesel) return "diesel";
  const n = String(car?.fuel_grade ?? "").trim();
  // 90, 91 and 92 are left out: in America they are premium, in Japan they are regular.
  return n === "87" ? "e10_87" : n === "95" || n === "98" ? "e10_90" : null;
}
