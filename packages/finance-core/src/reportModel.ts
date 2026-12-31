/**
 * Roam Fleet Reports — the numbers each tab shows (docs/reports-dashboard-review.md).
 *
 * Input is what fleet-ops /reports/* returns: database totals (svc_business_finance_totals
 * via buildBusinessFinanceSummary, and svc_fleet_report_ops). Nothing here reads raw ledger
 * rows. The screen, the PDF, the CSV and the emails all use these functions.
 */

import { round2 } from './money.ts';

// ── Server shapes ───────────────────────────────────────────────────────

export type ReportPlatformIncome = { name: string; amount: number };

export type ReportBusinessSlice = {
  from: string;
  to: string;
  moneyIn: { total: number; fares: number; tips: number; otherIncome: number; rentalIncome?: number; byPlatform: ReportPlatformIncome[] };
  moneyOut: {
    fuel: number;
    tolls: number;
    rebatesMinor?: number;
    maintenance: number;
    fixed: number;
    other: number;
    driverPay?: number;
    total: number;
  };
  profit: { beforeDriverPay: number; marginPercent: number | null; driverPay: number; fleetProfit: number };
  driverCash: { stillHeld: number; drivers: number };
};

export type ReportTrendPoint = {
  label: string;
  from: string;
  to: string;
  moneyIn: number;
  moneyOut: number;
  profit: number;
};

export type ReportAttention = {
  key: string;
  tone: 'amber' | 'red' | 'blue';
  icon: 'calendar' | 'wallet' | 'fuel' | 'wrench' | 'road';
  text: string;
  button: string;
  page: string;
};

export type ReportBusiness = {
  current: ReportBusinessSlice;
  compare: ReportBusinessSlice;
  trend: ReportTrendPoint[];
  openWeeks: string[];
  attention: ReportAttention[];
};

export type ReportOpsVehicle = {
  id: string;
  plate: string;
  name: string;
  driverId: string | null;
  trips: number;
  moneyIn: number;
  km: number;
  fuelSpend: number;
  litres: number;
  tollPasses: number;
  tollPaid: number;
  tollRefunded: number;
  maintenance: number;
  jobs: number;
  offRoadDays: number;
};

export type ReportOpsDriver = {
  id: string;
  name: string;
  vehicleId: string | null;
  trips: number;
  moneyIn: number;
  driverShare: number;
  cashHandedIn: number;
  stillOwed: number;
  fuel: number;
  tolls: number;
  weeksSettled: number;
  weeks: number;
};

export type ReportOps = {
  from: string;
  to: string;
  vehicles: ReportOpsVehicle[];
  drivers: ReportOpsDriver[];
  driverWeeks: Array<{ weekStart: string; driverId: string; moneyIn: number }>;
  fuel: {
    sealedWeeks: number;
    lockedWeeks: number;
    totalSpend: number;
    gasCard: number;
    cash: number;
    companyShare: number;
    driverShare: number;
    loggedSpend: number;
    litres: number;
    fills: number;
    byPayment: { gasCard: number; cash: number; driverPaid: number };
  };
  tolls: {
    passes: number;
    paid: number;
    refunded: number;
    weeks: Array<{ weekStart: string; paid: number; refunded: number }>;
  };
  maintenance: {
    spend: number;
    jobsDone: number;
    offRoadDays: number;
    overdueNow: number;
    byType: Array<{ name: string; amount: number }>;
    jobs: Array<{ id: string; date: string; vehicleId: string; title: string; cost: number; offRoadDays: number }>;
    due: Array<{
      vehicleId: string;
      name: string;
      status: string;
      nextDueDate: string | null;
      daysOverdue: number | null;
      kmOverdue: number | null;
      kmLeft: number | null;
    }>;
  };
};

export type ReportOpsPair = { current: ReportOps; compare: ReportOps };

// ── Helpers ─────────────────────────────────────────────────────────────

function n(v: unknown): number {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}

