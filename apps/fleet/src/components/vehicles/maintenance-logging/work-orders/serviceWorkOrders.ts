/**
 * Service work orders (docs/service-work-orders-plan.md) — Fleet's shapes and plain-word helpers.
 */

export type WoStatus = "draft" | "sent" | "at_shop" | "quote_in" | "approved" | "final_in" | "done" | "cancelled";

export type WoCard = {
  id: string;
  status: WoStatus;
  stageLabel: string;
  section: "needs_ok" | "in_progress" | "done" | "cancelled" | "draft";
  vehicleId: string;
  plate: string | null;
  carName: string | null;
  driverName: string | null;
  jobs: string[];
  inspection: boolean;
  when: string | null;
  approvedTotal: number | null;
  cancelReason: string | null;
  /** The fleet asked the driver for another page of the final bill. */
  waitingForPage?: boolean;
};

export type WoList = {
  tiles: { needsOk: number; atShop: number; atShopCar: string | null; sent: number; owedToDrivers: number; owedLate: number; toReturn: number };
  needsOk: WoCard[];
  inProgress: WoCard[];
  drafts: WoCard[];
  doneThisWeek: WoCard[];
  done: WoCard[];
  cancelled: WoCard[];
};

export type WoFilter = "all" | "needs_ok" | "at_shop" | "sent" | "done";

export type SuggestedJob = {
  categoryId: string | null;
  name: string;
  reason: "overdue" | "soon" | "at_service" | "added";
  reasonLine: string;
  ticked: boolean;
};

export type StartData = {
  cars: Array<{ id: string; plate: string | null; name: string | null; driverId: string | null }>;
  drivers: Array<{ id: string; userId: string | null; name: string }>;
  shops: string[];
  car: { id: string; plate: string | null; name: string | null; driverId: string | null; odometer: number | null; odometerDate: string | null } | null;
  driver?: { id: string; userId: string | null; name: string } | null;
  jobs?: SuggestedJob[];
  more?: SuggestedJob[];
  openWorkOrderId?: string | null;
};

export function asList(raw: Record<string, unknown>): WoList {
  const arr = (k: string) => (Array.isArray(raw[k]) ? (raw[k] as WoCard[]) : []);
  const t = (raw.tiles ?? {}) as Partial<WoList["tiles"]>;
  return {
    tiles: {
      needsOk: Number(t.needsOk) || 0,
      atShop: Number(t.atShop) || 0,
      atShopCar: t.atShopCar ?? null,
      sent: Number(t.sent) || 0,
      owedToDrivers: Number(t.owedToDrivers) || 0,
      owedLate: Number(t.owedLate) || 0,
      toReturn: Number(t.toReturn) || 0,
    },
    needsOk: arr("needsOk"),
    inProgress: arr("inProgress"),
    drafts: arr("drafts"),
    doneThisWeek: arr("doneThisWeek"),
    done: arr("done"),
    cancelled: arr("cancelled"),
  };
}

function matches(w: WoCard, q: string): boolean {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  return [w.plate, w.carName, w.driverName, ...w.jobs].some((v) => String(v ?? "").toLowerCase().includes(s));
}

/** The sections the tab shows for a filter chip and the search box. */
export function visibleSections(list: WoList, filter: WoFilter, q: string): Array<{ key: string; title: string; rows: WoCard[] }> {
  const f = (rows: WoCard[]) => rows.filter((w) => matches(w, q));
  const out: Array<{ key: string; title: string; rows: WoCard[] }> = [];
  if (filter === "all" || filter === "needs_ok") out.push({ key: "needs_ok", title: "Needs your OK", rows: f(list.needsOk) });
  if (filter === "all") out.push({ key: "in_progress", title: "In progress", rows: f(list.inProgress) });
  if (filter === "at_shop") out.push({ key: "at_shop", title: "At the shop", rows: f(list.inProgress.filter((w) => w.status === "at_shop")) });
  if (filter === "sent") out.push({ key: "sent", title: "Sent to drivers", rows: f(list.inProgress.filter((w) => w.status === "sent")) });
  if (filter === "all") out.push({ key: "drafts", title: "Drafts", rows: f(list.drafts) });
  if (filter === "all") out.push({ key: "done_week", title: "Done this week", rows: f(list.doneThisWeek) });
  if (filter === "done") out.push({ key: "done", title: "Done", rows: f(list.done) }, { key: "cancelled", title: "Cancelled", rows: f(list.cancelled) });
  return out.filter((s) => s.rows.length > 0 || s.key === "needs_ok" || s.key === "in_progress");
}

export function jobsLine(w: Pick<WoCard, "jobs" | "inspection">): string {
  const base = w.jobs.join(", ");
  if (w.inspection) return base ? `${base} + inspection` : "Full inspection";
  return base || "—";
}

export function jmd(n: number | null | undefined): string {
  const v = Number(n) || 0;
  return `J$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** "Tue 15 Dec · 10:42 AM" (Jamaica time). */
export function whenText(iso: string | null | undefined, withTime = true): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const day = d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "America/Jamaica" });
  if (!withTime) return day;
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/Jamaica" });
  return `${day} · ${time}`;
}

/** The row's time line: "Since …" while at the shop, the day only once it's done. */
export function rowWhen(w: WoCard): string {
  if (w.status === "at_shop") return `Since ${whenText(w.when)}`;
  if (w.status === "done" || w.status === "cancelled" || w.status === "sent") return whenText(w.when, false);
  return whenText(w.when);
}

export type ChipTone = "amber" | "blue" | "green" | "grey" | "red";

export function chipTone(status: WoStatus): ChipTone {
  switch (status) {
    case "quote_in":
    case "final_in":
    case "at_shop":
      return "amber";
    case "sent":
    case "approved":
      return "blue";
    case "done":
      return "green";
    case "cancelled":
      return "red";
    default:
      return "grey";
  }
}

/** The row's main button, when the fleet has something to do. */
export function rowAction(w: WoCard): { label: string; kind: "approve" | "bill" | "send" } | null {
  if (w.status === "quote_in") return { label: "Approve prices", kind: "approve" };
  if (w.status === "final_in" && w.waitingForPage) return null;
  if (w.status === "final_in") return { label: "Check final bill", kind: "bill" };
  if (w.status === "draft") return { label: "Send to driver", kind: "send" };
  return null;
}
