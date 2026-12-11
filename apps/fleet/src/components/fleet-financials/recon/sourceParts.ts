/**
 * Upload inputs (step 1) as parts, one card at a time (Stitch `stitch_roam_fleet_upload_inputs`).
 * Pure helpers: which file goes in which part, and each part's status.
 */
import type { ReconRunSource } from '../../../services/reconApi';

export type SourcePartId = 'uber' | 'indrive' | 'deliveries' | 'tolls' | 'fuel' | 'check';

export type SourcePartTone = 'done' | 'missing' | 'waiting' | 'locked';

export type SourcePartStatus = { tone: SourcePartTone; label: string };

export type SourcePart = {
  id: SourcePartId;
  short: string;
  title: string;
  subtitle: string;
  sources: ReconRunSource[];
  status: SourcePartStatus;
};

const PART_DEFS: Array<{ id: Exclude<SourcePartId, 'check'>; short: string; title: string; subtitle: string; ids: string[] }> = [
  {
    id: 'uber',
    short: 'Uber',
    title: 'Uber',
    subtitle: "Uber's weekly reports for every Uber driver. They bring in trips, earnings and Uber's toll paybacks.",
    ids: ['uber_bundle', 'uber_activity_timeline'],
  },
  {
    id: 'indrive',
    short: 'InDrive',
    title: 'InDrive',
    subtitle: 'InDrive trips for every InDrive driver this week.',
    ids: ['indrive_trips'],
  },
  {
    id: 'deliveries',
    short: 'Deliveries',
    title: 'Deliveries',
    subtitle: 'Rush deliveries and cash collected on delivery. Roam fills these in from the apps.',
    ids: ['rush_deliveries', 'cod_remittance'],
  },
  {
    id: 'tolls',
    short: 'Tolls',
    title: 'Tolls',
    subtitle: 'Your toll tag account statements. Roam uses them to find every toll and who pays it.',
    ids: ['toll_usage', 'toll_topup', 'cash_tolls'],
  },
  {
    id: 'fuel',
    short: 'Fuel',
    title: 'Fuel',
    subtitle: 'Your gas card statement and any cash fuel your drivers logged.',
    ids: ['fuel_card_roam', 'fuel_card_self', 'cash_fuel'],
  },
];

/** Where each file comes from — shown under the file name. */
export const SOURCE_HELP: Record<string, string> = {
  uber_bundle: 'From the Uber fleet dashboard, Monday to Sunday.',
  uber_activity_timeline: 'Helps Roam place tolls on the right trip.',
  indrive_trips: 'From the InDrive app. Or the driver logs each day’s trips in the Roam driver app.',
  roam_trips: 'Trips taken in the Roam app. Nothing to upload.',
  toll_usage: 'From your toll tag account website, Monday to Sunday.',
  toll_topup: 'From the same toll tag account website.',
  cash_tolls: 'Tolls drivers paid in cash and logged in the Roam driver app. Nothing to upload — they appear here on their own.',
  fuel_card_roam: 'Roam sends this file for you. You don’t upload it.',
  fuel_card_self: 'Your own gas card company’s statement, Monday to Sunday.',
  cash_fuel: 'Fills drivers paid in cash and logged with a receipt photo in the Roam driver app.',
  rush_deliveries: 'Deliveries done in the Roam apps. Nothing to upload.',
  cod_remittance: 'Cash collected on delivery. Shown for your information.',
};

const BLOCKING = new Set(['missing', 'partial', 'waiting_external']);

export function isBlockingSource(s: ReconRunSource): boolean {
  return s.requirement === 'required' && BLOCKING.has(s.status);
}

/** A required file not in yet, and not one Roam sends. */
export function isMissingSource(s: ReconRunSource, pendingUnits = 0): boolean {
  if (!isBlockingSource(s)) return false;
  if (s.status === 'waiting_external' || s.kind === 'external_dependency') return false;
  return !isReadingSource(s, pendingUnits);
}

