/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('../../services/api', () => ({
  api: {
    getTollLowBalance: vi.fn().mockRejectedValue(new Error('404')),
    getTollTags: vi.fn().mockRejectedValue(new Error('404')),
    getOrganizationSettings: vi.fn().mockResolvedValue({ data: { tollLowBalanceDefaultJmd: 500 } }),
  },
}));

vi.mock('sonner', () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

import { TagInventory } from '../../pages/TagInventory';

describe('toll load failure', () => {
  it('shows the inventory error panel and not the empty-state copy', async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <TagInventory />
      </QueryClientProvider>,
    );
    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeTruthy();
    });
    expect(screen.queryByText('No tags found')).toBeNull();
    expect(screen.queryByText(/Get started by adding your first toll tag/)).toBeNull();
  });
});
