/** Renting cars to the public: fleet-ops /rentals (docs/plans/fleet-rental.md section 9). Money is in minor units (cents). */
import { requireAuthHeaders } from '../utils/authHeaders';
import { compressImage } from '../utils/compressImage';
import { API_ENDPOINTS } from './apiConfig';

const BASE = `${API_ENDPOINTS.fleetOps}/rentals`;

export type RentalStatus = 'booked' | 'out' | 'returned' | 'closed' | 'cancelled' | 'no_show';
export type PayMethod = 'cash' | 'card' | 'transfer';
export type RentalCar = { id: string; plate: string | null; name: string; year: string | number | null; image: string | null; pictureId: string | null; color: string | null; driver: boolean; odometer: number | null; lines: string[] | null };
export type InTheWay = { why: 'overdue' | 'out' | 'booked' | 'shop' | 'off_road'; say: string; who?: string; rentalId?: string; number?: number; from?: string; until?: string | null; reason?: string | null };
export type RentalCheck = { code: string; about: 'renter' | 'car'; level: 'stop' | 'warn'; passable?: boolean; title: string; say: string; who?: string; renterId?: string };
export type Mix = { months: number; weeks: number; days: number; total: number };

export type RentalRow = {
  id: string; number: number; status: RentalStatus; overdue: boolean; startAt: string; dueAt: string; outAt: string | null; backAt: string | null; days: number; hireMinor: number; version: number;
  renter: { id: string; name: string; phone: string | null; blocked: boolean };
  car: RentalCar; started: 'out' | 'in' | null; clash: 'shop' | 'off_road' | null; carNotBack: boolean;
  owedMinor?: number; depositHeldMinor?: number; paidMinor?: number;
};
export type Counts = { goingOut: number; dueBack: number; overdue: number; out: number; booked: number; returned: number; owedMinor: number; owing: number; depositsMinor: number; toSettle: number; toCheck: number; all: number; closed: number; cancelled: number; noShow: number };
export type Bar = { holdId?: string; kind: 'rental' | 'shop' | 'off_road'; from: string; until: string | null; heldUntil: string | null; clash: boolean; reason?: string | null; rental: Omit<RentalRow, 'car'> | null };
export type CalendarCar = RentalCar & { dayMinor: number | null; offered: boolean; nextUse: 'ready' | 'clean' | 'shop' | null; bars: Bar[] };
export type CalendarRead = { from: string; to: string; today: string; now: string; counts: Counts; carsOwned: number; cars: CalendarCar[] };
export type FreeCar = RentalCar & { quote: Mix; dayMinor: number; weekMinor: number | null; monthMinor: number | null; depositMinor: number; kmPerDay: number | null; extraKmMinor: number; inTheWay: InTheWay | null; checks: RentalCheck[] };
export type FreeRead = { days: number; cancelFeeMinor: number; noShowFeeMinor: number; cars: FreeCar[] };

export type RenterRow = { id: string; name: string; phone: string | null; licenceLast3: string | null; licenceExpiry: string | null; blocked: boolean; blockedReason: string | null; owedMinor: number; lastAt: string | null; rentals: number };
export type Renter = {
  id: string; name: string; phone: string | null; email: string | null; address: string | null; birthDate: string | null; licenceCountry: string; issuedBy: string | null; licenceLast3: string | null; licenceClass: string | null; licenceExpiry: string | null;
  firstIssued: string | null; emergencyName: string | null; emergencyPhone: string | null; notes: string | null; blockedAt: string | null; blockedReason: string | null; removedAt: string | null; hasLicencePhotos: boolean; hasPassport: boolean; version: number; createdAt: string;
};
export type RenterRead = Renter & { rentals: RentalRow[]; owedMinor: number; events: RentalEvent[]; people: Record<string, string> };
export type RentalEvent = { id?: number; what: string; detail: string | null; at: string; by: string | null };