/** Percent change vs the period before; null when there is nothing to compare. */
export function changePct(current: number, previous: number): number | null {
  const prev = n(previous);
  if (Math.abs(prev) < 0.005) return null;
  return Math.round(((n(current) - prev) / Math.abs(prev)) * 100);
}

/**
 * Is this change good? Money in and profit going up is good; costs going up is bad.
 */
export function changeIsGood(change: number | null, higherIsBetter: boolean): boolean | null {
  if (change === null || change === 0) return null;
  return higherIsBetter ? change > 0 : change < 0;
}

export function sharePct(part: number, whole: number): number {
  if (!(n(whole) > 0.005)) return 0;
  return Math.round((n(part) / n(whole)) * 1000) / 10;
}

export function emptyOps(from = '', to = ''): ReportOps {
  return {
    from,
    to,
    vehicles: [],
    drivers: [],
    driverWeeks: [],
    fuel: {
      sealedWeeks: 0, lockedWeeks: 0, totalSpend: 0, gasCard: 0, cash: 0, companyShare: 0, driverShare: 0,
      loggedSpend: 0, litres: 0, fills: 0, byPayment: { gasCard: 0, cash: 0, driverPaid: 0 },
    },
    tolls: { passes: 0, paid: 0, refunded: 0, weeks: [] },
    maintenance: { spend: 0, jobsDone: 0, offRoadDays: 0, overdueNow: 0, byType: [], jobs: [], due: [] },
  };
}

/** Fill any missing piece so screens never crash on an older server answer. */
export function normaliseOps(raw: unknown): ReportOps {
  const r = (raw || {}) as Partial<ReportOps>;
  const base = emptyOps(String(r.from || ''), String(r.to || ''));
  const due = dedupeDue(Array.isArray(r.maintenance?.due) ? r.maintenance!.due : []);
  const rawDue = Array.isArray(r.maintenance?.due) ? r.maintenance!.due.length : 0;
  const overdue = due.filter((d) => d.status === 'overdue').length;
  return {
    ...base,
    vehicles: Array.isArray(r.vehicles) ? r.vehicles : [],
    drivers: Array.isArray(r.drivers) ? r.drivers : [],
    driverWeeks: Array.isArray(r.driverWeeks) ? r.driverWeeks : [],
    fuel: { ...base.fuel, ...(r.fuel || {}), byPayment: { ...base.fuel.byPayment, ...(r.fuel?.byPayment || {}) } },
    tolls: { ...base.tolls, ...(r.tolls || {}), weeks: Array.isArray(r.tolls?.weeks) ? r.tolls!.weeks : [] },
    maintenance: {
      ...base.maintenance,
      ...(r.maintenance || {}),
      byType: Array.isArray(r.maintenance?.byType) ? r.maintenance!.byType : [],
      jobs: Array.isArray(r.maintenance?.jobs) ? r.maintenance!.jobs : [],
      due,
      // Repeat rules counted once (the server's count includes them).
      overdueNow: rawDue && due.length < rawDue ? overdue : n(r.maintenance?.overdueNow),
    },
  };
}

/** One line per car + job: keep the most urgent (earliest due) when a rule appears twice. */
function dedupeDue(rows: ReportOps['maintenance']['due']): ReportOps['maintenance']['due'] {
  const best = new Map<string, ReportOps['maintenance']['due'][number]>();
  const rank = (x: ReportOps['maintenance']['due'][number]) =>
    `${x.status === 'overdue' ? 0 : 1}|${x.nextDueDate || '9999-12-31'}`;
  for (const row of rows) {
    const key = `${row.vehicleId}|${String(row.name || '').trim().toLowerCase()}`;
    const cur = best.get(key);
    if (!cur || rank(row) < rank(cur)) best.set(key, row);
  }
  return [...best.values()];
}

/**
 * Car costs use the fuel the business actually paid (Business Finance money out),
 * shared between cars by the fuel each car logged — so car profits add up to the
 * Business profit. Fills a driver paid himself are not a fleet cost.
 */
