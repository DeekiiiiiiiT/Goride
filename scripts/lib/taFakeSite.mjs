/**
 * A made-up Transport Authority website: pages and PDF notices laid out like the real ones, with invented routes.
 * For the checks only (docs/plans/transport-authority-updates.md §10). The real pages are never kept in this repo, and a test copy never calls the real site.
 */
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
/** rows: [parish, from, to, value] */
export function pageHtml(rows) {
  let out = '<html><body><h1>Routes</h1>', area = '';
  for (const [a, from, to, value] of rows) {
    if (a !== area) { out += `<h3 class="parish">${esc(a)}</h3>`; area = a; }
    out += `<div class="table-row">\n <div class="column locationOrigin">${esc(from)}</div>\n <div class="column locationDestination">${esc(to)}</div>\n <div class="column">${esc(value)}</div>\n</div>`;
  }
  return `${out}</body></html>`;
}
/** notices: { title, path, day: "July 01, 2026" } */
export const listHtml = (notices) => `<html><body>${notices.map((n) => `<div class="doc-container"><a href="${esc(n.path || '/media/')}"><h3>${esc(n.title)}</h3><span>${esc(n.day || '')}</span></a></div>`).join('')}</body></html>`;

/** pages: lists of [x, y, text]. A plain PDF, letters 10 points high. */
export function makePdf(pages) {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] >>`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'];
  pages.forEach((items, i) => {
    const text = items.map(([x, y, s]) => `BT /F1 10 Tf 1 0 0 1 ${x} ${y} Tm (${String(s).replace(/[\\()]/g, '\\$&')}) Tj ET`).join('\n');
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`, `<< /Length ${text.length} >>\nstream\n${text}\nendstream`);
  });
  let out = '%PDF-1.4\n';
  const at = objects.map((o, i) => { const here = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return here; }), xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Uint8Array.from(out, (c) => c.charCodeAt(0));
}
const FOOT = [[82, 92, 'N.B. Children, students (in uniform), physically disabled and senior citizens pay HALF'], [230, 77, '(1/2) the fare quoted above.'], [101, 54, 'Route Taxi Fares'], [245, 54, 'Effective'], [461, 54, 'Page'], [489, 54, '3']];
export const fareOf = (km, base, per) => Math.round((base + km * per) / 10) * 10;
/**
 * The main notice: two dates side by side, headings three lines deep on every page, a long name's second line under its fare.
 * rows: [parish, from, to, km, first fare?, second fare?]. A name is [line one, line two] when it is long.
 */
export function mainNotice(rows, o = {}) {
  const { kind = 'Route Taxi', dates = [['June', 2, 2026, 122, 7.56], ['July', 1, 2026, 132, 8.64]], perPage = 20 } = o;
  const pages = [[[72, 740, `NOTICE OF FARE INCREASE - ${kind.toUpperCase()}`], ...dates.map(([m, d, y], i) => [72, 700 - i * 14, `The new fares are effective ${m} ${d}, ${y}.`]), [72, 640, 'Fares are rounded to the nearest $10.'], ...dates.map(([m, , y, base, per], i) => [72, 620 - i * 14, `${m} ${y} $${base.toFixed(2)} $${per.toFixed(2)}`])]];
  let area = null;
  for (let at = 0; at < rows.length; at += perPage) {
    const page = [...FOOT, [78, 722, 'Origin'], [205, 722, 'Destination'], [340, 722, 'Distance'], [349, 710, '(km)'], [401, 722, 'Fare'], [397, 710, '(2023)'], ...dates.flatMap(([m, , y], i) => [[452 + i * 50, 722, 'New'], [451 + i * 50, 710, 'Fare'], [449 + i * 50, 697, `(${m}`], [449 + i * 50, 684, `${y})`]])];
    let y = 667;
    if (rows[at][0] !== area) page.push([72, 746, area = rows[at][0]]);
    for (const [a, from, to, km, ...fares] of rows.slice(at, at + perPage)) {
      if (a !== area) { page.push([72, y, area = a]); y -= 20; }
      const [f, f2] = [from].flat(), [t, t2] = [to].flat();
      page.push([78, y, f.toUpperCase()], [205, y, t.toUpperCase()], [350, y, String(km)], [394, y, '$'], [402, y, '100.00']);
      dates.forEach(([, , , base, per], i) => page.push([443 + i * 52, y, '$'], [451 + i * 52, y, `${fares[i] ?? fareOf(km, base, per)}.00`]));
      if (f2) page.push([78, y - 12, f2.toUpperCase()]);
      if (t2) page.push([205, y - 12, t2.toUpperCase()]);
      y -= f2 || t2 ? 27 : 15.5;
    }
    pages.push(page);
  }
  return makePdf(pages);
}
/** A parish's own notice: "ORGIN", one fare in pieces, and a place name printed 9 points above its own fare. */
export function parishNotice(parish, rows, o = {}) {
  const { month = 'July', date = 1, year = 2026 } = o, [one, two] = [parish].flat(), page = [[72, 760, 'NOTICE OF FARE INCREASE - ROUTE TAXI'], [72, 740, `Fares take effect on ${month} ${date}, ${year}.`], ...FOOT, [77, 690, 'ORGIN'], [256, 690, 'DESTINATION'], [390, 690, 'DISTANCE'], [467, 690, 'NEW FARE']];
  page.push([77, 660, one.toUpperCase()]);
  if (two) page.push([77, 646, two.toUpperCase()]);
  let y = 610;
  for (const [from, to, km, fare] of rows) {
    const [f, f2] = [from].flat(), money = `${fare}`;
    page.push([256, y + 9, to.toUpperCase()], [402, y, String(km)], [467, y, `$${money[0]}`], [478.2, y, money.slice(1)], [478.2 + 5.56 * (money.length - 1), y, '.00']);
    if (f2) page.push([77, y + 12, f.toUpperCase()], [77, y, f2.toUpperCase()]); else page.push([77, y, f.toUpperCase()]);
    y -= 26;
  }
  return makePdf([page]);
}
