import { InfoTip } from '../phone/InfoTip';
import React, { useState } from 'react';
import { Info } from 'lucide-react';
import { EarningsPolicyList } from './EarningsPolicyList';
import { EarningsPolicySchedulePanel } from './EarningsPolicySchedulePanel';
import type { EarningsPolicy } from '../../types/earningsPolicy';
import { MoneyHeader, MoneyPageStrip, PillTabs, readParam, writeParams } from '../money/moneyLook';
import { NotOnPhone, PhoneFixed, PhoneHelp } from '../phone/PhoneFrame';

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
      <MoneyHeader title="Earnings Policy" />

      <PhoneHelp text="Rules hold the tiers, the weekly target and the personal allowance. A schedule version keeps a copy of the rules from a Monday, for the drivers on it. Drivers on no version use the Default policy." />

      <PhoneFixed>
      <div className="flex items-center gap-2">
      <PillTabs<PolicyTab>
        label="Earnings policy sections"
        value={tab}
        onChange={setTab}
        items={[
          { id: 'rules', label: 'Rules' },
          { id: 'schedule', label: 'Schedule' },
        ]}
      />
      <NotOnPhone>
        <InfoTip label="How policies work">
          Rules hold the tiers, the weekly target and the personal allowance. A schedule version keeps a copy of the rules from a Monday, for the
          drivers on it, so later changes to the rules need a new version. Drivers on no version use Default.
        </InfoTip>
      </NotOnPhone>
      </div>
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
