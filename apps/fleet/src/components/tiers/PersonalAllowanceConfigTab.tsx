import React from 'react';
import { PersonalAllowanceBand, PersonalAllowanceTierConfig, QuotaConfig } from '../../types/data';
import { Switch } from '../ui/switch';
import { Plus, Trash2 } from 'lucide-react';
import { resolveWeeklyQuotaJmd } from '../../utils/personalAllowance';
import { MCard, Panel, btn, headingFont, helpCls, inputCls, jd, labelCls } from '../money/moneyLook';
import { cn } from '../ui/utils';
import { useIsMobile } from '../ui/use-mobile';

/** Phone: a 48px tap area around an indigo to sky track. */
const PHONE_SWITCH =
  'relative h-12 w-[52px] data-[state=checked]:bg-transparent data-[state=unchecked]:bg-transparent before:absolute before:inset-x-0 before:inset-y-2.5 before:rounded-full before:bg-[#cbd5e1] data-[state=checked]:before:bg-gradient-to-r data-[state=checked]:before:from-[#4f46e5] data-[state=checked]:before:to-[#0ea5e9] [&>span]:relative [&>span]:z-10 [&>span]:ml-1 [&>span]:size-5 [&>span]:bg-white! [&>span]:shadow-sm [&>span]:data-[state=checked]:translate-x-[24px]';

interface Props {
  config: PersonalAllowanceTierConfig;
  quotaConfig: QuotaConfig;
  onChange: (next: PersonalAllowanceTierConfig) => void;
  /** Inline error under the bands (shown on Next). */
  error?: string | null;
}

