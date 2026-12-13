/**
 * Papers to check (docs/service-papers-scan-plan.md F2) — the words on each row, without React.
 * Exact copy from docs/stitch/service-papers-fleet-prompt.txt ("FOR CLAUDE" section). Do not reword.
 */

export type PaperRow = {
  id: string;
  status: string;
  read_status: string;
  source: string;
  created_at: string;
  service_date: string | null;
  shop_name: string | null;
  total: number | string | null;
  currency: string | null;
  driver_answer: string;
  duplicate_of: string | null;
  plate: string | null;
  carName: string | null;
  driverName: string | null;
  pageCount: number;
  firstPageUrl: string | null;
  flagged: string[];
  flagWords: string[];
  payback_state: string;
  payback_amount: number | null;
};

export type Tone = "red" | "pink" | "blue" | "grey";

export function asPaperRow(r: Record<string, unknown>): PaperRow {
  return {
    id: String(r.id),
    status: String(r.status ?? "sent"),
    read_status: String(r.read_status ?? "waiting"),
    source: String(r.source ?? "driver"),
    created_at: String(r.created_at ?? ""),
    service_date: (r.service_date as string | null) ?? null,
    shop_name: (r.shop_name as string | null) ?? null,
    total: (r.total as number | string | null) ?? null,
    currency: (r.currency as string | null) ?? null,
    driver_answer: String(r.driver_answer ?? "fleet"),
    duplicate_of: (r.duplicate_of as string | null) ?? null,
    plate: (r.plate as string | null) ?? null,
    carName: (r.carName as string | null) ?? null,
    driverName: (r.driverName as string | null) ?? null,
    pageCount: Number(r.pageCount) || 0,
    firstPageUrl: (r.firstPageUrl as string | null) ?? null,
    flagged: Array.isArray(r.flagged) ? (r.flagged as string[]) : [],
    flagWords: Array.isArray(r.flagWords) ? (r.flagWords as string[]) : [],
    payback_state: String(r.payback_state ?? "none"),
    payback_amount: r.payback_amount == null ? null : Number(r.payback_amount),
  };
}

/** A logged paper whose pay-back hasn't reached the driver (shown in the list until it does). */
export function paybackPending(r: Pick<PaperRow, "status" | "payback_state" | "payback_amount">): "retry" | "manual" | null {
  if (r.status !== "logged" || !(Number(r.payback_amount) > 0)) return null;
  if (r.payback_state === "none") return "retry";
  if (r.payback_state === "manual_task") return "manual";
  return null;
}

/** "Not paid back yet — J$5,000" / "Pay Kevin J$5,000 directly — no open settlement week". */
export function paybackWords(r: Pick<PaperRow, "status" | "payback_state" | "payback_amount" | "driverName" | "currency">): string | null {
  const kind = paybackPending(r);
  if (!kind) return null;
  const money = paperMoney(r.payback_amount, r.currency) ?? "";
  return kind === "retry"
    ? `Not paid back yet — ${money}`
    : `Pay ${r.driverName || "the driver"} ${money} directly — no open settlement week`;
}

/** "Thu 3 Dec" */
export function dayLabel(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso.length <= 10 ? `${iso}T12:00:00` : iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }).replace(",", "");
}

/** "3 Dec" */
export function shortDay(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso.length <= 10 ? `${iso}T12:00:00` : iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

/** "J$14,500.00"; US$ for a US-dollar bill. */
export function paperMoney(amount: number | string | null | undefined, currency?: string | null): string | null {
  if (amount == null || amount === "") return null;
  const n = Number(amount);
  if (!Number.isFinite(n)) return null;
  const sign = n < 0 ? "−" : "";
  const sym = currency === "USD" ? "US$" : "J$";
  return `${sign}${sym}${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function pagesLabel(n: number): string {
  return n === 1 ? "1 page" : `${n} pages`;
}

/** Who paid the shop, as the driver said it (or "Fleet paid" for a paper typed in Fleet). */
export function whoPaidChip(row: Pick<PaperRow, "driver_answer" | "source">): { text: string; tone: Tone } {
  if (row.source === "fleet") return { text: "Fleet paid", tone: "blue" };
  switch (row.driver_answer) {
    case "all":
      return { text: "I paid all", tone: "pink" };
    case "part":
      return { text: "I paid part", tone: "pink" };
    case "unsure":
      return { text: "Unknown", tone: "grey" };
    default:
      return { text: "Fleet paid", tone: "blue" };
  }
}

export function sourceChip(row: Pick<PaperRow, "source">): string {
  return row.source === "fleet" ? "Typed in Fleet" : "Sent from a phone";
}

/** The one red reason a manager must act on (the first one), with the twin's date when it is in the list. */
export function reasonChip(row: PaperRow, all: PaperRow[]): string | null {
  if (row.flagged.includes("possible_duplicate")) {
    const twin = row.duplicate_of ? all.find((p) => p.id === row.duplicate_of) : undefined;
    return twin ? `Looks like the same bill as ${shortDay(twin.created_at)}` : "Looks like the same bill";
  }
  const words = row.flagWords.filter((w) => !w.startsWith("Looks like the same bill"));
  return words[0] ?? null;
}

/** The three tiles above the list. */
export function paperTiles(rows: PaperRow[]): { waiting: number; needsLook: number; ready: number } {
  let waiting = 0;
  let needsLook = 0;
  let ready = 0;
  for (const r of rows) {
    if (r.status === "needs_page" || r.status === "logged") continue;
    if (r.read_status === "waiting") waiting++;
    else if (r.read_status === "needs_look") needsLook++;
    else ready++;
  }
  return { waiting, needsLook, ready };
}
