// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReconRunSource } from '../../../../../services/reconApi';
import { ReconTollV2SourceEnhancement } from './ReconTollV2SourceEnhancement';
import type { TollV2ImportReport } from './tollV2ImportTypes';

afterEach(cleanup);

const noop = () => {};
const show = (rows: TollV2ImportReport['report']) =>
  render(
    <ReconTollV2SourceEnhancement
      source={{ id: 'toll_topup', status: 'received', lastUpload: { fromTtagPull: true, rowCount: 1, amountMinor: 500000 } } as unknown as ReconRunSource}
      reports={[{ decisionId: 'd', kind: 'topups', report: rows }]}
      onReplace={noop}
      onSeeRead={noop}
      onFixDriver={noop}
      onWhichCar={noop}
      fixedKeys={new Set()}
    />,
  );

describe('top-ups card', () => {
  it('a top-up from a closed week is a plain note, not a row to fix', () => {
    show([{ row: 8, status: 'refused_sealed_week', week_key: '2026-10-19', amount_minor: 500000 }]);
    expect(screen.getByText('J$5,000.00 top-up not added: the week of 19 Oct is already closed.')).toBeTruthy();
    expect(screen.queryByText(/couldn't be used/)).toBeNull();
    expect(screen.queryByText(/refused/)).toBeNull();
  });

  it('a row that can be fixed still warns', () => {
    show([{ row: 2, status: 'rejected', reason: 'bad row' }]);
    expect(screen.getByText(/1 row couldn't be used/)).toBeTruthy();
  });
});
