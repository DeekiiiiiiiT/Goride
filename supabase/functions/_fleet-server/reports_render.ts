/**
 * Roam Fleet Reports — the PDF and CSV files (Stitch Screen 15, docs/reports-dashboard-review.md).
 * Built from the same numbers the screen shows (finance-core reportModel), so a download,
 * an emailed report and the page always agree.
 */
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "npm:@cantoo/pdf-lib@2.11.1";
import {
  carRows,
  carTotals,
  changePct,
  driverRows,
  driverTotals,
  fuelCarRows,
  fuelTotals,
  maintenanceCarRows,
  moneyInParts,
  moneyOutLines,
  moneyOutParts,
  tollCarRows,
  type ReportBusiness,
  type ReportBusinessSlice,
  type ReportOpsPair,
  type ReportTrendPoint,
} from "../../../packages/finance-core/src/reportModel.ts";
import { type ProfitWords, profitWords } from "../../../packages/finance-core/src/profitWords.ts";
import { dayLabel, rangeLabel, type ReportPeriod } from "../../../packages/finance-core/src/reportPeriods.ts";

export const REPORT_TABS = ["business", "cars", "drivers", "fuel", "tolls", "maintenance", "year"] as const;
export type ReportTab = (typeof REPORT_TABS)[number];

export const TAB_TITLES: Record<ReportTab, string> = {
  business: "Business",
  cars: "Cars",
  drivers: "Drivers",
  fuel: "Fuel",
  tolls: "Tolls",
  maintenance: "Maintenance",
  year: "Year end",
};

export type ReportYear = {
  year: string;
  from: string;
  to: string;
  running: boolean;
  total: ReportBusinessSlice & { categories: Array<{ kind: string; category: string; amount: number }> };
  months: Array<ReportTrendPoint & { running: boolean }>;
};

export type ReportBundle = {
  fleetName: string;
  period: ReportPeriod;
  title: string;
  compareTitle: string;
  madeOn: string;
  status: { state: "checked" | "draft" | "in_progress" | "empty"; openWeeks: string[]; weeks: number };
  tabs: ReportTab[];
  business: (ReportBusiness & { status: unknown }) | null;
  ops: ReportOpsPair | null;
  /** ops with each car's fuel set to its share of the business fuel cost (Cars tab). */
  carOps?: ReportOpsPair | null;
  year: ReportYear | null;
  /** What this company's plan counts. Missing = everything. */
  plan?: { profit: ProfitWords; has: (feature: string) => boolean };
};
const planOf = (b: ReportBundle) => b.plan ?? { profit: profitWords(() => true), has: () => true };
const notCounted = (w: ProfitWords) => `Not counted here: ${w.notCounted.join(", ")}.`;

// ── Words and numbers ───────────────────────────────────────────────────

export function money(v: number, cents = false): string {
  const x = Number(v) || 0;
  const body = Math.abs(x).toLocaleString("en-US", {
    minimumFractionDigits: cents ? 2 : 0,
    maximumFractionDigits: cents ? 2 : 0,
  });
  return `${x < 0 ? "-" : ""}J$${body}`;
}

function change(cur: number, prev: number): string {
  const c = changePct(cur, prev);
  if (c === null) return "";
  return `${c > 0 ? "+" : ""}${c}%`;
}

/** Year-end statement lines: money in, each cost, profit. */
export function yearStatement(y: ReportYear, words: ProfitWords = profitWords(() => true)): Array<{ label: string; amount: number; bold?: boolean; section?: boolean }> {
  const t = y.total;
  const lines: Array<{ label: string; amount: number; bold?: boolean; section?: boolean }> = [];
  lines.push({ label: "Money in", amount: 0, section: true });
  for (const p of moneyInParts(t)) lines.push({ label: p.name, amount: p.amount });
  lines.push({ label: "Total money in", amount: t.moneyIn.total, bold: true });
  lines.push({ label: "Money out", amount: 0, section: true });
  for (const l of moneyOutLines(t)) lines.push({ label: l.name, amount: l.amount });
  lines.push({ label: "Total money out", amount: t.moneyOut.total, bold: true });
  if (words.show) lines.push({ label: words.name, amount: t.profit.fleetProfit, bold: true });
  return lines;
}

