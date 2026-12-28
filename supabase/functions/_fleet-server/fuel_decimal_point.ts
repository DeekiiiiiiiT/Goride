/**
 * Pump displays show the decimal point faintly, so a reader can give 68 litres for 6.8, or 10,000 / 46.75 for
 * 1,000 / 4.675. This puts the point back when only ONE placing makes sense: a real Jamaican price per litre and
 * litres that fit the car's tank. Two that fit, or none, and the numbers stay as read, for the checks that follow
 * (price, tank size) to send to a person.
 *
 * A moved number is only ever a suggestion: the fill goes to Needs a look (decimalPointReason), never on by itself.
 * A car and a gas can filled together (60 L, tank 36) is a true reading that looks just like a lost point.
 */
import { PRICE_RANGE_MAX, PRICE_RANGE_MIN } from "./fuel_auto_approve.ts";

const SHIFTS = [10, 1, 0.1, 0.01];
/**
 * People do buy J$300 of gas (about 1.4 L), so that placing counts too: J$300 / 14.293 L could be J$3,000 or
 * 1.43 L, and a person decides (owner, 12 Dec 2026).
 */
const LEAST_LITRES = 1;
/** With no tank size on the car: bigger than any tank in the fleet, so a true big fill is never shrunk. */
const UNKNOWN_TANK_LITRES = 120;
/** Same allowance over the tank size as the auto-approve check. */
const TANK_ROOM = 1.1;

const tidy = (n: number) => Math.round(n * 1000) / 1000;

const jmd = (n: number) => `J$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

/** What the person checking a moved reading is told: what the photo gave, and what we think it says. */
export function decimalPointReason(
  read: { amount: number | null; liters: number | null },
  placed: { amount: number | null; liters: number | null },
): string {
  return `The pump photo read as ${jmd(read.amount ?? 0)} for ${read.liters} L. It looks like ${jmd(placed.amount ?? 0)} for ${placed.liters} L with the decimal point missed. Check the photo.`;
}

export function placeDecimalPoint(
  amount: number | null,
  liters: number | null,
  tankLiters: number | null,
): { amount: number | null; liters: number | null; moved: boolean } {
  const asRead = { amount, liters, moved: false };
  if (!amount || !liters || !(amount > 0) || !(liters > 0)) return asRead;
  const most = tankLiters && tankLiters > 0 ? tankLiters * TANK_ROOM : UNKNOWN_TANK_LITRES;
  const realPrice = (a: number, l: number) => a / l >= PRICE_RANGE_MIN && a / l <= PRICE_RANGE_MAX;
  if (realPrice(amount, liters) && liters <= most) return asRead;
  const fits = SHIFTS.flatMap((x) => SHIFTS.map((y) => ({ amount: tidy(amount * x), liters: tidy(liters * y), moved: true })))
    .filter((c) => c.liters >= LEAST_LITRES && c.liters <= most && realPrice(c.amount, c.liters));
  return fits.length === 1 ? fits[0] : asRead;
}