export function PersonalAllowanceConfigTab({ config, quotaConfig, onChange, error }: Props) {
  const phone = useIsMobile();
  const linkedWeekly = resolveWeeklyQuotaJmd({ ...config, weeklyQuotaOverrideJmd: null }, quotaConfig);

  const updateBand = (index: number, patch: Partial<PersonalAllowanceBand>) => {
    const bands = config.bands.map((b, i) => (i === index ? { ...b, ...patch } : b));
    onChange({ ...config, bands });
  };

  const addBand = () => {
    const last = config.bands[config.bands.length - 1];
    const min = last?.maxPctExclusive ?? (last?.minPctInclusive ?? 0) + 20;
    onChange({
      ...config,
      bands: [
        ...config.bands.map((b) => (b.maxPctExclusive == null ? { ...b, maxPctExclusive: min } : b)),
        { minPctInclusive: min, maxPctExclusive: null, earnedKm: 0 },
      ],
    });
  };

  const removeBand = (index: number) => {
    if (config.bands.length <= 1) return;
    onChange({ ...config, bands: config.bands.filter((_, i) => i !== index) });
  };

  const previewQuota = resolveWeeklyQuotaJmd(config, quotaConfig);
  const previewEarned = 40;
  const previewMeasured = 162;
  const previewOverage = previewMeasured - previewEarned;
  const cell = cn(inputCls, '!h-11 tabular-nums');

  const removeBtn = (index: number) => (
    <button
      type="button"
      onClick={() => removeBand(index)}
      disabled={config.bands.length <= 1}
      aria-label={`Remove band ${index + 1}`}
      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-[1.5px] border-[#d7dbe8] text-[#0b1026] hover:bg-[#fff1f2] hover:text-[#e11d48] disabled:opacity-40 dark:border-slate-600 dark:text-slate-100"
    >
      <Trash2 className="h-4 w-4" aria-hidden />
    </button>
  );

  return (
    <MCard className="!shadow-none">
      <h3 className="text-[17px] font-bold text-[#0b1026] dark:text-slate-50" style={headingFont}>
        Personal Allowance
      </h3>
      <p className="mt-1 text-[14px] text-[#475569] dark:text-slate-400">
        Earn free Personal km from weekly quota %. The company covers earned Personal fuel 100%; the driver pays overage at the period fuel cost per km.
      </p>

      <div className="mt-5 flex items-center justify-between gap-4 rounded-2xl border border-[#e2e8f0] px-4 py-3 dark:border-slate-700">
        <div>
          <label htmlFor="pa-enabled" className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">
            Enable Personal Allowance
          </label>
          <p className="text-[13px] text-[#64748b] dark:text-slate-400">
            {config.enabled ? 'On — drivers earn free Personal km from the bands below.' : 'Off — drivers on this policy earn no free Personal km.'}
          </p>
        </div>
        <Switch id="pa-enabled" className={phone ? PHONE_SWITCH : undefined} checked={config.enabled} onCheckedChange={(enabled) => onChange({ ...config, enabled })} />
      </div>

      <div className="mt-5">
        <p className="mb-3 text-[14px] text-[#475569] dark:text-slate-400">
          Uses Earning Quota weekly target: <span className="font-semibold text-[#0b1026] dark:text-slate-100">{jd(linkedWeekly)}</span>
        </p>
        <label htmlFor="pa-override" className={labelCls}>
          Weekly quota override (J$)
        </label>
        <input
          id="pa-override"
          type="number"
          inputMode="decimal"
          min={0}
          placeholder="Leave blank to use Earning Quota"
          value={config.weeklyQuotaOverrideJmd ?? ''}
          onChange={(e) => {
            const val = e.target.value;
            onChange({ ...config, weeklyQuotaOverrideJmd: val === '' ? null : Number(val) });
          }}
          className={cn(inputCls, 'tabular-nums')}
        />
      </div>

      <div className="mt-5">
        <p className={labelCls}>Milestone bands</p>
        {phone ? (
          <div className="space-y-3">
            {config.bands.map((band, index) => (
              <Panel key={index} className="space-y-3 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">Band {index + 1}</span>
                  {removeBtn(index)}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor={`pa-min-${index}`} className="mb-1 block text-[13px] font-semibold">Min %</label>
                    <input id={`pa-min-${index}`} type="number" value={band.minPctInclusive} onChange={(e) => updateBand(index, { minPctInclusive: Number(e.target.value) })} className={cell} />
                  </div>
                  <div>
                    <label htmlFor={`pa-max-${index}`} className="mb-1 block text-[13px] font-semibold">Max %</label>
                    <input
                      id={`pa-max-${index}`}
                      type="number"
                      placeholder="Open"
                      value={band.maxPctExclusive ?? ''}
                      onChange={(e) => updateBand(index, { maxPctExclusive: e.target.value === '' ? null : Number(e.target.value) })}
                      className={cell}
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor={`pa-km-${index}`} className="mb-1 block text-[13px] font-semibold">Earned Personal km</label>
                  <input id={`pa-km-${index}`} type="number" min={0} value={band.earnedKm} onChange={(e) => updateBand(index, { earnedKm: Number(e.target.value) })} className={cell} />
                </div>
              </Panel>
            ))}
          </div>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-[#e2e8f0] dark:border-slate-700">
            <div className="grid grid-cols-[1fr_1fr_1.2fr_44px] gap-4 bg-[#f5f6fe] px-4 py-3 text-[13px] font-semibold text-[#475569] dark:bg-slate-800 dark:text-slate-400">
              <span>Min %</span>
              <span>Max %</span>
              <span>Earned Personal km</span>
              <span className="sr-only">Remove</span>
            </div>
            {config.bands.map((band, index) => (
              <div key={index} className="grid grid-cols-[1fr_1fr_1.2fr_44px] items-center gap-4 border-t border-[#eef0f6] px-4 py-3 dark:border-slate-800">
                <input aria-label={`Band ${index + 1} min %`} type="number" value={band.minPctInclusive} onChange={(e) => updateBand(index, { minPctInclusive: Number(e.target.value) })} className={cell} />
                <input
                  aria-label={`Band ${index + 1} max %`}
                  type="number"
                  placeholder="Open"
                  value={band.maxPctExclusive ?? ''}
                  onChange={(e) => updateBand(index, { maxPctExclusive: e.target.value === '' ? null : Number(e.target.value) })}
                  className={cell}
                />
                <input aria-label={`Band ${index + 1} earned Personal km`} type="number" min={0} value={band.earnedKm} onChange={(e) => updateBand(index, { earnedKm: Number(e.target.value) })} className={cell} />
                {removeBtn(index)}
              </div>
            ))}
          </div>
        )}
        <button type="button" onClick={addBand} className={cn(btn.secondary, 'mt-3 w-full')}>
          <Plus className="h-4 w-4" aria-hidden />
          Add row
        </button>
        {error ? (
          <p role="alert" className="mt-2 text-[13px] font-medium text-[#be123c]">
            {error}
          </p>
        ) : (
          <p className={helpCls}>Bands must be sorted with no overlaps.</p>
        )}
      </div>

      <div className="mt-5">
        <label htmlFor="pa-bonus" className={labelCls}>
          Next week bonus km when hitting top tier
        </label>
        <input
          id="pa-bonus"
          type="number"
          min={0}
          value={config.nextWeekBonusKm}
          onChange={(e) => onChange({ ...config, nextWeekBonusKm: Math.max(0, Number(e.target.value) || 0) })}
          className={cn(inputCls, 'tabular-nums')}
        />
        <p className={helpCls}>Set to 0 to turn the bonus off.</p>
      </div>

      <Panel className="mt-5 px-4 py-3 text-[14px] text-[#334155] dark:text-slate-300">
        At 72% of {jd(previewQuota)} → {previewEarned} km earned; measured {previewMeasured} km → {previewOverage} km overage at the period fuel cost per km.
      </Panel>
    </MCard>
  );
}
