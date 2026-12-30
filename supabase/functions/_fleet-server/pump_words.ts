/**
 * What the pump-photo reader is told (gemini_service.ts). Roam Fleet and Roam Driver read with Jamaica's money and
 * prices; Roam Plug sends its own country's, and also asks which numbers were read clearly.
 */
export type PumpCountry = {
  /** How the money is written, like "Jamaican dollars (J$)". */
  money: string;
  /** What a litre costs there, already written with its sign. Null: nobody has said yet. */
  litre: { low: string; high: string } | null;
};
export const JAMAICA: PumpCountry = { money: "Jamaican dollars (J$)", litre: { low: "J$150", high: "J$300" } };

export function pumpWords(country: PumpCountry = JAMAICA, howSure = false): string {
  const price = country.litre
    ? `Fuel costs about ${country.litre.low} to ${country.litre.high} a litre, so amount divided by
        liters should land in that range. Pump displays often show the decimal point faintly or not at
        all (e.g. "300000" can be 3000.00): read every digit, then place the decimal point so the price
        per litre makes sense. Never drop a digit to make the numbers fit — if they still don't fit,
        give exactly what the display shows.`
    : `Pump displays often show the decimal point faintly or not at
        all (e.g. "300000" can be 3000.00): read every digit, and give exactly what the display shows.`;
  return `
        You are a specialized OCR engine for fleet management.
        The image may be a paper fuel receipt OR a digital gas pump LCD display.

        For pump displays: "This Sale" / total is amount; "Liters" / volume is liters.
        For receipts: extract amount, liters/qty, unit price, date, station, odometer if present.

        Extract:
        - odometer: vehicle odometer (5-6 digits) or null
        - liters: fuel volume in liters
        - amount: total cost paid (This Sale on pumps)
        - pricePerLiter: unit price if printed, else null (do not invent)
        - date: purchase date YYYY-MM-DD or null
        - stationName: station name or null

        Money is ${country.money}. ${price}

        Return ONLY a JSON object with those fields plus confidence_score (0.0-1.0).
        Missing values must be null.
    ${howSure ? `
        Also give amount_sure and liters_sure: true only when you can read every digit of that number clearly,
        false when any digit is covered, blurred, cut off or a guess. If the photo is not a fuel pump or a fuel
        receipt (a dashboard, for example), amount and liters are null.
    ` : ""}`;
}

const number = (v: unknown): number | null => { const n = typeof v === "number" || typeof v === "string" ? Number(v) : NaN; return Number.isFinite(n) && n > 0 ? n : null; };
/** Only what it read clearly. The person types the rest. */
export function sureOnly(said: Record<string, unknown>): { amount: number | null; litres: number | null } {
  const amount = said.amount_sure === true ? number(said.amount) : null, litres = said.liters_sure === true ? number(said.liters) : null;
  return { amount: amount != null && amount < 1e9 ? Math.round(amount * 100) / 100 : null, litres: litres != null && litres < 2000 ? Math.round(litres * 1000) / 1000 : null };
}
