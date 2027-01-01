/**
 * The papers of a rental as PDFs: the signed agreement, the final bill and a receipt (docs/plans/fleet-rental.md S6, S7, S8).
 * Money is whole cents. The licence number is only ever its last 3.
 */
import { C, Doc, money } from "./reports_render.ts";

const M = 40, WIDE = 595.28 - 2 * M;

export type PaperRow = { label: string; amountMinor?: number; value?: string; bold?: boolean };
export type Signature = { name: string; at?: string | null; png: Uint8Array | null };

export const jmDay = (at: string | Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Jamaica" }).format(new Date(at));
export const jmTime = (at: string | Date) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "America/Jamaica", weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true })
    .format(new Date(at)).replace(/ (am|pm)$/, (s) => s.toUpperCase());
const cash = (minor: number) => money(minor / 100, minor % 100 !== 0);

async function paper(company: string, heading: string, title: string, day: string): Promise<Doc> {
  const d = new Doc({ fleetName: company, heading, title, period: { from: day, to: day }, status: { state: "checked", openWeeks: [], weeks: 0 }, madeOn: jmDay(new Date()) } as never);
  await d.init();
  return d;
}

function rows(d: Doc, list: PaperRow[]) {
  for (const r of list) {
    d.need(20);
    d.text(r.label, M, d.y - 12, r.bold ? 11 : 10, r.bold);
    d.right(r.value ?? cash(r.amountMinor ?? 0), M + WIDE, d.y - 12, r.bold ? 11 : 10, r.bold);
    d.y -= 20;
    d.page.drawLine({ start: { x: M, y: d.y }, end: { x: M + WIDE, y: d.y }, thickness: r.bold ? 0.9 : 0.4, color: C.line });
  }
  d.y -= 10;
}

/** Long text, broken where the page ends. A word longer than the line is cut into pieces. */
export function paragraphs(d: Doc, all: string, size = 10) {
  const line = size * 1.45;
  const put = (s: string) => {
    d.need(line);
    d.text(s, M, d.y - size, size);
    d.y -= line;
  };
  const wide = (s: string) => d.font.widthOfTextAtSize(s.replace(/[^\x20-\x7E -ÿ]/g, "n"), size);
  for (const p of all.replace(/\r/g, "").split("\n")) {
    if (!p.trim()) {
      d.y -= line * 0.6;
      continue;
    }
    let now = "";
    for (let word of p.replace(/\t/g, " ").split(" ")) {
      while (wide(word) > WIDE) {
        let n = word.length - 1;
        while (n > 1 && wide(word.slice(0, n)) > WIDE) n--;
        if (now) put(now);
        now = "";
        put(word.slice(0, n));
        word = word.slice(n);
      }
      const next = now ? `${now} ${word}` : word;
      if (wide(next) > WIDE) {
        put(now);
        now = word;
      } else now = next;
    }
    if (now) put(now);
  }
}

export async function agreementPdf(a: { company: string; number: number; text: string; at: string; undoneAt?: string | null; mark?: string | null; signatures: Signature[] }): Promise<Uint8Array> {
  const d = await paper(a.company, "Rental agreement", `R-${a.number}`, jmDay(a.at));
  if (a.undoneAt) {
    d.text("UNDONE: the car was not handed over under this agreement.", M, d.y - 12, 10, true, C.red);
    d.y -= 24;
  }
  paragraphs(d, a.text);
  d.y -= 10;
  for (const s of a.signatures) {
    d.need(92);
    if (s.png) {
      const pic = await d.doc.embedPng(s.png);
      const k = Math.min(200 / pic.width, 54 / pic.height, 1);
      d.page.drawImage(pic, { x: M, y: d.y - 58, width: pic.width * k, height: pic.height * k });
    }
    d.page.drawLine({ start: { x: M, y: d.y - 62 }, end: { x: M + 230, y: d.y - 62 }, thickness: 0.8, color: C.muted });
    d.text(s.name, M, d.y - 74, 9.5, true);
    d.text(`Signed ${jmTime(s.at ?? a.at)}`, M, d.y - 85, 8, false, C.muted);
    d.y -= 96;
  }
  if (a.mark) d.text(`Check mark ${a.mark.slice(0, 32)}`, M, d.y - 8, 7, false, C.muted);
  return await d.finish();
}

export async function billPdf(b: { company: string; number: number; day: string; facts: PaperRow[]; lines: PaperRow[]; after: PaperRow[]; closed: boolean }): Promise<Uint8Array> {
  const d = await paper(b.company, b.closed ? "Final bill" : "Bill so far", `R-${b.number}`, b.day);
  rows(d, b.facts);
  rows(d, b.lines);
  rows(d, b.after);
  return await d.finish();
}

export async function receiptPdf(r: { company: string; phone?: string | null; number: number; receipt: number; day: string; rows: PaperRow[]; undone: boolean }): Promise<Uint8Array> {
  const d = await paper(r.company, `Receipt ${r.receipt}`, `R-${r.number}`, r.day);
  if (r.undone) {
    d.text("UNDONE: this payment was taken back.", M, d.y - 12, 10, true, C.red);
    d.y -= 24;
  }
  rows(d, r.rows);
  if (r.phone) d.text(`Questions? Call ${r.phone}`, M, d.y - 10, 9, false, C.muted);
  return await d.finish();
}
