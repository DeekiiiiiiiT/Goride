/**
 * @vitest-environment jsdom
 *
 * "Save and sign in" must hand the reset session to the app WITHOUT cancelling it on the
 * server (signOut() on the recovery client would revoke the very session just handed over).
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const { inviteLinkSession, recoveryLinkSession, openRecoveryLink, recoveryAuth, setSession, session, acceptAdminInvite } = vi.hoisted(() => {
  const session = { access_token: 'a', refresh_token: 'r', user: { email: 'deeki@islandcabs.com', app_metadata: {} as Record<string, unknown> } };
  return {
    session,
    inviteLinkSession: vi.fn((): { access_token: string; refresh_token: string } | null => null),
    recoveryLinkSession: vi.fn((): { access_token: string; refresh_token: string } | null => null),
    openRecoveryLink: vi.fn(async (_link: unknown, _opts: unknown) => true),
    acceptAdminInvite: vi.fn(async () => ({ success: true })),
    recoveryAuth: {
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      getSession: vi.fn(async () => ({ data: { session }, error: null })),
      setSession: vi.fn(async () => ({ error: null })),
      updateUser: vi.fn(async () => ({ error: null })),
      signOut: vi.fn(async () => ({ error: null })),
    },
    setSession: vi.fn(async () => ({})),
  };
});
vi.mock('@roam/auth-client', () => ({
  supabaseRecovery: { auth: recoveryAuth },
  isPasswordRecoveryUrl: () => true,
  inviteLinkSession,
  recoveryLinkSession,
  openRecoveryLink,
  consumeRecoverySignInHref: (fallback: string) => fallback,
}));
vi.mock('@roam/api-client', () => ({ projectId: 'proj' }));
vi.mock('../../../utils/supabase/client', () => ({ supabase: { auth: { setSession } } }));
vi.mock('../../../admin/revamp/adminApi', () => ({
  acceptAdminInvite,
  hasWaitingInvite: (u: { app_metadata: Record<string, unknown> }) => Boolean(u.app_metadata.invitedRole),
}));

import { FleetPasswordRecoveryPage } from './FleetPasswordRecoveryPage';

describe('choose a new password', () => {
  it("an invite email's link signs them in here and asks for their first password", async () => {
    inviteLinkSession.mockReturnValueOnce({ access_token: 'i', refresh_token: 'j' });
    render(<FleetPasswordRecoveryPage signInHref="/" />);
    expect(await screen.findByRole('heading', { name: 'Choose a password' })).toBeTruthy();
    expect(recoveryAuth.setSession).toHaveBeenCalledWith({ access_token: 'i', refresh_token: 'j' });
    expect(window.location.hash).toBe('');
    cleanup();
  });

  it('a reset a manager sent signs them in here and asks for a new password', async () => {
    recoveryLinkSession.mockReturnValueOnce({ access_token: 'm', refresh_token: 'n' });
    render(<FleetPasswordRecoveryPage signInHref="/" />);
    expect(await screen.findByRole('heading', { name: 'Choose a new password' })).toBeTruthy();
    expect(openRecoveryLink.mock.calls[0]?.[0]).toEqual({ access_token: 'm', refresh_token: 'n' });
    expect(window.location.pathname + window.location.hash).toBe('/reset-password');
    cleanup();
  });

  it.each([[false], [true]])('saves, signs in, and never revokes the session (invited to Fleet Admin: %s)', async (invited) => {
    session.user.app_metadata = invited ? { invitedRole: 'fleet_ops' } : {};
    acceptAdminInvite.mockClear();
    const replace = vi.fn();
    Object.defineProperty(window, 'location', {
      value: { ...window.location, search: '', hash: '#type=recovery', replace },
      writable: true,
    });
    localStorage.setItem('sb-proj-auth-recovery', '{}');

    render(<FleetPasswordRecoveryPage signInHref="/" />);
    expect(await screen.findByRole('heading', { name: 'Choose a new password' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'NewPass123' } });
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'NewPass123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save and sign in' }));

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/'));
    expect(recoveryAuth.updateUser).toHaveBeenCalledWith({ password: 'NewPass123' });
    expect(acceptAdminInvite).toHaveBeenCalledTimes(invited ? 1 : 0);
    expect(setSession).toHaveBeenCalledWith({ access_token: 'a', refresh_token: 'r' });
    expect(recoveryAuth.signOut).not.toHaveBeenCalled();
    expect(localStorage.getItem('sb-proj-auth-recovery')).toBeNull();
  });
});