export function allocateFuel(ops: ReportOps, fleetFuel: number | null | undefined): ReportOps {
  if (fleetFuel === null || fleetFuel === undefined || !Number.isFinite(Number(fleetFuel))) return ops;
  const logged = ops.vehicles.reduce((s, v) => s + Math.max(0, n(v.fuelSpend)), 0);
  if (logged <= 0) return ops;
  return {
    ...ops,
    vehicles: ops.vehicles.map((v) => ({ ...v, fuelSpend: round2((Math.max(0, n(v.fuelSpend)) / logged) * Number(fleetFuel)) })),
  };
}

export function allocatePair(pair: ReportOpsPair, fuelNow?: number | null, fuelBefore?: number | null): ReportOpsPair {
  return { current: allocateFuel(pair.current, fuelNow), compare: allocateFuel(pair.compare, fuelBefore) };
}

/** Money-out lines for a statement that always add up to the money-out total. */
export function moneyOutLines(
  slice: ReportBusinessSlice & { categories?: Array<{ kind: string; category: string; amount: number }> },
): Array<{ name: string; amount: number }> {
  const m = slice.moneyOut;
  const cats = slice.categories || [];
  const lines: Array<{ name: string; amount: number }> = [
    { name: 'Driver pay', amount: n(m.driverPay) },
    { name: 'Fuel', amount: n(m.fuel) },
    { name: 'Maintenance', amount: n(m.maintenance) },
    { name: 'Tolls', amount: n(m.tolls) },
  ];
  const fixed = cats.filter((c) => c.kind === 'fixed' && Math.abs(n(c.amount)) > 0.005);
  const fixedSum = fixed.reduce((s, c) => s + n(c.amount), 0);
  if (fixed.length && Math.abs(fixedSum - n(m.fixed)) < 1) for (const c of fixed) lines.push({ name: c.category, amount: n(c.amount) });
  else lines.push({ name: 'Fixed costs', amount: n(m.fixed) });
  const other = cats.filter((c) => c.kind === 'operating' && Math.abs(n(c.amount)) > 0.005);
  const otherSum = other.reduce((s, c) => s + n(c.amount), 0);
  if (other.length && otherSum <= n(m.other) + 1) {
    for (const c of other) lines.push({ name: c.category, amount: n(c.amount) });
    const rest = round2(n(m.other) - otherSum);
    if (Math.abs(rest) > 0.005) lines.push({ name: 'Other', amount: rest });
  } else lines.push({ name: 'Other costs', amount: n(m.other) });
  return lines.filter((l) => Math.abs(l.amount) > 0.005).map((l) => ({ ...l, amount: round2(l.amount) }));
}

// ── Cars ────────────────────────────────────────────────────────────────

export type CarRow = {
  id: string;
  plate: string;
  name: string;
  driverName: string | null;
  trips: number;
  moneyIn: number;
  /** Fuel logged + tolls paid + maintenance for this car. */
  costs: number;
  fuel: number;
  tolls: number;
  maintenance: number;
  /** Money in minus this car's own costs (before driver pay and fixed costs). */
  profit: number;
  km: number;
  costPerKm: number | null;
  offRoadDays: number;
  profitChange: number | null;
};

/** Tolls net of refunds, the same way Business money out counts them. */
export function carTollCost(v: Pick<ReportOpsVehicle, 'tollPaid' | 'tollRefunded'>): number {
  return round2(n(v.tollPaid) - n(v.tollRefunded));
}

function carCosts(v: ReportOpsVehicle): number {
  return round2(n(v.fuelSpend) + carTollCost(v) + n(v.maintenance));
}

