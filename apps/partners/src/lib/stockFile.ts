import Papa from 'papaparse';
import * as XLSX from 'xlsx';

export const FIELDS = [
  { key: 'name', label: 'Name', need: true, like: /^(item |part |product )?(name|description|desc|item|part|product|details)$|item description|product name|part name/i },
  { key: 'brand', label: 'Brand', like: /brand|^make$|maker|manufacturer|^mfr/i },
  { key: 'partNumber', label: 'Part number', like: /part ?(no|num|#)|part number|oem|^p\/?n$|mpn/i },
  { key: 'condition', label: 'Condition', like: /condition|^cond/i },
  { key: 'price', label: 'Price', like: /^(sell|sale|selling|retail|unit)? ?price|^price|retail/i },
  { key: 'count', label: 'Count', need: true, like: /count|qty|quantity|on hand|in stock|^stock$|balance/i },
  { key: 'sku', label: 'SKU', like: /sku|^(item |stock )?code$|item (no|number)/i },
  { key: 'barcode', label: 'Barcode', like: /bar ?code|upc|ean|gtin/i },
  { key: 'lowStockAt', label: 'Low-stock level', like: /low|re-?order|minimum|^min/i },
  { key: 'shelfSpot', label: 'Shelf spot', like: /shelf|bin|aisle|location|spot/i },
  { key: 'partType', label: 'Genuine or aftermarket', like: /genuine|aftermarket|^type$|part type/i },
  { key: 'cost', label: 'Cost', like: /cost|buy(ing)? price|purchase price/i },
] as const;
export type FieldKey = (typeof FIELDS)[number]['key'];
/** Our field → the file's column number. */
export type ColumnMap = Partial<Record<FieldKey, number>>;
export type StockFile = { fileName: string; fingerprint: string; headers: string[]; rows: { line: number; cells: string[] }[] };
export const MAX_ROWS = 5000;

export function guessColumns(headers: string[]): ColumnMap {
  const map: ColumnMap = {}; const used = new Set<number>();
  // An exact label (our template) wins before a likeness.
  for (const f of FIELDS) { const i = headers.findIndex((h, n) => !used.has(n) && h.trim().toLowerCase() === f.label.toLowerCase()); if (i >= 0) { map[f.key] = i; used.add(i); } }
  // Cost before price: "Cost price" is a cost.
  for (const f of [...FIELDS].sort((a, b) => Number(b.key === 'cost') - Number(a.key === 'cost'))) { if (map[f.key] !== undefined) continue; const i = headers.findIndex((h, n) => !used.has(n) && f.like.test(h.trim())); if (i >= 0) { map[f.key] = i; used.add(i); } }
  return map;
}
const pad = (n: number) => String(n).padStart(2, '0');
/** The cell as the store typed it: long barcodes stay whole, and a date Excel made is sent as a date so the check can say so. */
function cellText(c: XLSX.CellObject | undefined): string {
  if (!c || c.v === undefined || c.v === null || c.t === 'e') return '';
  if (c.v instanceof Date) return `${c.v.getFullYear()}-${pad(c.v.getMonth() + 1)}-${pad(c.v.getDate())}`;
  if (c.t === 'n' && typeof c.z === 'string' && /^0{2,}$/.test(c.z) && c.w) return c.w;
  return String(c.v).trim();
}
function excelRows(data: ArrayBuffer): string[][] {
  const book = XLSX.read(data, { cellDates: true, cellNF: true, dense: false }); const sheet = book.Sheets[book.SheetNames[0]]; if (!sheet?.['!ref']) return [];
  const r = XLSX.utils.decode_range(sheet['!ref']); const lastRow = Math.min(r.e.r, 60000); const lastCol = Math.min(r.e.c, 99);
  return Array.from({ length: lastRow + 1 }, (_, y) => Array.from({ length: lastCol + 1 }, (_, x) => cellText(sheet[XLSX.utils.encode_cell({ r: y, c: x })])));
}
export class FileProblem extends Error {}
export async function readStockFile(file: File): Promise<StockFile> {
  if (!/\.(csv|xlsx|xls)$/i.test(file.name)) throw new FileProblem('Choose a CSV or Excel file.');
  if (file.size > 20 * 1024 * 1024) throw new FileProblem('This file is too big. Choose one under 20 MB.');
  const data = await file.arrayBuffer(); let table: string[][];
  try {
    if (/\.csv$/i.test(file.name)) {
      let text = new TextDecoder('utf-8').decode(data); if (text.includes('\uFFFD')) text = new TextDecoder('windows-1252').decode(data);
      table = Papa.parse<string[]>(text.replace(/^\uFEFF/, ''), { skipEmptyLines: false }).data;
    } else table = excelRows(data);
  } catch { throw new FileProblem("We couldn't read this file. Save it again and retry."); }
  const full = (r: string[]) => r.some((c) => String(c ?? '').trim());
  const top = table.findIndex(full); if (top < 0) throw new FileProblem('This file is empty.');
  const width = Math.max(...table.slice(top, top + 50).map((r) => r.length)); const headers = Array.from({ length: width }, (_, i) => String(table[top][i] ?? '').trim());
  const rows = table.slice(top + 1).map((r, i) => ({ line: top + 2 + i, cells: headers.map((_, c) => String(r[c] ?? '').trim().slice(0, 1000)) })).filter((r) => full(r.cells));
  if (!rows.length) throw new FileProblem('This file has no rows under its headings.');
  if (rows.length > MAX_ROWS) throw new FileProblem(`This file has ${rows.length.toLocaleString('en-US')} rows. Split it into files of 5,000 or fewer.`);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return { fileName: file.name.slice(0, 255), fingerprint: [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join(''), headers, rows };
}
export function saveCsv(name: string, table: string[][]) {
  const url = URL.createObjectURL(new Blob(['\uFEFF' + Papa.unparse(table)], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export const template = () => saveCsv('roam-stock-list.csv', [FIELDS.map((f) => f.label)]);
