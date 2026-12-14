import { describe, expect, it, vi } from 'vitest';

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' },
  registerPlugin: () => ({}),
}));
vi.mock('../../utils/supabase/client', () => ({ supabase: {}, supabaseRecovery: {} }));

import { friendlySignInError } from '../auth/DriverLoginPage';
import { formatCountdown } from '../auth/DriverEmailConfirmScreen';
import { DRIVER_PASSWORD_MIN } from '../auth/DriverEmailSignupForm';
import { formatNational, joinErrorMessage, providerName, userSignedInWithApple } from './setup/DriverSetupFlow';
import { isAllowedDob, latestAllowedDob } from './setup/DobSheet';
import { socialSignInErrorMessage } from '../../utils/driverSocialAuth';
import {
  DRIVER_NATIVE_RESET_CALLBACK,
  driverResetRedirectUrl,
  isDriverNativeResetUrl,
} from '../../utils/driverPasswordReset';

describe('friendlySignInError', () => {
  it('puts a wrong password under the Password field', () => {
    expect(friendlySignInError('Invalid login credentials')).toEqual({
      field: 'password',
      message: "That email and password don't match. Check them and try again.",
    });
  });
  it('explains an unconfirmed email, rate limits and network errors in plain words', () => {
    expect(friendlySignInError('Email not confirmed').message).toMatch(/Confirm your email/);
    expect(friendlySignInError('Too many requests').message).toMatch(/Too many tries/);
    expect(friendlySignInError('Failed to fetch').message).toMatch(/connection/);
  });
  it('never shows raw codes for anything else', () => {
    const r = friendlySignInError('AuthApiError 500 xyz');
    expect(r.field).toBe('general');
    expect(r.message).not.toMatch(/500|AuthApiError/);
  });
});

describe('formatCountdown', () => {
  it('shows minutes and two-digit seconds', () => {
    expect(formatCountdown(45)).toBe('0:45');
    expect(formatCountdown(5)).toBe('0:05');
    expect(formatCountdown(65)).toBe('1:05');
    expect(formatCountdown(0)).toBe('0:00');
  });
});

describe('password rule', () => {
  it('is 8 characters everywhere', () => {
    expect(DRIVER_PASSWORD_MIN).toBe(8);
  });
});

describe('formatNational', () => {
  it('groups a 10-digit number as 876 555 0142', () => {
    expect(formatNational('8765550142')).toBe('876 555 0142');
    expect(formatNational('876')).toBe('876');
    expect(formatNational('87655')).toBe('876 55');
  });
  it('leaves longer numbers as typed', () => {
    expect(formatNational('447911123456')).toBe('447911123456');
  });
});

describe('providerName', () => {
  it('uses saved first and last name first', () => {
    expect(providerName({ user_metadata: { first_name: 'Ana', last_name: 'Reid', full_name: 'X Y' } })).toEqual({
      first: 'Ana',
      last: 'Reid',
    });
  });
  it('splits a full name from Google or Apple', () => {
    expect(providerName({ user_metadata: { full_name: 'Ana Maria Reid' } })).toEqual({ first: 'Ana', last: 'Maria Reid' });
  });
  it('ignores an email used as a name, or no name at all (Apple hid it)', () => {
    expect(providerName({ user_metadata: { name: 'abc@privaterelay.appleid.com' } })).toEqual({ first: '', last: '' });
    expect(providerName({ user_metadata: {} })).toEqual({ first: '', last: '' });
    expect(providerName(null)).toEqual({ first: '', last: '' });
  });
});

describe('userSignedInWithApple', () => {
  it('spots an Apple identity or provider', () => {
    expect(userSignedInWithApple({ identities: [{ provider: 'apple' }] as never, app_metadata: {} })).toBe(true);
    expect(userSignedInWithApple({ identities: [], app_metadata: { provider: 'apple' } })).toBe(true);
    expect(userSignedInWithApple({ identities: [{ provider: 'email' }] as never, app_metadata: { provider: 'email' } })).toBe(false);
  });
});

describe('date of birth', () => {
  const today = new Date(2026, 11, 14);
  it('allows exactly 18 years ago and earlier', () => {
    expect(latestAllowedDob(today)).toEqual(new Date(2008, 11, 14));
    expect(isAllowedDob(new Date(2008, 11, 14), today)).toBe(true);
    expect(isAllowedDob(new Date(1990, 0, 1), today)).toBe(true);
  });
  it('refuses anyone under 18', () => {
    expect(isAllowedDob(new Date(2008, 11, 15), today)).toBe(false);
    expect(isAllowedDob(new Date(2015, 5, 1), today)).toBe(false);
  });
});

describe('joinErrorMessage', () => {
  it('gives a friendly message for each case', () => {
    expect(joinErrorMessage('invite_code', 'Invalid code')).toMatch(/invite code didn't work/);
    expect(joinErrorMessage('fleet_tag', 'not found')).toMatch(/couldn't find a fleet/);
    expect(joinErrorMessage('fleet_tag', 'request already exists')).toMatch(/already asked/);
    expect(joinErrorMessage('invite_code', 'Failed to fetch')).toMatch(/connection/);
  });
});

describe('socialSignInErrorMessage', () => {
  it('stays quiet when the driver cancels', () => {
    expect(socialSignInErrorMessage('apple', new Error('The user canceled the authorization attempt'))).toBeNull();
    expect(socialSignInErrorMessage('apple', new Error('error 1001'))).toBeNull();
  });
  it('says plainly when Apple is not switched on yet', () => {
    expect(socialSignInErrorMessage('apple', new Error('Unsupported provider: provider is not enabled'))).toMatch(
      /Apple sign-in isn't switched on yet/,
    );
  });
  it('falls back to a friendly line', () => {
    expect(socialSignInErrorMessage('google', new Error('boom'))).toMatch(/with Google/);
  });
});

describe('reset link', () => {
  it('uses the website reset page on the web, not https://localhost', () => {
    vi.stubGlobal('window', { location: { origin: 'https://driver.example.test' } });
    try {
      expect(driverResetRedirectUrl()).toBe('https://driver.example.test/reset-password');
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('recognises the phone app reset link', () => {
    expect(DRIVER_NATIVE_RESET_CALLBACK).toBe('co.roamenterprise.driver://login/reset-password');
    expect(isDriverNativeResetUrl('co.roamenterprise.driver://login/reset-password?code=abc')).toBe(true);
    expect(isDriverNativeResetUrl('co.roamenterprise.driver://login?code=abc')).toBe(false);
  });
});
