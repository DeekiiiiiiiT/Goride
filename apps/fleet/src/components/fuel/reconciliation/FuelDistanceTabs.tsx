/**
 * Step 5 → "Distance and who pays" in three tabs, so nothing sits a long scroll away (owner 23 Nov; same look as the
 * Tolls step's Disputes tabs): Who pays · Odometer checks · More details.
 */
import React, { useState } from 'react';
import { usePhoneFrame } from '../../phone/PhoneFrame';
import { PhoneDistance } from './FuelStepPhone';

export type FuelDistanceTabId = 'who' | 'checks' | 'more';

export function FuelDistanceTabs({
  whoPays,
  whoPaysSub,
  checks,
  checksSub,
  checksNeedAttention,
  more,
}: {
  /** Gets a callback that opens the Odometer checks tab (Mark reviewed jumps there). */
  whoPays: (openChecks: () => void) => React.ReactNode;
  whoPaysSub: string;
  checks: React.ReactNode;
  checksSub: string;
  checksNeedAttention: boolean;
  more: React.ReactNode;
}) {
  const [tab, setTab] = useState<FuelDistanceTabId>('who');
  if (usePhoneFrame() !== null) {
    return (
      <PhoneDistance
        tab={tab}
        onTab={setTab}
        whoPays={whoPays(() => setTab('checks'))}
        checks={checks}
        checksSub={checksSub}
        checksNeedAttention={checksNeedAttention}
        more={more}
      />
    );
  }
  return (
    <div className="flex flex-col gap-5" data-testid="fuel-distance-tabs">
      <div
        className="-mx-1 flex gap-1 overflow-x-auto rounded-2xl bg-[#f1f3fa] p-1.5 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-3 dark:bg-slate-800"
        role="tablist"
        aria-label="Distance and who pays"
      >
        <DistanceTab selected={tab === 'who'} onClick={() => setTab('who')} label="Who pays" sub={whoPaysSub} testId="fuel-distance-tab-who" />
        <DistanceTab
          selected={tab === 'checks'}
          onClick={() => setTab('checks')}
          label="Odometer checks"
          sub={checksSub}
          attention={checksNeedAttention}
          testId="fuel-distance-tab-checks"
        />
        <DistanceTab
          selected={tab === 'more'}
          onClick={() => setTab('more')}
          label="More details"
          sub="Economy · leftover split"
          testId="fuel-distance-tab-more"
        />
      </div>
      <div role="tabpanel">
        {tab === 'who' ? whoPays(() => setTab('checks')) : tab === 'checks' ? checks : more}
      </div>
    </div>
  );
}

function DistanceTab({
  selected,
  onClick,
  label,
  sub,
  attention,
  testId,
}: {
  selected: boolean;
  onClick: () => void;
  label: string;
  sub: string;
  attention?: boolean;
  testId: string;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      onClick={onClick}
      data-testid={testId}
      className={`flex min-h-[56px] min-w-[150px] shrink-0 flex-col items-start justify-center rounded-[14px] px-4 py-2 text-left text-[15px] font-semibold sm:min-w-0 ${
        selected
          ? 'bg-white text-[#4338ca] shadow-[0_8px_20px_-12px_rgba(79,70,229,0.45)] dark:bg-slate-900 dark:text-indigo-300'
          : 'text-[#0b1026] hover:bg-white/70 dark:text-slate-200 dark:hover:bg-slate-900/60'
      }`}
    >
      {label}
      <span
        className={`text-[13px] font-medium ${
          attention ? 'text-[#be123c]' : 'text-[#475569] dark:text-slate-400'
        }`}
      >
        {sub}
      </span>
    </button>
  );
}