export function carRows(pair: ReportOpsPair): CarRow[] {
  const names = new Map(pair.current.drivers.map((d) => [d.id, d.name]));
  const prevById = new Map(pair.compare.vehicles.map((v) => [v.id, v]));
  return pair.current.vehicles
    .map((v) => {
      const costs = carCosts(v);
      const profit = round2(n(v.moneyIn) - costs);
      const prev = prevById.get(v.id);
      const prevProfit = prev ? round2(n(prev.moneyIn) - carCosts(prev)) : 0;
      const km = n(v.km);
      return {
        id: v.id,
        plate: v.plate || v.id,
        name: v.name || '',
        driverName: v.driverId ? names.get(v.driverId) ?? null : null,
        trips: n(v.trips),
        moneyIn: round2(n(v.moneyIn)),
        costs,
        fuel: round2(n(v.fuelSpend)),
        tolls: carTollCost(v),
        maintenance: round2(n(v.maintenance)),
        profit,
        km,
        costPerKm: km > 0 ? round2(costs / km) : null,
        offRoadDays: n(v.offRoadDays),
        profitChange: prev ? changePct(profit, prevProfit) : null,
      };
    })
    .sort((a, b) => b.profit - a.profit || a.plate.localeCompare(b.plate));
}

export type CarTotals = {
  activeCars: number;
  profitPerCar: number;
  costPerKm: number | null;
  km: number;
  offRoadDays: number;
};

export function carTotals(ops: ReportOps): CarTotals {
  const active = ops.vehicles.filter((v) => n(v.trips) > 0 || n(v.km) > 0);
  const costs = ops.vehicles.reduce((s, v) => s + carCosts(v), 0);
  const km = ops.vehicles.reduce((s, v) => s + n(v.km), 0);
  const profit = ops.vehicles.reduce((s, v) => s + n(v.moneyIn) - carCosts(v), 0);
  return {
    activeCars: active.length,
    profitPerCar: active.length ? round2(profit / active.length) : 0,
    costPerKm: km > 0 ? round2(costs / km) : null,
    km: Math.round(km),
    offRoadDays: ops.vehicles.reduce((s, v) => s + n(v.offRoadDays), 0),
  };
}

// ── Drivers ─────────────────────────────────────────────────────────────

export type DriverRow = ReportOpsDriver & { plate: string | null; moneyInChange: number | null; initials: string };

