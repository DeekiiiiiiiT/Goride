/**
 * One row of a shop's stock list, cleaned. The screen has already matched the file's columns to ours, so `cells`
 * is keyed by our field names. A bad row gets a plain-words problem and is skipped, never guessed at. Plan §6 F, §10.
 */
export const STOCK_LIST_FIELDS = [
  "name", "brand", "partNumber", "condition", "price", "count", "sku", "barcode", "lowStockAt", "shelfSpot", "partType", "cost",
] as const;
type Field = (typeof STOCK_LIST_FIELDS)[number];
export type Cell = string | number | boolean | null;
export type CleanRow = { rowNo: number; raw: Record<string, Cell>; data: Record<string, string | number>; problem: string | null };

const LABEL: Record<Field, string> = {
  name: "Name", brand: "Brand", partNumber: "Part number", condition: "Condition", price: "Price", count: "Count", sku: "SKU",
  barcode: "Barcode", lowStockAt: "Low-stock level", shelfSpot: "Shelf spot", partType: "Genuine or aftermarket", cost: "Cost",
};
const MAX: Partial<Record<Field, number>> = { name: 160, brand: 80, partNumber: 80, sku: 60, barcode: 80, shelfSpot: 40 };
const MONTH = "(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sept?(ember)?|oct(ober)?|nov(ember)?|dec(ember)?)";
const DATES = [
  new RegExp(`^\\d{1,2}[-/ ]${MONTH}([-/ ]\\d{2,4})?$`, "i"),
  new RegExp(`^${MONTH}[-/ ]\\d{1,4}$`, "i"),
  /^\d{1,2}\/\d{1,2}\/\d{2,4}$/,
  /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}.*)?$/,
];

const text = (v: Cell | undefined) => String(v ?? "").replace(/\s+/g, " ").trim();

function whole(value: string): number | null {
  const s = value.replace(/,(?=\d{3}(\D|$))/g, "").replace(/\.0+$/, "");
  return /^\d{1,7}$/.test(s) && Number(s) <= 1_000_000 ? Number(s) : null;
}
function amount(value: string): number | null {
  const s = value.replace(/^(JMD|J\$|\$)\s*/i, "").replace(/\s*JMD$/i, "").replace(/,(?=\d{3}(\D|$))/g, "");
  return /^\d{1,10}(\.\d+)?$/.test(s) && Number(s) <= 9_999_999_999 ? Number(Number(s).toFixed(2)) : null;
}

export function cleanRow(rowNo: number, cells: Record<string, Cell>): CleanRow {
  const raw: Record<string, Cell> = {};
  const data: Record<string, string | number> = {};
  let problem: string | null = null;
  const bad = (p: string) => { problem ??= p; };
  for (const field of STOCK_LIST_FIELDS) {
    if (field in cells) raw[field] = cells[field];
    const value = text(cells[field]);
    if (!value) {
      if (field === "name") bad("Name is empty");
      if (field === "count") bad("Count is empty");
      continue; // An empty cell never wipes what the part already has.
    }
    const max = MAX[field];
    if (max && value.length > max) { bad(`${LABEL[field]} is longer than ${max} letters`); continue; }
    switch (field) {
      case "partNumber": case "sku": case "barcode":
        if (DATES.some((d) => d.test(value))) bad(`${LABEL[field]} looks like a date`);
        else if (/^\d(\.\d+)?E\+\d+$/i.test(value)) bad(`${LABEL[field]} was changed by Excel`);
        else data[field] = value;
        break;
      case "price": case "cost": {
        const n = amount(value);
        if (n !== null) data[field] = n;
        else bad(/^\(?-|^\(/.test(value) ? `${LABEL[field]} is below 0` : `${LABEL[field]} isn't a number`);
        break;
      }
      case "count": case "lowStockAt": {
        const n = whole(value);
        if (n !== null) data[field] = n;
        else bad(/^-/.test(value) ? `${LABEL[field]} is below 0` : `${LABEL[field]} isn't a whole number`);
        break;
      }
      case "condition": case "partType": {
        const v = value.toLowerCase();
        const allowed = field === "condition" ? ["new", "used", "rebuilt"] : ["genuine", "aftermarket"];
        if (allowed.includes(v)) data[field] = v;
        else bad(field === "condition" ? "Condition must be New, Used or Rebuilt" : "Type must be Genuine or Aftermarket");
        break;
      }
      default: data[field] = value;
    }
  }
  return { rowNo, raw, data, problem };
}
