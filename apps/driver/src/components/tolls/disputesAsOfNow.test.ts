/**
 * Driver offline L3 (plan G2-07): a saved disputes list counts its days again on the phone.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../utils/supabase/client', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'jwt' } } }) } },
}));
vi.mock('../../utils/supabase/info', () => ({ publicAnonKey: 'anon' }));
vi.mock('../../services/apiConfig', () => ({ API_ENDPOINTS: { toll: 'https://x/fleet-toll' } }));

import { daysLeftLine, disputesAsOfNow, homeSummary, type DriverTollDispute } from './driverTollDisputes';

const base: DriverTollDispute = {
  id: 'd1',
  version: 1,
  state: 'to_send',
  tollMinor: 50000,
  paidMinor: 0,
  leftMinor: 50000,
  // Deadline: end of 24 Dec in Jamaica (UTC-5).
  deadline: '2026-12-25T04:59:59Z',
  windowDays: 9,
  daysLeft: 7,
  red: false,
};
// Noon in Jamaica.
const at = (day: string) => Date.parse(`${day}T17:00:00Z`);

describe('disputesAsOfNow', () => {
  it('leaves a fresh server answer as it came', () => {
    expect(disputesAsOfNow([base], false, at('2026-12-23'))[0]).toBe(base);
  });

  it('counts the days again from the saved deadline', () => {
    const [d] = disputesAsOfNow([base], true, at('2026-12-21'));
    expect(d.daysLeft).toBe(3);
    expect(d.red).toBe(false);
    const [e] = disputesAsOfNow([base], true, at('2026-12-23'));
    expect(e.daysLeft).toBe(1);
    expect(e.red).toBe(true);
    expect(daysLeftLine(e)).toBe('1 of 9 days left');
  });

  it('a deadline passed by the phone clock is "window ended", not "time is up", and not counted to send', () => {
    const [d] = disputesAsOfNow([base], true, at('2026-12-26'));
    expect(d.windowEndedLocal).toBe(true);
    expect(d.windowClosed).toBeUndefined();
    expect(daysLeftLine(d)).toBeNull();
    expect(homeSummary([d]).toSend).toBe(0);
  });

  it('leaves sent and server-closed rows alone', () => {
    const sent = { ...base, state: 'sent' };
    const closed = { ...base, windowClosed: true };
    const out = disputesAsOfNow([sent, closed], true, at('2026-12-26'));
    expect(out[0]).toBe(sent);
    expect(out[1]).toBe(closed);
  });
});
