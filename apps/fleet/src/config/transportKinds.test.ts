/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TRANSPORT_KINDS as SERVER_KINDS } from '../../../../supabase/functions/_shared/transportKinds';
import { openKind, TRANSPORT_KINDS } from './transportKinds';
import { clearSignupKind, savedSignupKind, saveSignupKind } from '../utils/signupKind';

describe('what a fleet runs', () => {
  it('the website and the server hold the same list', () => {
    expect(TRANSPORT_KINDS.map((k) => ({ ...k }))).toEqual(
      SERVER_KINDS.map((k) => ({ id: k.id, label: k.label, open: k.line !== null })),
    );
  });

  it('Rideshare and Rental can be picked, the rest are coming soon', () => {
    expect(openKind('rideshare')).toBe('rideshare');
    expect(openKind('rental')).toBe('rental');
    for (const v of ['delivery', 'rush_delivery', 'taxi', 'trucking', 'shipping', 'junk', '', null, undefined, {}]) {
      expect(openKind(v)).toBeNull();
    }
  });
});

describe('the pick while away at Google', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('is kept, then forgotten when cleared', () => {
    saveSignupKind('rideshare');
    expect(savedSignupKind()).toBe('rideshare');
    clearSignupKind();
    expect(savedSignupKind()).toBeNull();
  });

  it('is asked again after an hour', () => {
    vi.useFakeTimers();
    saveSignupKind('rideshare');
    vi.advanceTimersByTime(59 * 60_000);
    expect(savedSignupKind()).toBe('rideshare');
    vi.advanceTimersByTime(2 * 60_000);
    expect(savedSignupKind()).toBeNull();
  });

  it('changed by hand or broken: asked again', () => {
    for (const bad of ['{"kind":"taxi","at":' + Date.now() + '}', '{"kind":"rideshare"}', '{"kind":"rideshare","at":9e15}', 'x', '3']) {
      localStorage.setItem('roam_fleet_signup_kind', bad);
      expect(savedSignupKind(), bad).toBeNull();
    }
  });

  it('storage blocked: nothing breaks', () => {
    const no = () => { throw new Error('blocked'); };
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(no);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(no);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(no);
    saveSignupKind('rideshare');
    expect(savedSignupKind()).toBeNull();
    clearSignupKind();
  });
});
