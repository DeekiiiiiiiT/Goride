/** @vitest-environment jsdom — look-only staff see no change buttons and cannot type in Settings. */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { UnmatchedList } from '../gascards/GasCardsParts';
import { isViewOnlyLogin } from './adminApi';
import { SettingsPage } from './SettingsPage';
import { ViewOnlyProvider } from './ui';

const login = (...roles: string[]) => ({ app_metadata: { role: roles[0], roles } });
afterEach(cleanup);

describe('look-only staff', () => {
  it('matches the server: the analyst and the Fleet Admin viewer only look', () => {
    for (const role of ['platform_analyst', 'fleet_admin_viewer']) expect(isViewOnlyLogin(login(role))).toBe(true);
    for (const role of ['superadmin', 'platform_owner', 'platform_support', 'fleet_admin', 'fleet_ops']) expect(isViewOnlyLogin(login(role))).toBe(false);
    expect(isViewOnlyLogin(login('platform_analyst', 'fleet_ops'))).toBe(false);
    expect(isViewOnlyLogin({ app_metadata: { role: 'platform_analyst' } })).toBe(true);
  });

  it.each([[true], [false]])('Settings when look-only is %s', async (viewOnly) => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })));
    render(<ViewOnlyProvider value={viewOnly}><SettingsPage token="t" tab="general" go={vi.fn()} /></ViewOnlyProvider>);
    const name = (await screen.findByText('Name shown to companies')).parentElement!.querySelector('input')!;
    expect(name.matches(':disabled')).toBe(viewOnly);
    expect(screen.queryByRole('button', { name: 'Save changes' }) === null).toBe(viewOnly);
    vi.unstubAllGlobals();
  });

  it.each([[true], [false]])('gas-card lines waiting for staff when look-only is %s', (viewOnly) => {
    const line = { id: '1', cardCode: '1234', amount: 500, transDate: '2026-12-30T10:00' };
    const rows = [line, { ...line, id: '2', reason: 'not_fuel' }] as unknown as React.ComponentProps<typeof UnmatchedList>['rows'];
    render(<ViewOnlyProvider value={viewOnly}><UnmatchedList rows={rows} phone={false} busyId={null} onAddCard={vi.fn()} onRetry={vi.fn()} onHeld={vi.fn()} /></ViewOnlyProvider>);
    expect(screen.queryAllByRole('button')).toHaveLength(viewOnly ? 0 : 4);
  });
});
