/**
 * Service work orders (docs/service-work-orders-plan.md D1–D10): the driver's calls to fleet-ops.
 * The fleet sends a work order for the driver's car; the driver takes it to the shop, sends the prices,
 * waits for the fleet's OK, then sends the final bill. Prices only show once the fleet has answered.
 */
import { API_ENDPOINTS } from './apiConfig';
import { fetchWithRetry } from './api';
import { getInventoryAuthHeaders } from '../utils/authHeaders';

const BASE = `${API_ENDPOINTS.fleetOps}/service-work-orders`;

export type DriverWoStatus = 'sent' | 'at_shop' | 'quote_in' | 'approved' | 'final_in' | 'done' | 'cancelled';

export type DriverWorkOrder = {
  id: string;
  status: DriverWoStatus;
  step: number;
  plate: string | null;
  sentAt: string | null;
  createdAt: string;
  atShopAt: string | null;
  quoteInAt: string | null;
  approvedAt: string | null;
  doneAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  newQuoteReason: string | null;
  jobs: Array<{ name: string; reason: string | null; reasonLine: string | null }>;
  inspection: boolean;
  note: string | null;
  shopName: string | null;
  quoteSent: { at: string | null; pages: Array<{ pageNo: number; kind: string; url: string }>; note: string | null } | null;
  doThese: Array<{ name: string; amount: number }>;
  notThisTime: string[];
  approvedTotal: number | null;
  payMethod: 'fleet_pays_shop' | 'money_to_driver' | 'driver_pays_back' | 'split' | null;
  paySentence: string | null;
  driverAmount: number | null;
  paybackDue: 'settlement' | 'date' | null;
  paybackDueDate: string | null;
  money: { amount: number | null; sentAt: string | null; receivedAt: string | null; notReceivedAt: string | null } | null;
  finalSent: { at: string | null; paperId: string; captureId: string | null; pageCount: number; needsPage: string | null } | null;
  quotePaperId: string | null;
  askingAbout: string[];
  owedToYou: { amount: number; dueKind: string; dueDate: string | null; paid: boolean } | null;
  toReturn: number | null;
  /** Service money the fleet took back off the driver's settlement week. */
  takenFromSettlement?: number | null;
  amountWords: string | null;
};

async function errorOf(res: Response, fallback: string): Promise<Error> {
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  return new Error(body.error || fallback);
}

export const serviceWorkOrdersApi = {
  async mine(vehicleId?: string | null): Promise<DriverWorkOrder | null> {
    const qs = vehicleId ? `?vehicleId=${encodeURIComponent(vehicleId)}` : '';
    const res = await fetchWithRetry(`${BASE}/mine${qs}`, { headers: await getInventoryAuthHeaders(null) });
    if (!res.ok) throw await errorOf(res, "Couldn't load the work order.");
    const body = (await res.json()) as { workOrder?: DriverWorkOrder | null };
    return body.workOrder ?? null;
  },

  async atShop(id: string): Promise<DriverWorkOrder> {
    const res = await fetchWithRetry(`${BASE}/${encodeURIComponent(id)}/at-shop`, {
      method: 'POST',
      headers: await getInventoryAuthHeaders(),
      body: '{}',
    });
    if (!res.ok) throw await errorOf(res, "That didn't save. Try again.");
    return ((await res.json()) as { workOrder: DriverWorkOrder }).workOrder;
  },

  async money(id: string, received: boolean): Promise<DriverWorkOrder> {
    const res = await fetchWithRetry(`${BASE}/${encodeURIComponent(id)}/money`, {
      method: 'POST',
      headers: await getInventoryAuthHeaders(),
      body: JSON.stringify({ received }),
    });
    if (!res.ok) throw await errorOf(res, "That didn't save. Try again.");
    return ((await res.json()) as { workOrder: DriverWorkOrder }).workOrder;
  },
};

export const jmd = (n: number | null | undefined) =>
  `J$${(n ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function shortWhen(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-US', { timeZone: 'America/Jamaica', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

export function shortDay(ymd: string | null | undefined): string {
  if (!ymd) return '';
  const d = new Date(`${ymd.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { timeZone: 'America/Jamaica', day: 'numeric', month: 'short' });
}

/** The one line on the My car kit card (D1). */
export function cardLine(w: DriverWorkOrder): { title: string; line: string; tone: 'green' | 'amber' | 'blue' | 'grey' } {
  switch (w.status) {
    case 'sent':
      return { title: 'The fleet sent you a work order', line: `Take the car to ${w.shopName ?? 'the shop'}.`, tone: 'green' };
    case 'at_shop':
      return w.newQuoteReason
        ? { title: 'The fleet wants a new quote', line: w.newQuoteReason, tone: 'amber' }
        : { title: 'At the shop', line: 'Send the prices when the mechanic has them.', tone: 'blue' };
    case 'quote_in':
      return { title: 'Prices sent', line: 'Waiting for the fleet to approve them.', tone: 'blue' };
    case 'approved':
      if (w.money && !w.money.receivedAt) {
        return w.money.sentAt
          ? { title: 'Money on the way', line: `Tap Money received when ${jmd(w.money.amount)} is in your account.`, tone: 'amber' }
          : { title: 'Approved', line: 'Wait for the fleet to send the money before you pay.', tone: 'amber' };
      }
      return { title: 'Approved — go ahead', line: 'Send the final bill when the work is done.', tone: 'green' };
    case 'final_in':
      if (w.finalSent?.needsPage) return { title: 'The fleet needs another page', line: w.finalSent.needsPage, tone: 'amber' };
      return w.askingAbout.length
        ? { title: 'The fleet is asking about the bill', line: w.askingAbout.join(', '), tone: 'amber' }
        : { title: 'Final bill sent', line: 'The fleet is checking it.', tone: 'blue' };
    case 'done':
      if (w.toReturn) return { title: 'Service done', line: `Give back ${jmd(w.toReturn)} to the fleet.`, tone: 'amber' };
      return { title: 'Service done', line: w.owedToYou && !w.owedToYou.paid ? `The fleet owes you ${jmd(w.owedToYou.amount)}.` : 'Thanks — all finished.', tone: 'green' };
    case 'cancelled':
      if (w.toReturn) return { title: 'Work order cancelled', line: `Give back the ${jmd(w.toReturn)} the fleet sent you.`, tone: 'amber' };
      return { title: 'Work order cancelled', line: w.cancelReason ?? 'The fleet cancelled it.', tone: 'grey' };
    default:
      return { title: 'Work order', line: '', tone: 'grey' };
  }
}

/** What the driver pays the shop, when he pays any of it (for "Did you pay J$X?"). */
export function driverPays(w: DriverWorkOrder): number | null {
  if (w.payMethod === 'fleet_pays_shop' || !w.payMethod) return null;
  if (w.payMethod === 'money_to_driver') return w.approvedTotal;
  return w.driverAmount;
}