// ── CSV ─────────────────────────────────────────────────────────────────

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  const safe = /^[=+\-@]/.test(s) && !/^[+-]?\d+(\.\d+)?%?$/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildReportCsv(b: ReportBundle): string {
  const rows: unknown[][] = [];
  const add = (...r: unknown[]) => rows.push(r);
  add("Roam Fleet report", b.fleetName);
  add("Period", b.title, b.period.from, b.period.to);
  add("Status", b.status.state === "draft" ? `DRAFT - ${b.status.openWeeks.length} week(s) not closed` : b.status.state);
  const { profit: w, has } = planOf(b);
  const pay = has("driver_pay");
  const only = (on: boolean, ...cells: unknown[]) => (on ? cells : []);
  if (!w.show) add("Not counted here", w.notCounted.join(", "));
  add();
  const ops = b.ops;
  for (const tab of b.tabs) {
    add(TAB_TITLES[tab].toUpperCase());
    if (tab === "business" && b.business) {
      const cur = b.business.current;
      const prev = b.business.compare;
      add("Item", "This period", "Period before", "Change");
      add("Money in", cur.moneyIn.total, prev.moneyIn.total, change(cur.moneyIn.total, prev.moneyIn.total));
      add("Money out", cur.moneyOut.total, prev.moneyOut.total, change(cur.moneyOut.total, prev.moneyOut.total));
      if (w.show) add(w.name, cur.profit.fleetProfit, prev.profit.fleetProfit, change(cur.profit.fleetProfit, prev.profit.fleetProfit));
      if (pay) add("Driver pay", cur.moneyOut.driverPay ?? cur.profit.driverPay, prev.moneyOut.driverPay ?? prev.profit.driverPay);
      if (pay) add("Cash still with drivers", cur.driverCash.stillHeld, prev.driverCash.stillHeld);
      add();
      add("Money in by source", "Amount");
      for (const p of moneyInParts(cur)) add(p.name, p.amount);
      add("Money out by type", "Amount");
      for (const p of moneyOutParts(cur)) add(p.name, p.amount);
      add(w.show ? `${w.name} trend` : "Money trend", "From", "To", "Money in", "Money out", ...only(w.show, w.name));
      for (const t of b.business.trend) add(t.label, t.from, t.to, t.moneyIn, t.moneyOut, ...only(w.show, t.profit));
    } else if (tab === "cars" && (b.carOps || ops)) {
      const ops = b.carOps || b.ops!;
      add("Plate", "Car", "Driver", "Trips", "Money in", ...only(has("fuel"), "Fuel"), ...only(has("tolls"), "Tolls"), ...only(has("maintenance"), "Maintenance"), "Costs", ...only(w.show, "Profit"), "Km", "Cost per km", "Days off the road");
      for (const r of carRows(ops)) {
        add(r.plate, r.name, r.driverName || "", r.trips, r.moneyIn, ...only(has("fuel"), r.fuel), ...only(has("tolls"), r.tolls), ...only(has("maintenance"), r.maintenance), r.costs, ...only(w.show, r.profit), r.km, r.costPerKm ?? "", r.offRoadDays);
      }
    } else if (tab === "drivers" && ops) {
      add("Driver", "Car", "Trips", "Money brought in", ...only(pay, "Drivers' share"), ...only(has("fuel"), "Fuel"), ...only(has("tolls"), "Tolls"), ...only(pay, "Cash handed in", "Still owed"));
      for (const d of driverRows(ops)) {
        add(d.name, d.plate || "", d.trips, d.moneyIn, ...only(pay, d.driverShare), ...only(has("fuel"), d.fuel), ...only(has("tolls"), d.tolls), ...only(pay, d.cashHandedIn, d.stillOwed));
      }
    } else if (tab === "fuel" && ops) {
      const t = fuelTotals(ops.current);
      add("Fuel logged", t.spend);
      add("Litres", t.litres);
      add("Gas card", t.gasCard);
      add("Cash", t.cash);
      add("Paid by driver", t.driverPaid);
      add("Plate", "Car", "Litres", "Spend", "Km", "Km per litre", "Fuel cost per km");
      for (const r of fuelCarRows(ops.current)) add(r.plate, r.name, r.litres, r.spend, r.km, r.kmPerLitre ?? "", r.costPerKm ?? "");
    } else if (tab === "tolls" && ops) {
      add("Toll passes", ops.current.tolls.passes);
      add("Tolls paid", ops.current.tolls.paid);
      add("Refunded", ops.current.tolls.refunded);
      add("Plate", "Car", "Passes", "Paid", "Refunded");
      for (const r of tollCarRows(ops.current)) add(r.plate, r.name, r.passes, r.paid, r.refunded);
    } else if (tab === "maintenance" && ops) {
      const m = ops.current.maintenance;
      add("Maintenance spend", m.spend);
      add("Jobs done", m.jobsDone);
      add("Days off the road", m.offRoadDays);
      add("Date", "Car", "Work", "Cost");
      for (const j of m.jobs) add(j.date, j.vehicleId, j.title, j.cost);
      add("Coming up", "Car", "Status", "Due");
      for (const d of m.due) add(d.name, d.vehicleId, d.status, d.nextDueDate || "");
    } else if (tab === "year" && b.year) {
      add("Month", "Money in", "Money out", ...only(w.show, w.name));
      for (const m of b.year.months) add(m.label, m.moneyIn, m.moneyOut, ...only(w.show, m.profit));
      add();
      add("Statement", "Amount");
      for (const l of yearStatement(b.year, w)) if (!l.section) add(l.label, l.amount.toFixed(2));
    }
    add();
  }
  return "﻿" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

// ── PDF ─────────────────────────────────────────────────────────────────

const W = 595.28;
const H = 841.89;
const M = 40;

export const C = {
  text: rgb(0.06, 0.09, 0.16),
  muted: rgb(0.39, 0.45, 0.55),
  line: rgb(0.89, 0.91, 0.94),
  wash: rgb(0.97, 0.98, 0.99),
  indigo: rgb(0.31, 0.27, 0.9),
  green: rgb(0.02, 0.59, 0.41),
  red: rgb(0.86, 0.15, 0.15),
  blue: rgb(0.15, 0.39, 0.92),
  amberBg: rgb(1, 0.98, 0.92),
  amber: rgb(0.71, 0.33, 0.04),
  black: rgb(0.06, 0.06, 0.08),
  white: rgb(1, 1, 1),
};

/** Standard PDF fonts only know Western characters; swap the rest. */
function safe(s: string): string {
  return String(s ?? "")
    .replace(/[−]/g, "-")
    .replace(/[▲]/g, "+")
    .replace(/[▼]/g, "-")
    .replace(/[^\x20-\x7E -ÿ–—‘’“”•…]/g, "");
}

export class Doc {
  doc!: PDFDocument;
  font!: PDFFont;
  bold!: PDFFont;
  page!: PDFPage;
  y = 0;
  constructor(private b: Pick<ReportBundle, "fleetName" | "period" | "title" | "status" | "madeOn"> & { heading?: string }) {}

  async init() {
    this.doc = await PDFDocument.create();
    this.font = await this.doc.embedFont(StandardFonts.Helvetica);
    this.bold = await this.doc.embedFont(StandardFonts.HelveticaBold);
    this.newPage();
  }

  newPage() {
    this.page = this.doc.addPage([W, H]);
    this.y = H - M;
    const p = this.page;
    p.drawRectangle({ x: M, y: this.y - 30, width: 30, height: 30, color: C.black });
    p.drawText("RF", { x: M + 7, y: this.y - 20, size: 11, font: this.bold, color: C.white });
    p.drawText("Roam Fleet", { x: M + 40, y: this.y - 10, size: 8, font: this.font, color: C.muted });
    p.drawText(safe(this.b.fleetName), { x: M + 40, y: this.y - 26, size: 13, font: this.bold, color: C.text });
    const right = safe(`${this.b.heading ?? "Report"} · ${this.b.title}`);
    const range = safe(rangeLabel(this.b.period.from, this.b.period.to));
    p.drawText(right, { x: W - M - this.bold.widthOfTextAtSize(right, 12), y: this.y - 12, size: 12, font: this.bold, color: C.text });
    p.drawText(range, { x: W - M - this.font.widthOfTextAtSize(range, 9), y: this.y - 26, size: 9, font: this.font, color: C.muted });
    this.y -= 42;
    p.drawLine({ start: { x: M, y: this.y }, end: { x: W - M, y: this.y }, thickness: 0.6, color: C.line });
    this.y -= 12;
    if (this.b.status.state === "draft") {
      p.drawRectangle({ x: M, y: this.y - 22, width: W - 2 * M, height: 22, color: C.amberBg, borderColor: rgb(0.99, 0.85, 0.55), borderWidth: 0.6 });
      const weeks = this.b.status.openWeeks;
      const what = weeks.length === 1 ? `1 week not closed yet (week of ${dayLabel(weeks[0])})` : `${weeks.length} weeks not closed yet`;
      p.drawText(safe(`DRAFT · ${what}`), { x: M + 10, y: this.y - 15, size: 9, font: this.bold, color: C.amber });
      this.y -= 32;
    }
  }

  need(h: number) {
    if (this.y - h < M + 24) this.newPage();
  }

  /** The text in lines no wider than `width`, broken between words. */
  wrap(s: string, width: number, size = 9, bold = false): string[] {
    const f = bold ? this.bold : this.font, out: string[] = [];
    for (const word of safe(s).split(" ")) {
      const longer = out.length ? `${out[out.length - 1]} ${word}` : word;
      if (out.length && f.widthOfTextAtSize(longer, size) <= width) out[out.length - 1] = longer;
      else out.push(word);
    }
    return out;
  }

  text(s: string, x: number, y: number, size = 9, bold = false, color = C.text) {
    this.page.drawText(safe(s), { x, y, size, font: bold ? this.bold : this.font, color });
  }

  right(s: string, xRight: number, y: number, size = 9, bold = false, color = C.text) {
    const f = bold ? this.bold : this.font;
    this.page.drawText(safe(s), { x: xRight - f.widthOfTextAtSize(safe(s), size), y, size, font: f, color });
  }

  title(s: string, sub?: string) {
    this.need(40);
    this.y -= 6;
    this.text(s, M, this.y - 14, 14, true);
    this.y -= 20;
    if (sub) {
      this.text(sub, M, this.y - 10, 8.5, false, C.muted);
      this.y -= 14;
    }
    this.y -= 4;
  }

  kpis(items: Array<{ label: string; value: string; sub?: string; color?: ReturnType<typeof rgb> }>) {
    const h = 58;
    this.need(h + 10);
    const gap = 8;
    const w = (W - 2 * M - gap * (items.length - 1)) / items.length;
    items.forEach((it, i) => {
      const x = M + i * (w + gap);
      this.page.drawRectangle({ x, y: this.y - h, width: w, height: h, color: C.white, borderColor: C.line, borderWidth: 0.8 });
      this.text(it.label, x + 10, this.y - 16, 8.5, false, C.muted);
      const wide = this.bold.widthOfTextAtSize(safe(it.value), 14); // a long one is drawn smaller, never into the next box
      this.text(it.value, x + 10, this.y - 34, wide > w - 20 ? (14 * (w - 20)) / wide : 14, true, it.color || C.text);
      if (it.sub) this.text(it.sub, x + 10, this.y - 49, 7.5, false, C.muted);
    });
    this.y -= h + 12;
  }

  table(cols: Array<{ label: string; width: number; align?: "left" | "right" }>, rows: string[][], boldLast = false) {
    const total = cols.reduce((s, c) => s + c.width, 0);
    const scale = (W - 2 * M) / total;
    const xs: number[] = [];
    let x = M;
    for (const c of cols) {
      xs.push(x);
      x += c.width * scale;
    }
    const header = () => {
      this.need(20);
      cols.forEach((c, i) => {
        if (c.align === "right") this.right(c.label, xs[i] + c.width * scale - 4, this.y - 10, 7.5, false, C.muted);
        else this.text(c.label, xs[i] + 4, this.y - 10, 7.5, false, C.muted);
      });
      this.y -= 15;
      this.page.drawLine({ start: { x: M, y: this.y }, end: { x: W - M, y: this.y }, thickness: 0.6, color: C.line });
    };
    header();
    rows.forEach((r, ri) => {
      if (this.y - 18 < M + 24) {
        this.newPage();
        header();
      }
      const isBold = boldLast && ri === rows.length - 1;
      r.forEach((cell, i) => {
        const c = cols[i];
        const maxW = c.width * scale - 8;
        let s = safe(cell);
        const f = isBold ? this.bold : this.font;
        while (s.length > 3 && f.widthOfTextAtSize(s, 8.5) > maxW) s = s.slice(0, -2);
        if (s !== safe(cell)) s = s.slice(0, -1) + "…";
        if (c.align === "right") this.right(s, xs[i] + c.width * scale - 4, this.y - 12, 8.5, isBold);
        else this.text(s, xs[i] + 4, this.y - 12, 8.5, isBold);
      });
      this.y -= 18;
      this.page.drawLine({ start: { x: M, y: this.y }, end: { x: W - M, y: this.y }, thickness: 0.4, color: C.line });
    });
    if (!rows.length) {
      this.text("Nothing in this period.", M + 4, this.y - 12, 8.5, false, C.muted);
      this.y -= 18;
    }
    this.y -= 10;
  }

  /** A simple line chart with labelled points. */
  line(points: Array<{ label: string; value: number }>) {
    const h = 120;
    this.need(h + 30);
    const top = this.y - 10;
    const bottom = top - h + 20;
    const left = M + 20;
    const right = W - M - 20;
    const vals = points.map((p) => p.value);
    const max = Math.max(...vals, 1);
    const min = Math.min(...vals, 0);
    const span = max - min || 1;
    const step = points.length > 1 ? (right - left) / (points.length - 1) : 0;
    const xy = points.map((p, i) => ({ x: left + i * step, y: bottom + ((p.value - min) / span) * (h - 45) }));
    this.page.drawLine({ start: { x: M, y: bottom - 2 }, end: { x: W - M, y: bottom - 2 }, thickness: 0.6, color: C.line });
    for (let i = 1; i < xy.length; i++) {
      this.page.drawLine({ start: xy[i - 1], end: xy[i], thickness: 1.8, color: C.indigo });
    }
    xy.forEach((pt, i) => {
      this.page.drawCircle({ x: pt.x, y: pt.y, size: 2.6, color: C.indigo });
      const label = money(points[i].value);
      this.text(label, pt.x - this.font.widthOfTextAtSize(label, 7) / 2, pt.y + 6, 7, i === xy.length - 1, C.text);
      const ax = points[i].label;
      this.text(ax, pt.x - this.font.widthOfTextAtSize(ax, 7.5) / 2, bottom - 14, 7.5, false, C.muted);
    });
    this.y -= h + 8;
  }

  /** Vertical bars with values on top. */
  bars(points: Array<{ label: string; value: number }>) {
    const h = 130;
    this.need(h + 20);
    const bottom = this.y - h + 16;
    const max = Math.max(...points.map((p) => Math.abs(p.value)), 1);
    const slot = (W - 2 * M) / Math.max(points.length, 1);
    const bw = Math.min(26, slot * 0.6);
    points.forEach((p, i) => {
      const x = M + i * slot + (slot - bw) / 2;
      const bh = Math.max(1, (Math.max(0, p.value) / max) * (h - 44));
      this.page.drawRectangle({ x, y: bottom, width: bw, height: bh, color: C.indigo });
      const v = money(p.value);
      this.text(v, x + bw / 2 - this.font.widthOfTextAtSize(v, 6.5) / 2, bottom + bh + 4, 6.5);
      this.text(p.label, x + bw / 2 - this.font.widthOfTextAtSize(p.label, 7.5) / 2, bottom - 12, 7.5, false, C.muted);
    });
    this.y -= h + 6;
  }

  async finish(): Promise<Uint8Array> {
    const pages = this.doc.getPages();
    pages.forEach((p, i) => {
      const s = safe(`Made by Roam Fleet on ${dayLabel(this.b.madeOn)} ${this.b.madeOn.slice(0, 4)} · Page ${i + 1} of ${pages.length}`);
      p.drawText(s, { x: M, y: M - 14, size: 7.5, font: this.font, color: C.muted });
      const r = safe(this.b.fleetName);
      p.drawText(r, { x: W - M - this.font.widthOfTextAtSize(r, 7.5), y: M - 14, size: 7.5, font: this.font, color: C.muted });
    });
    return await this.doc.save();
  }
}

export async function buildReportPdf(b: ReportBundle): Promise<Uint8Array> {
  const d = new Doc(b);
  await d.init();
  const ops = b.ops;
  const cmp = `vs ${b.compareTitle}`;
  const { profit: w, has } = planOf(b);
  const pay = has("driver_pay");
  /** A column and its cells, left out together when the plan doesn't have them. */
  const only = <T>(on: boolean, ...cells: T[]): T[] => (on ? cells : []);
  for (const tab of b.tabs) {
    if (tab === "business" && b.business) {
      const cur = b.business.current;
      const prev = b.business.compare;
      d.title("Business", `Compared with ${b.compareTitle}.${w.show ? "" : ` ${notCounted(w)}`}`);
      d.kpis([
        { label: "Money in", value: money(cur.moneyIn.total), sub: `${change(cur.moneyIn.total, prev.moneyIn.total)} ${cmp}`.trim() },
        { label: "Money out", value: money(cur.moneyOut.total), sub: `${change(cur.moneyOut.total, prev.moneyOut.total)} ${cmp}`.trim() },
        ...only(w.show, {
          label: w.name,
          value: money(cur.profit.fleetProfit),
          sub: `${w.full ? `${cur.profit.marginPercent ?? 0}% margin ` : ""}${change(cur.profit.fleetProfit, prev.profit.fleetProfit)}`.trim(),
          color: cur.profit.fleetProfit >= 0 ? C.green : C.red,
        }),
        ...only(pay, {
          label: "Cash still with drivers",
          value: money(cur.driverCash.stillHeld),
          sub: cur.driverCash.drivers === 1 ? "1 driver" : `${cur.driverCash.drivers} drivers`,
          color: C.blue,
        }),
      ]);
      if (w.show) {
        d.title(`${w.name} over the last ${b.business.trend.length} periods`);
        d.line(b.business.trend.map((t) => ({ label: t.label, value: t.profit })));
      }
      d.title("Where the money came from");
      const inParts = moneyInParts(cur);
      d.table(
        [{ label: "Source", width: 3 }, { label: "Amount", width: 1.4, align: "right" }],
        [...inParts.map((p) => [p.name, money(p.amount)]), ["Total", money(cur.moneyIn.total)]],
        true,
      );
      d.title("Where the money went");
      d.table(
        [{ label: "Type", width: 3 }, { label: "Amount", width: 1.4, align: "right" }],
        [...moneyOutParts(cur).map((p) => [p.name, money(p.amount)]), ["Total", money(cur.moneyOut.total)]],
        true,
      );
      if (w.show) d.title("Who earned the profit");
      if (w.show) d.table(
        [{ label: "", width: 3 }, { label: "Amount", width: 1.4, align: "right" }],
        [["Fleet", money(cur.profit.fleetProfit)], ["Drivers", money(cur.profit.driverPay)]],
      );
    } else if (tab === "cars" && (b.carOps || ops)) {
      const ops = b.carOps || b.ops!;
      const t = carTotals(ops.current);
      const pt = carTotals(ops.compare);
      d.title("Cars", !w.show ? notCounted(w) : "Profit here is money in minus the car's own fuel, tolls and maintenance (before driver pay and fixed costs).");
      d.kpis([
        ...only(w.show, { label: "Profit per car (average)", value: money(t.profitPerCar), sub: `${change(t.profitPerCar, pt.profitPerCar)} ${cmp}`.trim() }),
        { label: "Cost per km", value: t.costPerKm === null ? "—" : money(t.costPerKm, true) },
        { label: "Km driven", value: `${t.km.toLocaleString("en-US")} km` },
        { label: "Days off the road", value: `${t.offRoadDays} days` },
      ]);
      d.table(
        [
          { label: "Car", width: 2.6 },
          { label: "Driver", width: 1.8 },
          { label: "Money in", width: 1.3, align: "right" },
          { label: "Costs", width: 1.3, align: "right" },
          ...only(w.show, { label: "Profit", width: 1.3, align: "right" as const }),
          { label: "Km", width: 0.9, align: "right" },
          { label: "Per km", width: 0.9, align: "right" },
          { label: "Off road", width: 0.9, align: "right" },
        ],
        carRows(ops).map((r) => [
          `${r.plate} ${r.name}`,
          r.driverName || "—",
          money(r.moneyIn),
          money(r.costs),
          ...only(w.show, money(r.profit)),
          r.km.toLocaleString("en-US"),
          r.costPerKm === null ? "—" : money(r.costPerKm, true),
          String(r.offRoadDays),
        ]),
      );
    } else if (tab === "drivers" && ops) {
      const t = driverTotals(ops.current);
      d.title("Drivers");
      d.kpis([
        { label: "Trips", value: t.trips.toLocaleString("en-US") },
        { label: "Money brought in", value: money(t.moneyIn) },
        ...only(pay, { label: "Drivers' share", value: money(t.driverShare), color: C.blue }),
        ...only(pay, { label: "Cash still with drivers", value: money(t.stillOwed), color: C.blue, sub: `${t.owingDrivers} of ${t.drivers} drivers` }),
      ]);
      d.table(
        [
          { label: "Driver", width: 2.4 },
          { label: "Trips", width: 0.8, align: "right" },
          { label: "Brought in", width: 1.3, align: "right" },
          ...only(pay, { label: "Share", width: 1.2, align: "right" as const }),
          ...only(has("fuel"), { label: "Fuel", width: 1.1, align: "right" as const }),
          ...only(has("tolls"), { label: "Tolls", width: 1, align: "right" as const }),
          ...only(pay, { label: "Handed in", width: 1.2, align: "right" as const }, { label: "Still owed", width: 1.2, align: "right" as const }),
        ],
        driverRows(ops).map((r) => [
          `${r.name}${r.plate ? ` (${r.plate})` : ""}`,
          String(r.trips),
          money(r.moneyIn),
          ...only(pay, money(r.driverShare)),
          ...only(has("fuel"), money(r.fuel)),
          ...only(has("tolls"), money(r.tolls)),
          ...only(pay, money(r.cashHandedIn), money(r.stillOwed)),
        ]),
      );
    } else if (tab === "fuel" && ops) {
      const t = fuelTotals(ops.current);
      d.title("Fuel");
      d.kpis([
        { label: "Fuel logged", value: money(t.spend), sub: `${change(t.spend, fuelTotals(ops.compare).spend)} ${cmp}`.trim() },
        { label: "Litres", value: `${Math.round(t.litres).toLocaleString("en-US")} L`, sub: t.pricePerLitre ? `Average ${money(t.pricePerLitre, true)} per litre` : "" },
        { label: "Km per litre", value: t.kmPerLitre === null ? "—" : `${t.kmPerLitre} km/L` },
        { label: "Paid by gas card", value: money(t.gasCard), sub: `Cash ${money(t.cash)} · Driver paid ${money(t.driverPaid)}` },
      ]);
      d.table(
        [
          { label: "Car", width: 2.6 },
          { label: "Litres", width: 1, align: "right" },
          { label: "Spend", width: 1.3, align: "right" },
          { label: "Km", width: 1, align: "right" },
          { label: "Km per litre", width: 1.1, align: "right" },
          { label: "Fuel cost per km", width: 1.3, align: "right" },
        ],
        fuelCarRows(ops.current).map((r) => [
          `${r.plate} ${r.name}`,
          `${Math.round(r.litres)} L`,
          money(r.spend),
          r.km.toLocaleString("en-US"),
          r.kmPerLitre === null ? "—" : String(r.kmPerLitre),
          r.costPerKm === null ? "—" : money(r.costPerKm, true),
        ]),
      );
    } else if (tab === "tolls" && ops) {
      const t = ops.current.tolls;
      d.title("Tolls");
      d.kpis([
        { label: "Tolls paid", value: money(t.paid), sub: `${t.passes} toll passes` },
        { label: "Refunded", value: money(t.refunded), color: C.green },
        { label: "Cost to the fleet", value: money(b.business?.current.moneyOut.tolls ?? Math.max(0, t.paid - t.refunded)), color: C.amber },
      ]);
      d.table(
        [
          { label: "Car", width: 3 },
          { label: "Passes", width: 1, align: "right" },
          { label: "Paid", width: 1.3, align: "right" },
          { label: "Refunded", width: 1.3, align: "right" },
        ],
        tollCarRows(ops.current).map((r) => [`${r.plate} ${r.name}`, String(r.passes), money(r.paid), money(r.refunded)]),
      );
    } else if (tab === "maintenance" && ops) {
      const m = ops.current.maintenance;
      d.title("Maintenance");
      d.kpis([
        { label: "Maintenance spend", value: money(m.spend), sub: `${change(m.spend, ops.compare.maintenance.spend)} ${cmp}`.trim() },
        { label: "Jobs done", value: String(m.jobsDone) },
        { label: "Days off the road", value: `${m.offRoadDays} days` },
        { label: "Overdue now", value: String(m.overdueNow), color: m.overdueNow ? C.red : C.text },
      ]);
      d.table(
        [{ label: "Car", width: 3 }, { label: "Spend", width: 1.4, align: "right" }],
        maintenanceCarRows(ops.current).map((r) => [`${r.plate} ${r.name}`, money(r.spend)]),
      );
      d.title("Work done");
      d.table(
        [
          { label: "Date", width: 1.2 },
          { label: "Work", width: 3.4 },
          { label: "Car", width: 1 },
          { label: "Cost", width: 1.2, align: "right" },
        ],
        m.jobs.map((j) => [dayLabel(String(j.date).slice(0, 10)), j.title, j.vehicleId, money(j.cost)]),
      );
      if (m.due.length) {
        d.title("Coming up");
        d.table(
          [{ label: "Car", width: 1 }, { label: "Job", width: 3 }, { label: "When", width: 2 }],
          m.due.map((x) => [
            x.vehicleId,
            x.name,
            x.status === "overdue"
              ? `Overdue${x.nextDueDate ? ` since ${dayLabel(String(x.nextDueDate).slice(0, 10))}` : ""}`
              : x.nextDueDate
                ? `Due ${dayLabel(String(x.nextDueDate).slice(0, 10))}`
                : x.kmLeft !== null
                  ? `Due in ${Math.max(0, Math.round(x.kmLeft))} km`
                  : "Coming up",
          ]),
        );
      }
    } else if (tab === "year" && b.year) {
      const y = b.year;
      d.title(`Year end · ${y.year}${y.running ? " so far" : ""}`, `${rangeLabel(y.from, y.to)}${w.show ? "" : `. ${notCounted(w)}`}`);
      d.kpis([
        { label: "Money in", value: money(y.total.moneyIn.total) },
        { label: "Money out", value: money(y.total.moneyOut.total) },
        ...only(w.show, {
          label: w.name,
          value: money(y.total.profit.fleetProfit),
          color: y.total.profit.fleetProfit >= 0 ? C.green : C.red,
          sub: w.full ? `${y.total.profit.marginPercent ?? 0}% margin` : undefined,
        }),
      ]);
      if (w.show) d.title(`${w.name} by month`);
      if (w.show) d.bars(y.months.map((m) => ({ label: m.label, value: m.profit })));
      d.title("Income and costs for the year");
      const lines = yearStatement(y, w).filter((l) => !l.section);
      d.table(
        [{ label: "", width: 3 }, { label: "Amount", width: 1.4, align: "right" }],
        lines.map((l) => [l.label, money(l.amount, true)]),
      );
    }
  }
  return await d.finish();
}