export function initials(name: string): string {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return ((parts[0][0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export function driverRows(pair: ReportOpsPair): DriverRow[] {
  const plates = new Map(pair.current.vehicles.map((v) => [v.id, v.plate || v.id]));
  const prev = new Map(pair.compare.drivers.map((d) => [d.id, d]));
  return pair.current.drivers
    .map((d) => ({
      ...d,
      plate: d.vehicleId ? plates.get(d.vehicleId) ?? d.vehicleId : null,
      moneyInChange: prev.has(d.id) ? changePct(d.moneyIn, prev.get(d.id)!.moneyIn) : null,
      initials: initials(d.name),
    }))
    .sort((a, b) => b.moneyIn - a.moneyIn || a.name.localeCompare(b.name));
}

export function driverTotals(ops: ReportOps) {
  const trips = ops.drivers.reduce((s, d) => s + n(d.trips), 0);
  const moneyIn = ops.drivers.reduce((s, d) => s + n(d.moneyIn), 0);
  const share = ops.drivers.reduce((s, d) => s + n(d.driverShare), 0);
  const owed = ops.drivers.reduce((s, d) => s + n(d.stillOwed), 0);
  return {
    trips,
    moneyIn: round2(moneyIn),
    driverShare: round2(share),
    stillOwed: round2(owed),
    owingDrivers: ops.drivers.filter((d) => n(d.stillOwed) > 0.005).length,
    drivers: ops.drivers.length,
  };
}

// ── Fuel ────────────────────────────────────────────────────────────────

export type FuelCarRow = {
  id: string;
  plate: string;
  name: string;
  litres: number;
  spend: number;
  km: number;
  kmPerLitre: number | null;
  costPerKm: number | null;
};

export function fuelCarRows(ops: ReportOps): FuelCarRow[] {
  return ops.vehicles
    .filter((v) => n(v.fuelSpend) > 0 || n(v.litres) > 0)
    .map((v) => ({
      id: v.id,
      plate: v.plate || v.id,
      name: v.name,
      litres: n(v.litres),
      spend: round2(n(v.fuelSpend)),
      km: n(v.km),
      kmPerLitre: n(v.litres) > 0 && n(v.km) > 0 ? Math.round((n(v.km) / n(v.litres)) * 10) / 10 : null,
      costPerKm: n(v.km) > 0 ? round2(n(v.fuelSpend) / n(v.km)) : null,
    }))
    .sort((a, b) => b.spend - a.spend);
}

export function fuelTotals(ops: ReportOps) {
  const km = ops.vehicles.reduce((s, v) => s + (n(v.litres) > 0 ? n(v.km) : 0), 0);
  const litres = n(ops.fuel.litres);
  return {
    spend: round2(n(ops.fuel.loggedSpend)),
    litres,
    pricePerLitre: litres > 0 ? round2(n(ops.fuel.loggedSpend) / litres) : null,
    kmPerLitre: litres > 0 && km > 0 ? Math.round((km / litres) * 10) / 10 : null,
    gasCard: round2(n(ops.fuel.byPayment.gasCard)),
    cash: round2(n(ops.fuel.byPayment.cash)),
    driverPaid: round2(n(ops.fuel.byPayment.driverPaid)),
    checkedSpend: round2(n(ops.fuel.totalSpend)),
    checkedWeeks: n(ops.fuel.lockedWeeks),
    weeks: n(ops.fuel.sealedWeeks),
  };
}

// ── Tolls ───────────────────────────────────────────────────────────────

export function tollCarRows(ops: ReportOps) {
  return ops.vehicles
    .filter((v) => n(v.tollPasses) > 0 || n(v.tollPaid) > 0)
    .map((v) => ({
      id: v.id,
      plate: v.plate || v.id,
      name: v.name,
      passes: n(v.tollPasses),
      paid: round2(n(v.tollPaid)),
      refunded: round2(n(v.tollRefunded)),
    }))
    .sort((a, b) => b.paid - a.paid);
}

// ── Maintenance ─────────────────────────────────────────────────────────

export function maintenanceCarRows(ops: ReportOps) {
  return ops.vehicles
    .filter((v) => n(v.maintenance) > 0)
    .map((v) => ({ id: v.id, plate: v.plate || v.id, name: v.name, spend: round2(n(v.maintenance)) }))
    .sort((a, b) => b.spend - a.spend);
}

/** The pieces of the Business "Where the money went" donut, biggest first. */
export function moneyOutParts(slice: ReportBusinessSlice): Array<{ key: string; name: string; amount: number }> {
  const m = slice.moneyOut;
  return [
    { key: 'driverPay', name: 'Driver pay', amount: n(m.driverPay) },
    { key: 'fuel', name: 'Fuel', amount: n(m.fuel) },
    { key: 'maintenance', name: 'Maintenance', amount: n(m.maintenance) },
    { key: 'fixed', name: 'Fixed costs', amount: n(m.fixed) },
    { key: 'tolls', name: 'Tolls', amount: n(m.tolls) },
    { key: 'other', name: 'Other', amount: n(m.other) },
  ]
    .filter((p) => p.amount > 0.005)
    .sort((a, b) => b.amount - a.amount);
}

export function moneyInParts(slice: ReportBusinessSlice): Array<{ name: string; amount: number }> {
  const parts = (slice.moneyIn.byPlatform || []).filter((p) => n(p.amount) > 0.005).map((p) => ({ name: p.name, amount: round2(n(p.amount)) }));
  if (n(slice.moneyIn.rentalIncome) > 0.005) parts.push({ name: 'Rental', amount: round2(n(slice.moneyIn.rentalIncome)) });
  if (n(slice.moneyIn.otherIncome) > 0.005) parts.push({ name: 'Other income', amount: round2(n(slice.moneyIn.otherIncome)) });
  return parts.sort((a, b) => b.amount - a.amount);
}
