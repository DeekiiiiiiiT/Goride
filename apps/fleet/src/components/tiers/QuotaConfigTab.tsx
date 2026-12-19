import React, { useState } from 'react';
import { QuotaConfig } from '../../types/data';
import { Clock } from 'lucide-react';
import { QuotaProjectionTables } from './QuotaProjectionTables';
import { generateStandardSchedule } from './quota-utils';
import { MCard, headingFont, helpCls, inputCls, labelCls } from '../money/moneyLook';
import { cn } from '../ui/utils';

interface QuotaConfigTabProps {
  config: QuotaConfig;
  onChange: (newConfig: QuotaConfig) => void;
  /** Inline error under the weekly target (shown on Next). */
  error?: string | null;
}

export function QuotaConfigTab({ config, onChange, error }: QuotaConfigTabProps) {
  const [activeTab, setActiveTab] = useState<string>('weekly');

  const weeklyAmount = config.weekly.amount;
  // Default to 5 days if undefined, or length of existing array
  const workingDaysCount = config.weekly.workingDays && config.weekly.workingDays.length > 0 ? config.weekly.workingDays.length : 5;

  const handleWeeklyAmountChange = (amount: number) => {
    const newConfig = { ...config };
    newConfig.weekly = { ...newConfig.weekly, amount, enabled: true };
    // Sync working days to other periods for consistency
    const days = newConfig.weekly.workingDays || generateStandardSchedule(workingDaysCount);
    newConfig.daily = { ...newConfig.daily, workingDays: days };
    newConfig.monthly = { ...newConfig.monthly, workingDays: days };
    onChange(newConfig);
  };

  const handleDaysCountChange = (count: number) => {
    const validCount = Math.max(1, Math.min(7, count));
    const newSchedule = generateStandardSchedule(validCount);
    const newConfig = { ...config };
    newConfig.weekly = { ...newConfig.weekly, workingDays: newSchedule, enabled: true };
    newConfig.daily = { ...newConfig.daily, workingDays: newSchedule };
    newConfig.monthly = { ...newConfig.monthly, workingDays: newSchedule };
    onChange(newConfig);
  };

  return (
    <div className="space-y-5">
      <MCard className="!shadow-none">
        <h3 className="text-[17px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>
          Weekly Velocity Configuration
        </h3>
        <p className="mt-1 text-[14px] text-[#475569] dark:text-slate-400">
          Set the master weekly target and working schedule. Daily and monthly targets follow from it.
        </p>
        <div className="mt-5 grid gap-5 md:grid-cols-2">
          <div>
            <label htmlFor="quota-weekly" className={labelCls}>
              Weekly target (J$)
            </label>
            <div className="relative">
              <span aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[14px] font-semibold text-[#64748b]">
                J$
              </span>
              <input
                id="quota-weekly"
                type="number"
                inputMode="decimal"
                min="0"
                value={weeklyAmount}
                onChange={(e) => handleWeeklyAmountChange(Number(e.target.value))}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? 'quota-weekly-error' : 'quota-weekly-help'}
                className={cn(inputCls, 'pl-11 tabular-nums', error && '!border-[#f43f5e]')}
              />
            </div>
            {error ? (
              <p id="quota-weekly-error" role="alert" className="mt-1.5 text-[13px] font-medium text-[#be123c]">
                {error}
              </p>
            ) : (
              <p id="quota-weekly-help" className={helpCls}>
                The gross earnings target for a standard week.
              </p>
            )}
          </div>
          <div>
            <label htmlFor="quota-days" className={labelCls}>
              Working days per week
            </label>
            <div className="relative">
              <Clock aria-hidden className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748b]" />
              <input
                id="quota-days"
                type="number"
                inputMode="numeric"
                min="1"
                max="7"
                value={workingDaysCount}
                onChange={(e) => handleDaysCountChange(Number(e.target.value))}
                className={cn(inputCls, 'pl-11 tabular-nums')}
              />
            </div>
            <p className={helpCls}>Number of active driving days (1–7).</p>
          </div>
        </div>
      </MCard>

      <QuotaProjectionTables weeklyAmount={weeklyAmount} workingDaysCount={workingDaysCount} activeTab={activeTab} onTabChange={setActiveTab} />
    </div>
  );
}
