/**
 * Packages (docs/plans/fleet-packages.md): one picture and colour for each feature and each package, and how money
 * and days are written. Roam Fleet Admin and Roam Fleet both use these, so a feature looks the same everywhere.
 */
export type FeatureLook = { icon: string; ink: string; tint: string; short?: string };

export const FEATURE_LOOK: Record<string, FeatureLook> = {
  base: { icon: 'home', ink: '#334155', tint: '#f1f5f9' },
  fuel: { icon: 'local_gas_station', ink: '#ea580c', tint: '#ffedd5' },
  tolls: { icon: 'toll', ink: '#0284c7', tint: '#e0f2fe' },
  driver_pay: { icon: 'account_balance_wallet', ink: '#059669', tint: '#d1fae5' },
  expenses: { icon: 'receipt_long', ink: '#e11d48', tint: '#ffe4e6' },
  maintenance: { icon: 'build', ink: '#d97706', tint: '#fef3c7' },
  inventory: { icon: 'inventory_2', ink: '#92400e', tint: '#fdf0e0' },
  bank_cards: { icon: 'account_balance', ink: '#4f46e5', tint: '#e0e7ff' },
  statements: { icon: 'bar_chart', ink: '#7c3aed', tint: '#ede9fe' },
  emailed_reports: { icon: 'mail', ink: '#0891b2', tint: '#cffafe' },
  gas_card_updates: { icon: 'credit_card', ink: '#4d7c0f', tint: '#ecfccb', short: 'Gas card updates' },
  tracking: { icon: 'location_on', ink: '#0d9488', tint: '#ccfbf1' },
  rental: { icon: 'key', ink: '#c026d3', tint: '#fae8ff' },
  reads: { icon: 'photo_camera', ink: '#4338ca', tint: '#e0e7ff' },
  custom: { icon: 'star', ink: '#1d4ed8', tint: '#dbeafe' },
};
export const FEATURE_ORDER = ['base', 'fuel', 'tolls', 'driver_pay', 'expenses', 'maintenance', 'inventory', 'bank_cards', 'statements', 'emailed_reports', 'gas_card_updates', 'tracking', 'rental'];
export const lookOf = (key: string): FeatureLook => FEATURE_LOOK[key] ?? { icon: 'widgets', ink: '#334155', tint: '#f1f5f9' };
export const shortName = (key: string, name: string) => lookOf(key).short ?? name;

const KNOWN_LIDS: Record<string, [string, string]> = {
  custom: ['#1e3a8a', '#0369a1'],
  starter: ['#0ea5e9', '#22d3ee'],
  standard: ['#0d9488', '#0ea5e9'],
  complete: ['#4f46e5', '#8b5cf6'],
  'rental starter': ['#c026d3', '#fb7185'],
  'rental standard': ['#a21caf', '#e879f9'],
  'rental complete': ['#7e22ce', '#db2777'],
};
const OTHER_LIDS: [string, string][] = [['#be185d', '#f472b6'], ['#15803d', '#65a30d'], ['#b45309', '#f59e0b'], ['#1d4ed8', '#38bdf8'], ['#7e22ce', '#c084fc']];
/** The same package keeps its colour everywhere; a new one gets its own. */
export function lidColours(name: string, staffOnly = false): [string, string] {
  if (staffOnly) return ['#334155', '#64748b'];
  const key = name.trim().toLowerCase().replace(/^rideshare /, '');
  if (KNOWN_LIDS[key]) return KNOWN_LIDS[key];
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return OTHER_LIDS[h % OTHER_LIDS.length];
}
export const hasLid = (name: string) => Object.keys(KNOWN_LIDS).includes(name.trim().toLowerCase().replace(/^rideshare /, ''));
/** A little shade behind the white name keeps it readable on the light lids. */
export const lidCss = (name: string, staffOnly = false, centre = false) => `linear-gradient(90deg, ${centre ? 'rgba(15,23,42,0.04), rgba(15,23,42,0.24) 35% 65%, rgba(15,23,42,0.04)' : 'rgba(15,23,42,0.22), rgba(15,23,42,0.04) 70%'}), linear-gradient(135deg, ${lidColours(name, staffOnly).join(', ')})`;

