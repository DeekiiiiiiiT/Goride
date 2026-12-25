/** GET fleet-ops/driver-balances (supabase/functions/_fleet-server/driver_balances_routes.ts). */
export interface DriverGasCard {
  left: number | null;
  limit: number | null;
  every: 'day' | 'week' | 'month' | 'year' | null;
  used: number | null;
  state: 'ok' | 'low' | 'empty' | 'off' | 'no_limit' | 'unknown';
  updatedAt: string | null;
}
export interface DriverTollTag {
  balance: number | null;
  ending: string;
  state: 'ok' | 'low' | 'empty' | 'unknown';
  updatedAt: string | null;
}
export interface DriverBalances {
  gasCard: DriverGasCard | null;
  tollTag: DriverTollTag | null;
}
