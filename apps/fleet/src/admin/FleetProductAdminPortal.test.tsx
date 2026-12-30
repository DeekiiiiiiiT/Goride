/** @vitest-environment jsdom — an invited admin chooses a password before the role is taken. */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Session } from '@supabase/supabase-js';

const { auth, acceptAdminInvite, order } = vi.hoisted(() => {
  const order: string[] = [];
  return {
    order,
    auth: {
      updateUser: vi.fn(async () => (order.push('password'), { error: null as { message: string; code?: string } | null })),
      refreshSession: vi.fn(async () => ({ data: { session: { access_token: 'new' } }, error: null })),
    },
    acceptAdminInvite: vi.fn(async () => (order.push('role'), { success: true })),
  };
});
vi.mock('@roam/auth-client', () => ({ supabaseFleetAdmin: { auth } }));
vi.mock('@roam/admin-core', () => ({}));
vi.mock('./revamp/adminApi', () => ({ acceptAdminInvite }));
vi.mock('./revamp/FleetAdminApp', () => ({ FleetAdminApp: () => null }));

import { AcceptInvite } from './FleetProductAdminPortal';

const session = { access_token: 'old', user: { email: 'new@example.test' } } as unknown as Session;
const open = (onSession = vi.fn()) => {
  render(<AcceptInvite session={session} onSession={onSession} onCancel={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'a long password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
  return onSession;
};

beforeEach(() => {
  order.length = 0;
  vi.clearAllMocks();
});

describe('Fleet Admin invite', () => {
  it('saves the password first, then takes the role', async () => {
    const onSession = open();
    await waitFor(() => expect(onSession).toHaveBeenCalledWith({ access_token: 'new' }));
    expect(order).toEqual(['password', 'role']);
  });

  it('a password that was refused gives no role', async () => {
    auth.updateUser.mockResolvedValueOnce({ error: { message: 'Password is too weak' } });
    const onSession = open();
    expect((await screen.findByRole('alert')).textContent).toBeTruthy();
    expect(acceptAdminInvite).not.toHaveBeenCalled();
    expect(onSession).not.toHaveBeenCalled();
  });

  it('a second try does not save the same password again', async () => {
    acceptAdminInvite.mockRejectedValueOnce(new Error('No answer'));
    const onSession = open();
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
    await waitFor(() => expect(onSession).toHaveBeenCalled());
    expect(auth.updateUser).toHaveBeenCalledTimes(1);
  });

  it('says what to do when the email already has a password', async () => {
    auth.updateUser.mockResolvedValueOnce({ error: { message: 'Current password required', code: 'current_password_required' } });
    open();
    expect((await screen.findByRole('alert')).textContent).toContain('Forgot password');
    expect(acceptAdminInvite).not.toHaveBeenCalled();
  });
});
