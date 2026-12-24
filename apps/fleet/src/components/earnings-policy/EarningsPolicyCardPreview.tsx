import React from 'react';
import type { EarningsPolicy } from '../../types/earningsPolicy';
import { Panel, headingFont, jd } from '../money/moneyLook';

interface Props {
  policy: Pick<EarningsPolicy, 'tiers' | 'quotas' | 'personalAllowance'>;
  compact?: boolean;
}

/** Weekly quota, top tier (highest share) and personal allowance. Money is J$ with two decimals. */
export function policyPreviewFacts(policy: Props['policy']) {
  const tiers = policy.tiers || [];
  const topTier = tiers.length ? tiers.reduce((max, t) => (t.sharePercentage > max.sharePercentage ? t : max), tiers[0]) : null;
  const paEnabled = !!policy.personalAllowance?.enabled;
  const bands = policy.personalAllowance?.bands || [];
  const topPaKm = paEnabled && bands.length ? Math.max(...bands.map((b) => b.earnedKm)) : 0;
  const weeklyQuota = policy.quotas?.weekly?.enabled ? policy.quotas.weekly.amount : 0;
  return { topTier, paEnabled, topPaKm, weeklyQuota };
}

/** The same facts in one short line. */
export function policyFactsLine(policy: Props['policy']): string {
  const { topTier, paEnabled, topPaKm, weeklyQuota } = policyPreviewFacts(policy);
  return [
    weeklyQuota > 0 ? `Weekly target ${jd(weeklyQuota)}` : 'Weekly quota off',
    topTier ? `Top share ${topTier.sharePercentage}%` : '',
    `Personal allowance ${paEnabled ? `${topPaKm} km` : 'off'}`,
  ].filter(Boolean).join(' · ');
}

export function EarningsPolicyCardPreview({ policy, compact }: Props) {
  const { topTier, paEnabled, topPaKm, weeklyQuota } = policyPreviewFacts(policy);

  if (compact) {
    return (
      <Panel className="px-4 py-3 text-[14px] font-semibold leading-5 text-[#0b1026] dark:text-slate-100">
        {weeklyQuota > 0 ? `Weekly target ${jd(weeklyQuota)}` : 'Weekly quota off'}
        {topTier ? ` · Top share ${topTier.sharePercentage}%` : ''}
        {` · Personal allowance ${paEnabled ? `${topPaKm} km` : 'Off'}`}
      </Panel>
    );
  }

  const cell = (label: string, value: string) => (
    <div className="min-w-0">
      <p className="text-[13px] text-[#475569] dark:text-slate-400">{label}</p>
      <p className="mt-1 truncate text-[17px] font-bold tabular-nums text-[#0b1026] dark:text-slate-50" style={headingFont}>
        {value}
      </p>
    </div>
  );

  return (
    <Panel className="grid grid-cols-3 gap-4 px-4 py-4">
      {cell('Weekly quota', weeklyQuota > 0 ? jd(weeklyQuota) : 'Disabled')}
      {cell('Top tier', topTier ? `${topTier.name} (${topTier.sharePercentage}%)` : '—')}
      {cell('Personal allowance', paEnabled ? `${topPaKm} km max` : 'Disabled')}
    </Panel>
  );
}
