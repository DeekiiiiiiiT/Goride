import React, { useState } from 'react';
import { Info } from 'lucide-react';
import { EarningsPolicyList } from './EarningsPolicyList';
import { EarningsPolicySchedulePanel } from './EarningsPolicySchedulePanel';
import type { EarningsPolicy } from '../../types/earningsPolicy';
import { MoneyHeader, MoneyPageStrip, Panel, PillTabs, readParam, writeParams } from '../money/moneyLook';
import { PhoneFixed, PhoneHelp } from '../phone/PhoneFrame';

type PolicyTab = 'rules' | 'schedule';

export function EarningsPolicyConfiguration({
  policies,
  onPoliciesChange,
  onNavigate,
}: {
  /** Parent-owned policies for sync across components. */
  policies?: EarningsPolicy[];
  onPoliciesChange?: (policies: EarningsPolicy[]) => void;
  onNavigate?: (page: string) => void;
}) {
  const [tab, setTabState] = useState<PolicyTab>(() => (readParam('tab') === 'schedule' ? 'schedule' : 'rules'));
  const [schedulePolicyId, setSchedulePolicyId] = useState<string | null>(() => readParam('policy'));

  const setTab = (next: PolicyTab) => {
    setTabState(next);
    writeParams({ tab: next === 'rules' ? null : next, policy: next === 'schedule' ? schedulePolicyId : null });
  };

  const pickPolicy = (policyId: string) => {
    setSchedulePolicyId(policyId);
    writeParams({ tab: 'schedule', policy: policyId });
  };

  return (
    <div className="mx-auto w-full max-w-[1200px] space-y-6 max-md:space-y-0" data-testid="earnings-policy-page">
      <MoneyPageStrip current="earnings-policy" onNavigate={onNavigate} />
      <MoneyHeader title="Earnings Policy" subtitle="Manage driver tier ladders, earning quotas, and personal allowance splits." />

      <PhoneHelp text="Rules hold the tiers, the weekly target and the personal allowance. A schedule version keeps a copy of the rules from a Monday, for the drivers on it. Drivers on no version use the Default policy.">
      <Panel className="flex gap-3 p-4">
        <Info className="mt-0.5 h-5 w-5 shrink-0 text-indigo-600" aria-hidden />
        <div>
          <p className="text-[15px] font-semibold text-[#0F172A] dark:text-slate-100">How policies work</p>
          <p className="mt-1 text-[14px] leading-[21px] text-[#475569] dark:text-slate-300">
            Rules set the tier ladder, weekly earnings quota and personal allowance bands. Schedule makes a Monday version that freezes a
            copy of the Rules and shows which drivers use each version. Drivers with no version assignment use Default. A frozen version
            keeps the rules it was saved with.
          </p>
        </div>
      </Panel>
      </PhoneHelp>

      <PhoneFixed>
      <PillTabs<PolicyTab>
        label="Earnings policy sections"
        value={tab}
        onChange={setTab}
        items={[
          { id: 'rules', label: 'Rules' },
          { id: 'schedule', label: 'Schedule' },
        ]}
      />
      </PhoneFixed>

      {tab === 'rules' ? (
        <EarningsPolicyList
          policies={policies}
          onPoliciesChange={onPoliciesChange}
          onViewSchedule={(policyId) => {
            setSchedulePolicyId(policyId);
            setTabState('schedule');
            writeParams({ tab: 'schedule', policy: policyId });
          }}
        />
      ) : (
        <EarningsPolicySchedulePanel
          initialPolicyId={schedulePolicyId}
          policies={policies}
          onPoliciesChange={onPoliciesChange}
          onSelectPolicy={pickPolicy}
        />
      )}
    </div>
  );
}