/** Uploaded, but the week's numbers are still being worked out. */
export function isReadingSource(s: ReconRunSource, pendingUnits = 0): boolean {
  return Boolean(s.lastUpload) && BLOCKING.has(s.status) && pendingUnits > 0;
}

export function isWaitingOnRoam(s: ReconRunSource): boolean {
  return (
    s.requirement === 'required'
    && BLOCKING.has(s.status)
    && (s.status === 'waiting_external' || s.kind === 'external_dependency')
  );
}

function partStatus(sources: ReconRunSource[], problems: number, pendingUnits: number): SourcePartStatus {
  const missing = sources.filter((s) => isMissingSource(s, pendingUnits)).length;
  if (missing > 0) return { tone: 'missing', label: `${missing} missing` };
  if (sources.some(isWaitingOnRoam)) return { tone: 'waiting', label: 'Waiting on Roam' };
  if (sources.some((s) => isReadingSource(s, pendingUnits))) return { tone: 'waiting', label: 'Reading file…' };
  if (problems > 0) return { tone: 'waiting', label: `${problems} to fix` };
  return { tone: 'done', label: 'Done' };
}

/**
 * The parts for this week. Parts with no file for this line are left out; any file not in a part
 * (Roam app trips) is listed on the last card. `problemsBySource` = toll rows still to fix.
 */
export function buildSourceParts(
  applicable: ReconRunSource[],
  problemsBySource: Record<string, number> = {},
  pendingUnits = 0,
): SourcePart[] {
  const parts: SourcePart[] = [];
  for (const def of PART_DEFS) {
    const sources = def.ids
      .map((id) => applicable.find((s) => s.id === id))
      .filter((s): s is ReconRunSource => Boolean(s))
      // Required first, optional after.
      .sort((a, b) => Number(a.requirement !== 'required') - Number(b.requirement !== 'required'));
    if (sources.length === 0) continue;
    const problems = sources.reduce((n, s) => n + (problemsBySource[s.id] ?? 0), 0);
    parts.push({ ...def, sources, status: partStatus(sources, problems, pendingUnits) });
  }
  const ready = !applicable.some(isBlockingSource);
  parts.push({
    id: 'check',
    short: 'Check',
    title: 'Check and continue',
    subtitle: 'Every required file for this week in one place.',
    sources: applicable,
    status: ready ? { tone: 'done', label: 'Ready' } : { tone: 'locked', label: 'Not ready' },
  });
  return parts;
}

/** Opens on the first part with a required file missing; if all are in, on the last card. */
export function firstOpenSourcePart(parts: SourcePart[]): number {
  const i = parts.findIndex((p) => p.id !== 'check' && p.status.tone === 'missing');
  return i >= 0 ? i : parts.length - 1;
}

export function partIdForSource(sourceId: string): SourcePartId {
  return PART_DEFS.find((d) => d.ids.includes(sourceId))?.id ?? 'check';
}

export type DayState = 'in' | 'none' | 'empty';

export function dayState(v: string | undefined): DayState {
  if (v === 'covered' || v === 'covered_over_attest') return 'in';
  if (v === 'zero_attested') return 'none';
  return 'empty';
}

/** "All 7 days in" · "6 of 7 days in · Mon has nothing" · "2 days in · 5 marked no activity". */
export function weekStripSummary(days: Array<{ label: string; state: DayState }>): string {
  const inDays = days.filter((d) => d.state === 'in').length;
  const none = days.filter((d) => d.state === 'none').length;
  const empty = days.filter((d) => d.state === 'empty');
  if (inDays === days.length) return `All ${days.length} days in`;
  const parts = [none > 0 ? `${inDays} ${inDays === 1 ? 'day' : 'days'} in` : `${inDays} of ${days.length} days in`];
  if (none > 0) parts.push(`${none} marked no activity`);
  if (empty.length > 0 && empty.length <= 2 && inDays + none > 0) {
    parts.push(`${empty.map((d) => d.label).join(', ')} ${empty.length === 1 ? 'has' : 'have'} nothing`);
  }
  return parts.join(' · ');
}
