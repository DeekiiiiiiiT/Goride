import React from 'react';
import { Fuel } from 'lucide-react';
import { cx, r } from '../../reports/reportsUi';
import { PillSwitch } from '../ledgerUi';
import { PhoneHelp, usePhoneFrame } from '../../phone/PhoneFrame';

export type FuelView = 'fills' | 'accounting';

/**
 * Title, buttons and the Fill-ups / Fuel expenses switch — the same on both views.
 * Phone (Stitch file 13 screens 73–74): icon tile, heading, full-width switch; the buttons move to the page's ⋯ sheet.
 */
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
  // Phone: the page's own row of tabs already picks Fill-ups or Fuel expenses.
  if (usePhoneFrame()) return note ? <PhoneHelp text={note} /> : null;
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4 max-md:hidden lg:px-8 lg:pt-8">
        <div className="flex items-start gap-3 lg:gap-4 min-w-0">
          <span className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-[#fef3c7] text-[#d97706] shrink-0 dark:bg-[#3a2a0a] dark:text-[#fcd34d]">
            <Fuel className="w-6 h-6" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className={cx(r.h2, 'max-lg:text-[22px] max-lg:leading-7 max-lg:font-bold')}>Fuel</h2>
            <p className={cx(r.body, r.muted, 'mt-1')}>Every fill-up this week: who filled, where, and who paid.</p>
          </div>
        </div>
        <div className="hidden lg:flex flex-wrap gap-2 w-full sm:w-auto">{buttons}</div>
      </div>
      <div className="pt-4 max-md:pt-0 lg:px-8 lg:pt-6">
        <PillSwitch
          label="Fuel view"
          value={view}
          onChange={onView}
          fullOnPhone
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
