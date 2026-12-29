import { geoFetch } from '../geoClient';

export type ImportRow = {
  pcode: string;
  name?: string;
  matched?: boolean;
  /** A small community: its border is added on the map, never from a file of many. */
  small?: boolean;
  level?: number | null;
  valid?: boolean;
  area_change_pct?: number | null;
  outside_parent_pct?: number | null;
  overlap_pct?: number | null;
};

export type ImportRun = {
  id: string;
  file_name: string | null;
  counts: { matched?: number; unknown?: number; broken?: number; drafts_saved?: number };
  errors?: string[];
  report?: ImportRow[];
  dry_run?: boolean;
  file_hash?: string | null;
  created_at: string;
  /** Drafts from this file that are not live yet. */
  drafts?: ImportDraft[];
};

export type ImportDraft = { pcode: string; name: string; level: number; version_id: string };

export type QualityIssue = {
  pcode: string;
  name: string;
  admin_level: number;
  issue: string;
  severity?: string;
};

export function importChip(broken: number, unknown: number): { label: string; tone: 'red' | 'amber' | 'green' } {
  if (broken > 0) return { label: `${broken} broken`, tone: 'red' };
  if (unknown > 0) return { label: `${unknown} unknown`, tone: 'amber' };
  return { label: 'All matched', tone: 'green' };
}

/** A checked file can become drafts once, and only when no area in it is broken. */
export function canSaveDrafts(run: Pick<ImportRun, 'counts' | 'dry_run'>): boolean {
  return Boolean(run.dry_run && !run.counts.broken && !run.counts.drafts_saved && run.counts.matched);
}

/** The areas in a chosen map file. Codes may come as "PCODE" or "pcode". */
export function readMapFile(text: string): unknown[] {
  let parsed: { type?: string; features?: unknown[]; coordinates?: unknown; geometry?: unknown };
  try { parsed = JSON.parse(text); } catch { throw new Error("That isn't a map file"); }
  const list = Array.isArray(parsed?.features) ? parsed.features : parsed?.geometry ? [parsed] : [];
  if (!list.length) throw new Error('This file has no areas');
  return list.map((item) => {
    const area = item as { pcode?: string; properties?: Record<string, unknown> };
    const code = area.pcode ?? area.properties?.pcode ?? area.properties?.PCODE;
    return code ? { ...area, pcode: String(code).trim() } : area;
  });
}

export type FileRow = ImportRow & { state: 'good' | 'unknown' | 'broken' };
/** Broken first, then unknown, then good: the rows that need work are on top. */
export function fileRows(report: ImportRow[] | null | undefined): FileRow[] {
  const order = { broken: 0, unknown: 1, good: 2 };
  return (report || []).map((row): FileRow => ({ ...row, state: !row.matched ? 'unknown' : row.valid ? 'good' : 'broken' })).sort((a, b) => order[a.state] - order[b.state]);
}

export async function fileHash(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const buf = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(buf)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function publishInOrder<T extends { pcode: string; level: number }>(
  areas: T[],
  publish: (area: T) => Promise<void>,
): Promise<{ live: string[]; stopped: string | null; error: string | null }> {
  const ordered = [...areas].sort((a, b) => a.level - b.level);
  const live: string[] = [];
  for (const area of ordered) {
    try {
      await publish(area);
      live.push(area.pcode);
    } catch (reason) {
      return { live, stopped: area.pcode, error: reason instanceof Error ? reason.message : 'Publish stopped' };
    }
  }
  return { live, stopped: null, error: null };
}

export function fetchRuns(token: string): Promise<ImportRun[]> {
  return geoFetch(token, '/geo/imports').then((body) => (body.runs as ImportRun[]) ?? []);
}

export function fetchRun(token: string, id: string): Promise<ImportRun> {
  return geoFetch(token, `/geo/imports/${id}`).then((body) => body.run as ImportRun);
}

export function checkFile(token: string, fileName: string, hash: string, features: unknown[]) {
  return geoFetch(token, '/geo/import', {
    method: 'POST',
    body: JSON.stringify({ file_name: fileName, file_hash: hash, features, dry_run: true }),
  });
}

export function saveDrafts(token: string, runId: string) {
  return geoFetch(token, `/geo/imports/${runId}/drafts`, { method: 'POST', body: '{}' });
}

export function fetchQuality(token: string): Promise<QualityIssue[]> {
  return geoFetch(token, '/geo/quality').then((body) => (body.issues as QualityIssue[]) ?? []);
}
