import type { ServiceLine } from '../components/auth/BusinessConfigContext';

/**
 * What a Roam Fleet company runs. The server keeps the same list and has the last word
 * (supabase/functions/_shared/transportKinds.ts; transportKinds.test.ts fails if they differ).
 */
export type TransportKindId = 'rideshare' | 'delivery' | 'taxi' | 'rental' | 'trucking' | 'shipping';
/** Kinds a new company can pick today, by the word kept in the company's service lines. */
export type OpenKindId = Extract<TransportKindId, ServiceLine>;

export const TRANSPORT_KINDS: readonly { id: TransportKindId; label: string; open: boolean }[] = [
  { id: 'rideshare', label: 'Rideshare', open: true },
  { id: 'delivery', label: 'Delivery', open: false },
  { id: 'taxi', label: 'Taxi', open: false },
  { id: 'rental', label: 'Rental', open: false },
  { id: 'trucking', label: 'Trucking', open: false },
  { id: 'shipping', label: 'Shipping', open: false },
];

export const DEFAULT_KIND: OpenKindId = 'rideshare';

/** A kind that can be picked today, or null (coming soon, unknown, or nothing). */
export function openKind(value: unknown): OpenKindId | null {
  return TRANSPORT_KINDS.some((k) => k.open && k.id === value) ? (value as OpenKindId) : null;
}

export const kindLabel = (id: TransportKindId): string => TRANSPORT_KINDS.find((k) => k.id === id)?.label ?? '';
