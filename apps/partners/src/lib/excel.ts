import * as XLSX from 'xlsx';
import { conditionName, partTypeName } from './format';
import { FIELDS, type FieldKey } from './stockFile';
import type { Item, Move } from './types';

/** Words are saved as text: a barcode keeps its first 0 and "=…" is never run as a formula. */
type Cell = string | number | null | undefined | { n: number; as: string };
function sheetOf(rows: Cell[][], widths: number[]): XLSX.WorkSheet {
  const sheet: XLSX.WorkSheet = {};
  rows.forEach((row, r) => row.forEach((v, c) => {
    if (v === null || v === undefined || v === '') return;
    sheet[XLSX.utils.encode_cell({ r, c })] = typeof v === 'string' ? { t: 's', v, z: '@' } : typeof v === 'number' ? { t: 'n', v } : { t: 'n', v: v.n, z: v.as };
  }));
  sheet['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length - 1, c: rows[0].length - 1 } });
  sheet['!cols'] = widths.map((wch) => ({ wch }));
  return sheet;
}
const file = (name: string, rows: Cell[][], widths: number[]) => { const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, sheetOf(rows, widths), name); return XLSX.write(book, { type: 'array', bookType: 'xlsx', compression: true }) as ArrayBuffer; };

/** The upload's own columns, so the file loads straight back in. Several shops: one more column says which. */
export function stockFile(items: Item[], shopName: ((id: string) => string) | null): ArrayBuffer {
  const of: Record<FieldKey, (i: Item) => Cell> = {
    name: (i) => i.name, brand: (i) => i.brand, partNumber: (i) => i.partNumber, condition: (i) => conditionName[i.condition], price: (i) => i.price, count: (i) => i.onHand, sku: (i) => i.sku,
    barcode: (i) => i.barcode, lowStockAt: (i) => i.lowStockAt, shelfSpot: (i) => i.shelfSpot, partType: (i) => (i.partType ? partTypeName[i.partType] : null), cost: (i) => i.cost,
  };
  return file('Stock', [[...FIELDS.map((f) => f.label), ...(shopName ? ['Shop'] : [])], ...items.map((i) => [...FIELDS.map((f) => of[f.key](i)), ...(shopName ? [shopName(i.shopId)] : [])])], [32, 16, 18, 10, 10, 8, 14, 16, 14, 12, 20, 10, 20]);
}

const WORD: Record<Move['kind'], string> = { sold: 'Sold', received: 'Received', returned: 'Returned', transfer_out: 'Moved out', transfer_in: 'Moved in', correction: 'Corrected', faulty_out: 'Faulty taken out', faulty_fixed: 'Fixed', undo: 'Undo' };
/** Excel counts days from 1900. Jamaica is always 5 hours behind world time. */
const excelTime = (v: string) => (Date.parse(v) - 5 * 3600000) / 86400000 + 25569;
export function movesFile(moves: Move[], shopName: (id: string | null) => string): ArrayBuffer {
  const day = (v: string): Cell => ({ n: Math.floor(excelTime(v)), as: 'd mmm yyyy' });
  const rows = moves.map((m): Cell[] => {
    const priced = m.price !== null && (m.kind === 'sold' || m.kind === 'returned');
    return [day(m.at), { n: excelTime(m.at) % 1, as: 'h:mm am/pm' }, WORD[m.kind] + (m.bucket === 'faulty' && m.kind === 'returned' ? ' (faulty)' : ''), m.item.name, m.item.partNumber, m.item.sku, m.qty,
      // Money that came in is above 0, money given back is below it.
      // An undone move has no total, so the column adds up to the Sales page.
      priced ? m.price : null, priced && !m.undoneAt ? Math.round(-m.qty * m.price! * 100) / 100 : null, m.cost, shopName(m.shopId), m.otherShopId ? shopName(m.otherShopId) : null, m.who, m.reason, m.note, m.undoneAt ? day(m.undoneAt) : null, m.supplier?.name];
  });
  return file('Moves', [['Date', 'Time', 'Move', 'Part', 'Part number', 'SKU', 'Quantity', 'Price each', 'Total', 'Cost each', 'Shop', 'To or from shop', 'Person', 'Reason', 'Note', 'Undone', 'Supplier'], ...rows], [13, 10, 16, 32, 18, 14, 9, 11, 12, 11, 20, 20, 18, 20, 28, 13, 24]);
}
export function saveFile(name: string, data: ArrayBuffer) {
  const url = URL.createObjectURL(new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
}
