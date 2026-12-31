/**
 * @vitest-environment jsdom
 *
 * Roam Fleet sign-in flow: every screen renders with its real buttons, and the setup
 * steps walk forward (5 steps, the first asks what the fleet runs).
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

const signOut = vi.fn(async () => {});
vi.mock('../AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u1', email: 'deeki@islandcabs.com', user_metadata: { name: 'Deeki T' }, app_metadata: {} },
    signOut,
    refreshSession: vi.fn(),
  }),
}));
vi.mock('../../../services/fleetOwnerAuth', () => ({
  provisionFleetOwnerAccount: vi.fn(async () => ({ success: true })),
}));
const acceptStaffInvite = vi.hoisted(() => vi.fn(async (_id: string) => ({})));
vi.mock('../../../services/api', () => ({ api: { acceptStaffInvite } }));
vi.mock('../../pwa/PwaLifecycleHost', () => ({ InstallAppButton: () => null }));
vi.mock('../../../utils/supabase/client', () => ({
  supabase: {
    auth: {
      getSession: vi.fn(async () => ({ data: { session: { access_token: 't' } } })),
      updateUser: vi.fn(async () => ({})),
      refreshSession: vi.fn(async () => ({})),
      setSession: vi.fn(async () => ({})),
      signInWithOAuth: vi.fn(async () => ({ data: {}, error: null })),
    },
  },
}));

import { LoginPage } from '../LoginPage';
import { FleetOwnerSignupPage } from '../signup/FleetOwnerSignupPage';
import { FleetOwnerSignupComplete } from '../signup/FleetOwnerSignupComplete';
import { StaffInvitePage } from './StaffInvitePage';
import { WrongProductLineGate } from '../WrongProductLineGate';
import { PassengerFleetSurfaceGate } from '../PassengerFleetSurfaceGate';
import { PlatformMaintenanceSplash } from '../../PlatformMaintenanceSplash';
import { FleetSigningIn } from './FleetSigningIn';
import { provisionFleetOwnerAccount } from '../../../services/fleetOwnerAuth';
import { savedSignupKind, saveSignupKind } from '../../../utils/signupKind';

beforeEach(() => {
  localStorage.clear();
  globalThis.fetch = vi.fn(async () => new Response('{}', { status: 200 })) as typeof fetch;
});

describe('sign in', () => {
  it('shows Google, Apple, email + password, and Create your fleet', () => {
    render(<LoginPage />);
    expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Continue with Google/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Continue with Apple/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create your fleet' })).toBeTruthy();
    expect(screen.queryByText(/reCAPTCHA|Sign In as Manager|500\+/)).toBeNull();
  });

  it('Forgot password? opens the reset screen and Back returns', () => {
    render(<LoginPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }));
    expect(screen.getByRole('heading', { name: 'Forgot your password?' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Back to sign in/ }));
    expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeTruthy();
  });
});

describe('create your fleet', () => {
  it('asks what you run first: Rideshare is picked, Rental can be, the other four are coming soon', () => {
    render(<FleetOwnerSignupPage />);
    expect(screen.getByRole('heading', { name: 'What do you run?' })).toBeTruthy();
    expect((screen.getByRole('radio', { name: /Rideshare/ }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('radio', { name: /^Rental/ }) as HTMLInputElement).disabled).toBe(false);
    for (const name of ['Delivery', 'Taxi', 'Trucking', 'Shipping']) {
      const radio = screen.getByRole('radio', { name: `${name} Coming soon` }) as HTMLInputElement;
      expect(radio.disabled, name).toBe(true);
    }
    expect(screen.queryByRole('button', { name: /Continue with/ })).toBeNull();
    expect(savedSignupKind()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(savedSignupKind()).toBe('rideshare');
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('heading', { name: 'What do you run?' })).toBeTruthy();
  });

  it('a link asking for a coming-soon kind cannot pick it', () => {
    window.history.replaceState({}, '', '/signup?line=rush_delivery');
    render(<FleetOwnerSignupPage />);
    expect((screen.getByRole('radio', { name: /Rideshare/ }) as HTMLInputElement).checked).toBe(true);
    window.history.replaceState({}, '', '/');
  });

  it('email sign-up sends the pick to the server', async () => {
    render(<FleetOwnerSignupPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.click(screen.getByRole('button', { name: /Continue with email/ }));
    for (const [label, value] of [['Full name', 'Deeki T'], ['Email', 'd@islandcabs.com'], ['Password', 'long-enough-1'], ['Confirm password', 'long-enough-1']]) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    await screen.findByText('Account created. Please sign in.');
    const call = vi.mocked(globalThis.fetch).mock.calls.find(([url]) => String(url).endsWith('/signup'));
    expect(JSON.parse(String(call?.[1]?.body)).serviceLines).toEqual(['rideshare']);
  });

  it('offers Google, Apple and email — no phone', () => {
    render(<FleetOwnerSignupPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByRole('button', { name: /Continue with Google/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Continue with Apple/ })).toBeTruthy();
    expect(screen.queryByText(/phone/i)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Continue with email/ }));
    expect(screen.getByRole('heading', { name: 'Sign up with email' })).toBeTruthy();
  });
});

describe('fleet setup steps', () => {
  it('nothing picked before: asks first, then 4 more steps and the ready screen', async () => {
    render(<FleetOwnerSignupComplete />);
    expect(screen.getByText('Step 1 of 5')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'What do you run?' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.change(screen.getByLabelText('Company or fleet name'), { target: { value: 'Island Cabs Ltd' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByRole('heading', { name: 'A few more details' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Parish'), { target: { value: 'Kingston' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByRole('heading', { name: 'Tell us about your fleet' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Uber' }));
    fireEvent.click(screen.getByRole('button', { name: '6–15' }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByText('Step 5 of 5')).toBeTruthy();
    expect(screen.getByText('Island Cabs Ltd')).toBeTruthy();
    expect(screen.getByText('Rideshare')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Create my fleet' }));
    expect(await screen.findByRole('heading', { name: 'Island Cabs Ltd is ready' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Go to my dashboard/ })).toBeTruthy();
    expect(vi.mocked(provisionFleetOwnerAccount).mock.lastCall?.[1].serviceLines).toEqual(['rideshare']);
    expect(savedSignupKind()).toBeNull();
  });

  it('picked before Google: goes on at step 2, and Back can change it', () => {
    saveSignupKind('rideshare');
    render(<FleetOwnerSignupComplete />);
    expect(screen.getByText('Step 2 of 5')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Company or fleet name'), { target: { value: 'Island Cabs Ltd' } });
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('heading', { name: 'What do you run?' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect((screen.getByLabelText('Company or fleet name') as HTMLInputElement).value).toBe('Island Cabs Ltd');
  });
});

describe('after sign-in screens', () => {
  const user = { id: 'u2', email: 'marsha@islandcabs.com', user_metadata: { name: 'Marsha Brown' }, app_metadata: {} } as never;

  it('invite shows the company, role and both buttons', () => {
    render(
      <StaffInvitePage
        invite={{ id: 'i1', role: 'fleet_manager', organizationName: 'Island Cabs Ltd' }}
        user={user}
        onAccepted={() => {}}
        onSignOut={signOut}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Join Island Cabs Ltd' })).toBeTruthy();
    expect(screen.getByText('Manager')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Accept and continue' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Use a different account' })).toBeTruthy();
  });

  it('an email nobody has checked: the invite offers a link by email instead', async () => {
    acceptStaffInvite.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'prove_email' }));
    const onAccepted = vi.fn();
    render(<StaffInvitePage invite={{ id: 'i1', role: 'fleet_manager', organizationName: 'Island Cabs Ltd' }} user={user} onAccepted={onAccepted} onSignOut={signOut} />);
    fireEvent.click(screen.getByRole('button', { name: 'Accept and continue' }));
    expect(await screen.findByRole('button', { name: 'Email me the link' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Accept and continue' })).toBeNull();
    expect(onAccepted).not.toHaveBeenCalled();
  });

  it('wrong app, rider account, maintenance and signing in render', () => {
    const { unmount } = render(<WrongProductLineGate expectedProductLine="enterprise" email="deeki@islandcabs.com" onSignOut={signOut} />);
    expect(screen.getByRole('button', { name: /Open Roam Enterprise/ })).toBeTruthy();
    unmount();
    const r2 = render(<PassengerFleetSurfaceGate user={user} onSignOut={signOut} />);
    expect(screen.getByRole('heading', { name: 'This is a rider account' })).toBeTruthy();
    r2.unmount();
    const r3 = render(<PlatformMaintenanceSplash />);
    expect(screen.getByRole('button', { name: /Check again/ })).toBeTruthy();
    r3.unmount();
    render(<FleetSigningIn />);
    expect(screen.getByText('Signing you in…')).toBeTruthy();
  });
});

describe('review fixes', () => {
  const inviteOnly = () => {
    globalThis.fetch = vi.fn(
      async () => new Response(JSON.stringify({ registrationMode: 'invite_only' }), { status: 200 }),
    ) as typeof fetch;
  };

  it('Google from the Sign in page forgets a pick someone else left on this device', async () => {
    saveSignupKind('rideshare');
    render(<LoginPage />);
    fireEvent.click(screen.getByRole('button', { name: /Continue with Google/ }));
    await vi.waitFor(() => expect(savedSignupKind()).toBeNull());
  });

  it('invite-only: Create your fleet and the setup steps say so up front', async () => {
    inviteOnly();
    const r1 = render(<FleetOwnerSignupPage />);
    expect(await screen.findByRole('heading', { name: 'Joining is by invite only' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Continue with Google/ })).toBeNull();
    r1.unmount();
    render(<FleetOwnerSignupComplete />);
    expect(await screen.findByRole('heading', { name: 'Joining is by invite only' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
  });
});