export type Photo = { id: string; side: string | null; file: string; fileUrl?: string };
export type Mark = { id: string; x: number; y: number; note: string; file?: string | null; fileUrl?: string; old?: boolean };
export type Signature = { renterId: string; name: string; file: string; fileUrl?: string; at: string; textMark?: string };
export type Handover = {
  id: string; kind: 'out' | 'in'; step: number; draft: Record<string, unknown> | null; at: string | null; km: number | null; fuelEighths: number | null; marks: Mark[] | null; nextUse: string | null; doneAt: string | null; doneBy: string | null; undoneAt: string | null; undoneReason: string | null;
  signed: boolean; signatures: Signature[] | null; overrideReason: string | null; timeReason: string | null; car: RentalCar; photos: Photo[];
};
export type Charge = {
  id: string; kind: string; amountMinor: number; pending: boolean; settlesId: string | null; sum: string | null; note: string | null; reason: string | null; place: string | null; ticketNumber: string | null; happenedAt: string | null; tollChargeId: string | null; undoes: string | null; undone: boolean; settled: boolean; at: string; by: string | null;
  toll: { place: string; at: string; precision: string } | null; photos: Photo[];
};
export type Payment = { id: string; receipt: number | null; kind: 'payment' | 'refund' | 'deposit_in' | 'deposit_out' | 'deposit_used' | 'write_off'; amountMinor: number; method: PayMethod | null; paidOn: string; reference: string | null; cardLast4: string | null; approvalCode: string | null; file: string | null; fileUrl?: string; reason: string | null; undoes: string | null; undone: boolean; banked: boolean; at: string; by: string | null };
export type RentalMoney = { hireMinor: number; extrasMinor: number; discountsMinor: number; paidMinor: number; refundedMinor: number; depositInMinor: number; depositUsedMinor: number; depositOutMinor: number; writtenOffMinor: number; owedMinor: number; depositHeldMinor: number; costsToCome: number };
export type Rental = Omit<RentalRow, 'owedMinor' | 'depositHeldMinor' | 'paidMinor'> & {
  mix: Mix; dayMinor: number; weekMinor: number | null; monthMinor: number | null; depositDueMinor: number; cancelFeeMinor: number; noShowFeeMinor: number; freeMinutes: number; kmPerDay: number | null; extraKmMinor: number; pickupPlace: string | null; note: string | null; pastReason: string | null; overrideReason: string | null; endReason: string | null; closedAt: string | null; daysUsed: number;
  money: RentalMoney; tollsUntil: string | null; drivers: Array<Renter & { main: boolean }>; handovers: Handover[]; lastMarks: Mark[] | null; charges: Charge[]; payments: Payment[]; events: RentalEvent[]; agreement: { ready: boolean; version: number } | null; canUndoHandOver: boolean;
  nextBooking: { id: string; number: number; startAt: string } | null; people: Record<string, string>;
};
export type Price = RentalCar & { saved: boolean; offered: boolean; dayMinor: number | null; weekMinor: number | null; monthMinor: number | null; depositMinor: number; kmPerDay: number | null; extraKmMinor: number; tankLitres: number | null; insuranceCoversHire: boolean; insuranceFile: string | null; insuranceFileUrl?: string };
export type RentalSettings = { freeMinutes: number; gapHours: number; missedHours: number; minAge: number; keepDepositDays: number; fuelLitreMinor: number | null; cancelFeeMinor: number; noShowFeeMinor: number; agreementText: string; agreementVersion: number; companyName: string | null; companyPhone: string | null; gctRegistered: boolean; version: number; saved: boolean };
export type ToCheck = {
  tolls: Array<{ id: string; place: string; at: string; precision: string; amountMinor: number; why: string | null; car: RentalCar; choices: RentalRow[] }>;
  costs: Array<{ chargeId: string; place: string | null; note: string | null; at: string; rental: RentalRow; photos: Photo[] }>;
  clashes: RentalRow[];
};
export type CarRental = {
  car: RentalCar; saved: boolean; offered: boolean; dayMinor: number | null; weekMinor: number | null; monthMinor: number | null; now: RentalRow | null; next: RentalRow | null; nextUse: string | null;
  holds: Array<{ id: string; kind: 'shop' | 'off_road'; from: string; until: string | null; reason: string | null; clash: boolean }>; history: RentalRow[]; incomeMinor: number;
};
export type BackSums = { daysLate: number; kmADay: number | null; charges: Array<{ kind: 'late' | 'km' | 'fuel'; amountMinor: number; sum: string; km?: number; missing?: boolean }> };
export type Quote = { days: number; mix: Mix; totalMinor: number; oldMinor: number; oldDays: number; inTheWay: InTheWay | null };
export type AgreementRead = { ready: boolean; version: number; facts: Array<{ label: string; value: string }>; wording: string; text: string; textMark: string };
export type BankChoice = { id: string; receipt: number | null; kind: Payment['kind']; amountMinor: number; method: PayMethod | null; paidOn: string; reference: string | null; rentalId: string; number: number; renter: string };

