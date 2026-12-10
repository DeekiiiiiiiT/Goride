/** Ledgers › Fuel: the Fill-ups and Fuel expenses views, sharing one people list. */
import React from 'react';
import { useLedgerPeople } from '../ledgerUi';
import type { FuelView } from './FuelCardHeader';
import { FuelExpensesView } from './FuelExpensesView';
import { FuelFillsView, type AdminColumn } from './FuelFillsView';

export function FuelTab({
  view,
  onView,
  columnConfig,
}: {
  view: FuelView;
  onView: (v: FuelView) => void;
  columnConfig?: AdminColumn[];
}) {
  const { drivers, vehicles } = useLedgerPeople();
  return view === 'fills' ? (
    <FuelFillsView view={view} onView={onView} drivers={drivers} vehicles={vehicles} columnConfig={columnConfig} />
  ) : (
    <FuelExpensesView view={view} onView={onView} drivers={drivers} vehicles={vehicles} />
  );
}
