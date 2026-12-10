import React from 'react';
import { Fuel } from 'lucide-react';
import { cx, r } from '../../reports/reportsUi';
import { PillSwitch } from '../ledgerUi';

export type FuelView = 'fills' | 'accounting';

/** Title, buttons and the Fill-ups / Fuel expenses switch — the same on both views. */
export function FuelCardHeader({
  view,
  onView,
  buttons,
  note,
}: {
  view: FuelView;
  onView: (v: FuelView) => void;
  buttons: React.ReactNode;
  note?: string;
}) {
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4 px-4 sm:px-8 pt-6 sm:pt-8">
        <div className="flex items-start gap-4 min-w-0">
          <span className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-[#fef3c7] text-[#d97706] shrink-0 dark:bg-[#3a2a0a] dark:text-[#fcd34d]">
            <Fuel className="w-6 h-6" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className={r.h2}>Fuel</h2>
            <p className={cx(r.body, r.muted, 'mt-1')}>Every fill-up this week: who filled, where, and who paid.</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 w-full sm:w-auto">{buttons}</div>
      </div>
      <div className="px-4 sm:px-8 pt-6">
        <PillSwitch
          label="Fuel view"
          value={view}
          onChange={onView}
          options={[
            { value: 'fills', label: 'Fill-ups' },
            { value: 'accounting', label: 'Fuel expenses' },
          ]}
        />
        {note ? <p className={cx(r.body, r.muted, 'mt-3')}>{note}</p> : null}
      </div>
    </>
  );
}
