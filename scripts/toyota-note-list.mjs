/**
 * Toyota's own list of which maintenance note is for which car, turned into the table the server reads
 * (supabase/functions/_fleet-server/toyota_note_list.ts). The notes print no model code, so this list is the only
 * place the maker says it. Run again when Toyota adds notes:
 *   node scripts/toyota-note-list.mjs            (downloads the list)
 *   node scripts/toyota-note-list.mjs data.csv   (reads a saved copy)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SOURCE = 'https://toyota.jp/maintenance_note/csv/data.csv';
const OUT = fileURLToPath(new URL('../supabase/functions/_fleet-server/toyota_note_list.ts', import.meta.url));

function csvRows(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}

let text;
if (process.argv[2]) text = readFileSync(process.argv[2], 'utf8');
else {
  const answer = await fetch(SOURCE);
  if (!answer.ok) throw new Error(`Toyota's list did not download (${answer.status}).`);
  text = await answer.text();
}
const [head, ...rows] = csvRows(text.replace(/^\uFEFF/, ''));
const at = (name) => {
  const index = head.indexOf(name);
  if (index < 0) throw new Error(`Toyota's list has no "${name}" column any more.`);
  return index;
};
const CODE = at('車台型式'), FILE = at('ファイル'), FIRST = at('L/O');

/** file key → code → first build month (YYYYMM, 0 when the list gives none) */
const notes = new Map();
for (const row of rows) {
  const key = /^maintenancelist_(\d{4}.*)\.pdf$/i.exec(String(row[FILE] ?? '').trim())?.[1]?.toLowerCase();
  const code = String(row[CODE] ?? '').trim().toUpperCase();
  if (!key || !code) continue;
  const month = /^(\d{4})\/(\d{1,2})$/.exec(String(row[FIRST] ?? '').trim());
  const first = month ? Number(month[1]) * 100 + Number(month[2]) : 0;
  const codes = notes.get(key) ?? new Map();
  codes.set(code, codes.has(code) ? Math.min(codes.get(code), first) : first);
  notes.set(key, codes);
}
if (notes.size < 300) throw new Error(`Only ${notes.size} notes were read: the list has changed shape.`);

const stamp = (key) => 200000 + Number(key.slice(0, 4));
const use = (key) => key.split('_').pop();
const lines = [...notes].sort(([a], [b]) => a.localeCompare(b)).map(([key, codes]) => {
  const cars = [...codes].sort(([a], [b]) => a.localeCompare(b)).map(([code, first]) => {
    // The next note for the same code and the same use takes over from its own month.
    const later = [...notes].filter(([other, has]) => use(other) === use(key) && stamp(other) > stamp(key) && has.has(code)).map(([other]) => stamp(other));
    return `${code}:${first || ''}-${later.length ? Math.min(...later) : ''}`;
  });
  return `  ${JSON.stringify(key)}: ${JSON.stringify(cars.join(' '))},`;
});
writeFileSync(OUT, `// Made by scripts/toyota-note-list.mjs from ${SOURCE}. Do not edit by hand.
// Note file → "model code:first build month-month the next note takes over" (YYYYMM, blank = not limited).
export const TOYOTA_NOTE_LIST: Record<string, string> = {
${lines.join('\n')}
};
`);
console.log(`${notes.size} notes written.`);
