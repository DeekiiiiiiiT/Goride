/**
 * Dashboard driver order (owner's rules, 16 Dec):
 *   1. Needs you now — cash still owed, or a car assigned but not yet handed over.
 *   2. Active and driving today — most trips first.
 *   3. Active with a car.
 *   4. Active without a car.
 *   5. Inactive.
 * Ties: name A–Z, so the list never jumps around between visits.
 */
export type DriverOrderInput = {
  id: string;
  name: string;
  status: string;
  vehicleId?: string;
};

export type DriverOrderFacts = {
  tripsToday?: Record<string, number>;
  cashOwed?: Record<string, number>;
  /** Driver ids whose assigned car is still waiting for the owner to hand it over. */
  awaitingHandover?: Set<string>;
};

export function driverOrderRank(row: DriverOrderInput, facts: DriverOrderFacts): number {
  const owed = facts.cashOwed?.[row.id] ?? 0;
  if (owed > 0 || facts.awaitingHandover?.has(row.id)) return 0;
  const active = row.status.trim().toLowerCase() === 'active';
  if (!active) return 4;
  if ((facts.tripsToday?.[row.id] ?? 0) > 0) return 1;
  return row.vehicleId ? 2 : 3;
}

export function orderDrivers<T extends DriverOrderInput>(rows: T[], facts: DriverOrderFacts): T[] {
  const trips = (id: string) => facts.tripsToday?.[id] ?? 0;
  return rows
    .map((row) => ({ row, rank: driverOrderRank(row, facts) }))
    .sort((a, b) => {
      if (a.rank !== b.rank) return a.rank - b.rank;
      const byTrips = trips(b.row.id) - trips(a.row.id);
      if (byTrips !== 0) return byTrips;
      return a.row.name.localeCompare(b.row.name, 'en', { sensitivity: 'base' });
    })
    .map((x) => x.row);
}
