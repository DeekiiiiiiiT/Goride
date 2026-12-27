/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FuelFinalizeStep } from './FuelFinalizeStep';

describe('FuelFinalizeStep render', () => {
  it('shows primary Fix stop-to-stop blockers and demotes Integrity', async () => {
    const user = userEvent.setup();
    const onFix = vi.fn();
    const onIntegrity = vi.fn();
    render(
      <FuelFinalizeStep
        periodLocked={false}
        exceptionBlockers={[]}
        plateByVehicleId={{}}
        exceptionBusyId={null}
        onAcceptException={async () => undefined}
        hasBlockingWarnings={false}
        hasExceptionBlockers={false}
        financeWarningAcknowledged={false}
        onFinanceWarningChange={() => undefined}
        settlementRows={[]}
        closableBlockMessages={[
          'Blocked — trip/adjustment km exceed odometer movement (OVER-LOG)',
          'Blocked — odometer readings between fills look wrong or out of order',
        ]}
        stopToStopSummary="3 fill windows on 5179KZ have trip/adjustment km larger than the odometer moved."
        onFixStopToStop={onFix}
        onOpenIntegrityStopToStop={onIntegrity}
      />,
    );

    expect(screen.getByText(/3 fill windows on 5179KZ/i)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Fix stop-to-stop blockers/i }));
    expect(onFix).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole('button', { name: /Open in Fuel Integrity \(advanced\)/i }),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Open stop-to-stop gap detail/i })).toBeNull();
  });
});