/** J$1,000, or with cents only when there are some. */
export const jmd = (minor: number) => `${minor < 0 ? '-' : ''}J$${(Math.abs(minor) / 100).toLocaleString('en-US', { minimumFractionDigits: minor % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
export const NO_PRICE = 'No price yet';
export const CHARGED_BY: Record<string, { label: string; each: string; icon: string }> = {
  company: { label: 'Company', each: '', icon: 'business' },
  car: { label: 'Car', each: ' a car', icon: 'directions_car' },
  tracked_car: { label: 'Tracked car', each: ' a tracked car', icon: 'location_on' },
  card: { label: 'Card', each: ' a card', icon: 'credit_card' },
};
export const perVehicle = (minor: number | null | undefined) => (minor == null ? NO_PRICE : `${jmd(minor)} a vehicle`);
export const SERVICE_NAME: Record<string, string> = { rideshare: 'Rideshare', rental: 'Rental', rush_delivery: 'Delivery' };
export const SERVICE_ICON: Record<string, string> = { rideshare: 'directions_car', rental: 'car_rental', rush_delivery: 'inventory_2' };
/** "Rental Starter": each service has its own three packages, so a package is named with its service. */
export const packName = (p: { name: string; serviceLine?: string | null }) => (p.serviceLine ? `${SERVICE_NAME[p.serviceLine]} ${p.name}` : p.name);
/** A company with both services is on one level, so its plan is just "Starter". */
export const planName = (name: string, lines: { serviceLine: string | null }[]) => (lines.length === 1 ? packName({ name, serviceLine: lines[0].serviceLine }) : name);

const TZ = 'America/Jamaica';
/** Today in Jamaica, as 2027-01-31. */
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ });
/** The last day of a stopped plan has passed. True from midnight, before the hourly run has said so. */
export const hasStopped = (stopsOn: string | null | undefined) => !!stopsOn && stopsOn < today();
const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
const at = (v: string) => (isDay(v) ? new Date(`${v}T12:00:00-05:00`) : new Date(v));
const parts = (v: string, o: Intl.DateTimeFormatOptions) => at(v).toLocaleDateString('en-GB', { ...o, timeZone: TZ }).replace(',', '');
/** Mon 18 Jan, with the year only when it's more than half a year away. */
export const dayWords = (v: string) => parts(v, { weekday: 'short', day: 'numeric', month: 'short', ...(Math.abs(at(v).getTime() - Date.now()) < 183 * 86_400_000 ? {} : { year: 'numeric' }) });
/** Monday 18 January */
export const longDay = (v: string) => parts(v, { weekday: 'long', day: 'numeric', month: 'long' });
/** 21 January, for a sentence. */
export const plainDay = (v: string) => parts(v, { day: 'numeric', month: 'long', ...(Math.abs(at(v).getTime() - Date.now()) < 183 * 86_400_000 ? {} : { year: 'numeric' }) });
/** 28 Dec to 3 Jan, for the week starting on this Monday. */
export function weekWords(monday: string) {
  const end = new Date(at(monday).getTime() + 6 * 86_400_000).toISOString();
  const same = parts(monday, { month: 'short' }) === parts(end, { month: 'short' });
  return `${parts(monday, same ? { day: 'numeric' } : { day: 'numeric', month: 'short' })} to ${parts(end, { day: 'numeric', month: 'short' })}`;
}
/** Today, 8:15 AM, or the day. */
export function askedWords(v: string) {
  const key = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: TZ });
  return key(at(v)) === key(new Date()) ? `Today, ${at(v).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: TZ })}` : dayWords(v);
}
export const many = (n: number, one: string, more = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : more}`;
export const companies = (n: number) => many(n, 'company', 'companies');
/** "2 weeks still open", "1 driver owes J$3,200": what has to finish before a feature goes. */
export function mustFinish(w: { openWeeks: number; driversOwing: number; owing?: number }): { icon: string; words: string }[] {
  return [
    ...(w.openWeeks > 0 ? [{ icon: 'calendar_month', words: `${many(w.openWeeks, 'week')} still open` }] : []),
    ...(w.driversOwing > 0 ? [{ icon: 'account_balance_wallet', words: `${many(w.driversOwing, 'driver')} ${w.driversOwing === 1 ? 'owes' : 'owe'}${w.owing ? ` ${jmd(Math.round(w.owing * 100))}` : ''}` }] : []),
  ];
}
