import { describe, expect, it } from 'vitest';
import { expectedClaimServiceLine } from './fuelClaimServiceLine';

const phone = { captureId: 'cap-1', photoFirst: true };

describe('expectedClaimServiceLine', () => {
  it('car with one line wins', () => {
    expect(
      expectedClaimServiceLine(
        { vehicleId: 'v1', driverId: 'd1', metadata: phone },
        {
          vehicles: [{ id: 'v1', serviceLines: ['rush_delivery'] }],
          drivers: [{ id: 'd1', serviceLines: ['rideshare'] }],
        },
      ),
    ).toEqual({ line: 'rush_delivery', from: 'car' });
  });

  it('car with two lines falls to the driver', () => {
    expect(
      expectedClaimServiceLine(
        { vehicleId: 'v1', driverId: 'd1' },
        {
          vehicles: [{ id: 'v1', serviceLines: ['rideshare', 'rush_delivery'] }],
          drivers: [{ driverId: 'd1', service_lines: ['rush_delivery'] }],
        },
      ),
    ).toEqual({ line: 'rush_delivery', from: 'driver' });
  });

  it('company with one line', () => {
    expect(expectedClaimServiceLine({ vehicleId: 'v1' }, { orgLines: ['rideshare'] })).toEqual({
      line: 'rideshare',
      from: 'company',
    });
  });

  it('driver app fill with nothing known is Rideshare', () => {
    expect(
      expectedClaimServiceLine(
        { vehicleId: 'v1', driverId: 'd1', metadata: phone },
        { vehicles: [{ id: 'v1', serviceLines: [] }], orgLines: ['rideshare', 'rush_delivery'] },
      ),
    ).toEqual({ line: 'rideshare', from: 'driver_app' });
  });

  it('office-typed fill with nothing known asks', () => {
    expect(
      expectedClaimServiceLine(
        { vehicleId: 'v1', metadata: { source: 'Manual', captureId: 'x' } },
        { orgLines: ['rideshare', 'rush_delivery'] },
      ),
    ).toEqual({ line: null, from: null });
  });
});
