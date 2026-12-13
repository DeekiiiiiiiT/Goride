import { describe, expect, it, vi } from 'vitest';
vi.mock('./api', () => ({ fetchWithRetry: vi.fn() }));
vi.mock('../utils/authHeaders', () => ({ getInventoryAuthHeaders: vi.fn() }));
vi.mock('./apiConfig', () => ({ API_ENDPOINTS: { fleetOps: '' } }));
import { cardLine, driverPays, type DriverWorkOrder } from './serviceWorkOrdersApi';

const base = { status: 'approved', payMethod: 'money_to_driver', approvedTotal: 12000, driverAmount: 0, askingAbout: [], finalSent: null, owedToYou: null } as unknown as DriverWorkOrder;

describe('driver work order card', () => {
  it('says to wait for the money before paying', () => {
    expect(cardLine({ ...base, money: { amount: 12000, sentAt: null, receivedAt: null, notReceivedAt: null } }).title).toBe('Approved');
    expect(cardLine({ ...base, money: { amount: 12000, sentAt: '2026-12-12T10:00:00Z', receivedAt: null, notReceivedAt: null } }).title).toBe('Money on the way');
  });
  it('asks what he paid only when he pays the shop', () => {
    expect(driverPays(base)).toBe(12000);
    expect(driverPays({ ...base, payMethod: 'fleet_pays_shop' })).toBeNull();
    expect(driverPays({ ...base, payMethod: 'split', driverAmount: 4000 })).toBe(4000);
  });
});
