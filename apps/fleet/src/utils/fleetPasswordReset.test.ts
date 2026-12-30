/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const phone = vi.hoisted(() => ({ on: true }));
vi.mock('@roam/types', () => ({ isNativeCapacitorPlatform: () => phone.on }));

import { FLEET_NATIVE_RESET_LINK as LINK, fleetResetAppLink, isFleetResetLink, openFleetResetLink } from './fleetPasswordReset';

const replace = vi.fn();
beforeEach(() => {
  phone.on = true;
  localStorage.clear();
  replace.mockClear();
  Object.defineProperty(window, 'location', { value: { replace }, writable: true });
});

describe('reset links in the Fleet phone app', () => {
  it('the email opens the app from the phone, and the website from the website', () => {
    expect(fleetResetAppLink()).toBe('co.roamenterprise.fleet://login/reset-password');
    phone.on = false;
    expect(fleetResetAppLink()).toBeUndefined();
  });

  it('knows a reset link from a sign-in link', () => {
    expect(isFleetResetLink(`${LINK}?code=1`)).toBe(true);
    expect(isFleetResetLink(LINK)).toBe(true);
    expect(isFleetResetLink('co.roamenterprise.fleet://login?code=1')).toBe(false);
    expect(isFleetResetLink(`${LINK}-other?code=1`)).toBe(false);
  });

  it('opens Choose a new password with the code', () => {
    openFleetResetLink(`${LINK}?code=abc-1`, 'open');
    expect(replace).toHaveBeenCalledWith('/reset-password?code=abc-1');
  });

  it.each([['an ended link', '#error=access_denied&error_code=otp_expired'], ['a sign-in inside the link', '#access_token=a&refresh_token=b&type=recovery']])(
    'shows the link has expired for %s',
    (_name, rest) => {
      openFleetResetLink(`${LINK}${rest}`, 'open');
      expect(replace).toHaveBeenCalledWith('/reset-password?error=access_denied');
    },
  );

  it('is not opened again when the phone hands the same starting link over, but is when tapped again', () => {
    openFleetResetLink(`${LINK}?code=1`, 'launch');
    openFleetResetLink(`${LINK}?code=1`, 'launch');
    expect(replace).toHaveBeenCalledTimes(1);
    openFleetResetLink(`${LINK}?code=1`, 'open');
    expect(replace).toHaveBeenCalledTimes(2);
  });

  it('a newer link is not replaced by the old one that started the app', () => {
    openFleetResetLink(`${LINK}?code=old`, 'launch');
    openFleetResetLink(`${LINK}?code=new`, 'open');
    openFleetResetLink(`${LINK}?code=old`, 'launch');
    expect(replace).toHaveBeenCalledTimes(2);
    expect(replace).toHaveBeenLastCalledWith('/reset-password?code=new');
  });
});