export type Reads = {
  counts: Counts; calendar: CalendarRead; bookings: { rows: RentalRow[]; more: boolean }; rental: Rental; free: FreeRead;
  checks: { checks: RentalCheck[]; papers?: { fitness: string | null; registration: string | null; insurance: string | null; coversHire: boolean | null } };
  back_sums: BackSums; quote: Quote; renters: { rows: RenterRow[]; more: boolean }; renter: RenterRead; prices: { cars: Price[] }; price_example: Array<Mix & { forDays: number }>; settings: RentalSettings; to_check: ToCheck; car: CarRental; bank_choices: { payments: BankChoice[] }; agreement: AgreementRead;
};

/** The server said no and why (or `net`: no answer came, so we don't know whether it saved). */
export class RentalFail extends Error {
  constructor(message: string, readonly code: string, readonly more: Record<string, unknown> = {}) {
    super(message);
    this.name = 'RentalFail';
  }
  get field() { return typeof this.more.field === 'string' ? this.more.field : null; }
}

async function send(path: string, init: RequestInit & { json?: unknown; ms?: number }): Promise<Response> {
  const { json, ms = 30_000, ...rest } = init;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), ms);
  let res: Response;
  try {
    const headers = new Headers(await requireAuthHeaders() as HeadersInit);
    if (json === undefined) headers.delete('Content-Type');
    else headers.set('Content-Type', 'application/json');
    res = await fetch(`${BASE}${path}`, { cache: 'no-store', ...rest, headers, body: json === undefined ? rest.body : JSON.stringify(json), signal: stop.signal });
  } catch (e) {
    if (e instanceof Error && e.name === 'AuthRequiredError') throw e;
    throw new RentalFail(navigator.onLine === false ? 'No signal. Nothing is lost, try again when it is back.' : 'No answer came back. Try again.', 'net');
  } finally {
    clearTimeout(timer);
  }
  if (res.ok) return res;
  if (res.status === 401) throw new RentalFail("We couldn't check your sign-in. Try again.", 'fault');
  const { error, code, ...more } = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
  throw new RentalFail(error || 'Something went wrong. Try again.', code || (res.status >= 500 ? 'fault' : 'wrong'), more);
}

export async function readRental<K extends keyof Reads>(what: K, data: Record<string, unknown> = {}): Promise<Reads[K]> {
  return (await (await send(`/read/${what}`, { method: 'POST', json: data })).json()) as Reads[K];
}

export type Done = { id?: string; number?: number; version?: number; repeat?: boolean; warnings?: RentalCheck[]; [k: string]: unknown };
export async function doRental(action: string, commandId: string, data: Record<string, unknown>): Promise<Done> {
  return (await (await send(`/do/${action}`, { method: 'POST', json: { commandId, data } })).json()) as Done;
}

/** The owner adds Rental to the company. */
export const turnOnRental = async (gctRegistered: boolean) => (await send('/turn-on', { method: 'POST', json: { gctRegistered } })).json();

const small = (f: File) => compressImage(f, { force: true, maxDimension: 1800, maxFileSize: 1.8 * 1048576 });

export async function sendRentalFile(file: File, kind: 'photo' | 'licence' = 'photo'): Promise<{ file: string; fileUrl: string }> {
  const form = new FormData();
  form.append('file', file.type.startsWith('image/') && file.type !== 'image/png' ? await small(file) : file);
  form.append('kind', kind);
  return (await send('/files', { method: 'POST', body: form, ms: 60_000 })).json();
}

export type LicenceRead = { name: string | null; birthDate: string | null; licenceNumber: string | null; licenceClass: string | null; licenceExpiry: string | null; firstIssued: string | null; address: string | null };
export async function readLicence(front: File, back: File | null): Promise<LicenceRead> {
  const form = new FormData();
  form.append('front', await small(front));
  if (back) form.append('back', await small(back));
  return (await send('/read-licence', { method: 'POST', body: form, ms: 60_000 })).json();
}

export async function showLicence(renterId: string): Promise<{ licenceNumber: string | null; passportNumber: string | null; frontUrl: string | null; backUrl: string | null; passportUrl: string | null }> {
  return (await send(`/renters/${renterId}/licence`, { method: 'POST' })).json();
}

/** A PDF from the server, as a file to open or share. */
export async function rentalPdf(path: string, name: string): Promise<File> {
  const blob = await (await send(path, { method: 'GET', ms: 60_000 })).blob();
  return new File([blob], `${name}.pdf`, { type: 'application/pdf' });
}
