import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, ChevronLeft, ChevronRight, Check } from 'lucide-react';
import { Checkbox } from '../ui/checkbox';
import { cn } from '../ui/utils';
import { useIsMobile } from '../ui/use-mobile';
import type { EarningsPolicy } from '../../types/earningsPolicy';
import type { TierConfig, QuotaConfig, PersonalAllowanceTierConfig } from '../../types/data';
import { QuotaConfigTab } from '../tiers/QuotaConfigTab';
import { PersonalAllowanceConfigTab } from '../tiers/PersonalAllowanceConfigTab';
import { createDefaultTiers, createEmptyQuotas, createDefaultPersonalAllowance } from '../../utils/earningsPolicyDefaults';
import { applyPolicyTemplateSave } from '../../utils/earningsPolicyVersion';
import { validatePersonalAllowanceBands } from '../../utils/personalAllowance';
import { BusyLabel, DiscardChangesPopup, FailStrip, failReason, MoneyDialog, Panel, btn, headingFont, helpCls, inputCls, jd, labelCls } from '../money/moneyLook';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  /** Throws when the save fails (the editor stays open and keeps every value). */
  onSave: (policy: EarningsPolicy) => Promise<void>;
  initialData: EarningsPolicy | null;
  isCreate: boolean;
}

const STEPS = [
  { id: 'basics', label: 'Basics' },
  { id: 'tiers', label: 'Tiers' },
  { id: 'quotas', label: 'Quotas' },
  { id: 'personal', label: 'Allowance' },
  { id: 'review', label: 'Review' },
] as const;

type StepId = (typeof STEPS)[number]['id'];

function validateTiers(tiers: TierConfig[]): string | null {
  if (tiers.length === 0) return 'At least one tier is required';
  for (const t of tiers) {
    if (!t.name.trim()) return 'Every tier needs a name';
    if (t.sharePercentage < 0 || t.sharePercentage > 100) {
      return 'Driver share must be between 0 and 100';
    }
    if (t.maxEarnings != null && t.maxEarnings < t.minEarnings) {
      return `"${t.name}" max must be greater than or equal to min`;
    }
  }
  const sorted = [...tiers].sort((a, b) => a.minEarnings - b.minEarnings);
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const cur = sorted[i];
    if (prev.maxEarnings == null) {
      return `"${prev.name}" is open-ended — remove or set a max before adding higher tiers`;
    }
    if (cur.minEarnings < prev.maxEarnings) {
      return `Tier ranges overlap between "${prev.name}" and "${cur.name}"`;
    }
  }
  return null;
}

export function EarningsPolicyEditor({ isOpen, onClose, onSave, initialData, isCreate }: Props) {
  const phone = useIsMobile();
  const [stepsRow, setStepsRow] = useState<HTMLElement | null>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [tiers, setTiers] = useState<TierConfig[]>([]);
  const [quotas, setQuotas] = useState<QuotaConfig>(createEmptyQuotas());
  const [personalAllowance, setPersonalAllowance] = useState<PersonalAllowanceTierConfig>(createDefaultPersonalAllowance());
  const [isDefault, setIsDefault] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState<string | false>(false);
  /** User confirmed leaving weekly quota disabled (intentional, not skipped). */
  const [confirmQuotaOff, setConfirmQuotaOff] = useState(false);
  /** User confirmed leaving Personal Allowance disabled. */
  const [confirmPaOff, setConfirmPaOff] = useState(false);
  /** Inline error for the open step (shown on Next / Save, cleared when fixed). */
  const [stepError, setStepError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [askDiscard, setAskDiscard] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setStepIndex(0);
    setConfirmQuotaOff(false);
    setConfirmPaOff(false);
    setStepError(null);
    setSaveFailed(false);
    setDirty(false);
    setAskDiscard(false);
    if (initialData) {
      setName(initialData.name);
      setDescription(initialData.description || '');
      setTiers(initialData.tiers.map((t) => ({ ...t })));
      setQuotas({
        daily: { ...initialData.quotas.daily },
        weekly: { ...initialData.quotas.weekly },
        monthly: { ...initialData.quotas.monthly },
      });
      setPersonalAllowance({
        ...initialData.personalAllowance,
        bands: initialData.personalAllowance.bands.map((b) => ({ ...b })),
      });
      setIsDefault(!!initialData.isDefault);
      // Edit: already configured — don't force re-confirm unless they turn things off
      if (!initialData.quotas.weekly.enabled || initialData.quotas.weekly.amount <= 0) {
        setConfirmQuotaOff(true);
      }
      if (!initialData.personalAllowance.enabled) {
        setConfirmPaOff(true);
      }
    } else {
      setName('');
      setDescription('');
      setTiers(createDefaultTiers());
      setQuotas(createEmptyQuotas());
      setPersonalAllowance(createDefaultPersonalAllowance());
      setIsDefault(false);
    }
  }, [isOpen, initialData]);

  const step = STEPS[stepIndex];
  // Phone: the current step's pill stays in sight in the sliding row.
  useEffect(() => {
    const on = phone ? stepsRow?.children[stepIndex] : null;
    if (!stepsRow || !on) return;
    const a = on.getBoundingClientRect();
    const b = stepsRow.getBoundingClientRect();
    stepsRow.scrollLeft += a.left + a.width / 2 - (b.left + b.width / 2);
  }, [phone, stepsRow, stepIndex]);
  const isLast = stepIndex === STEPS.length - 1;
  const isFirst = stepIndex === 0;

  const weeklyOn = quotas.weekly.enabled && quotas.weekly.amount > 0;
  const paOn = personalAllowance.enabled;

  /** Any edit marks the form as changed (closing then asks first). */
  const touched = () => {
    setDirty(true);
    setSaveFailed(false);
  };

  const updateTier = (id: string, field: keyof TierConfig, value: any) => {
    touched();
    setTiers((prev) => prev.map((t) => (t.id === id ? { ...t, [field]: value } : t)));
  };

  const addTier = () => {
    touched();
    setTiers([
      ...tiers,
      { id: crypto.randomUUID(), name: 'New Tier', minEarnings: 0, maxEarnings: null, sharePercentage: 25, color: '#000000' },
    ]);
  };

  const removeTier = (id: string) => {
    if (tiers.length <= 1) {
      setStepError('At least one tier is required');
      return;
    }
    touched();
    setTiers((prev) => prev.filter((t) => t.id !== id));
  };

  const validateStep = (id: StepId): string | null => {
    switch (id) {
      case 'basics':
        if (!name.trim()) return 'Enter a policy name to continue';
        return null;
      case 'tiers':
        return validateTiers(tiers);
      case 'quotas':
        if (quotas.weekly.amount < 0) return 'Weekly quota cannot be negative';
        if (!weeklyOn && !confirmQuotaOff) return 'Set a weekly quota, or confirm you want to leave it off';
        return null;
      case 'personal': {
        if (!paOn && !confirmPaOff) return 'Enable Personal Allowance, or confirm you want to leave it off';
        if (paOn) {
          const bandError = validatePersonalAllowanceBands(personalAllowance.bands);
          if (bandError) return bandError;
          if (personalAllowance.weeklyQuotaOverrideJmd != null && personalAllowance.weeklyQuotaOverrideJmd < 0) {
            return 'Weekly quota override cannot be negative';
          }
        }
        return null;
      }
      default:
        return null;
    }
  };

  // Clear the step's error as soon as the step is valid again.
  useEffect(() => {
    if (stepError && !validateStep(step.id)) setStepError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, tiers, quotas, personalAllowance, confirmQuotaOff, confirmPaOff]);

  const goTo = (i: number) => {
    setStepError(null);
    setStepIndex(i);
  };

  const goNext = () => {
    const error = validateStep(step.id);
    if (error) {
      setStepError(error);
      return;
    }
    goTo(Math.min(stepIndex + 1, STEPS.length - 1));
  };

  const goBack = () => goTo(Math.max(stepIndex - 1, 0));

  const handleSave = async () => {
    if (saving) return;
    for (const s of STEPS) {
      if (s.id === 'review') continue;
      const error = validateStep(s.id);
      if (error) {
        const idx = STEPS.findIndex((x) => x.id === s.id);
        if (idx >= 0) setStepIndex(idx);
        setStepError(error);
        return;
      }
    }
    setSaving(true);
    setSaveFailed(false);
    try {
      const next = applyPolicyTemplateSave({
        previous: initialData,
        next: {
          id: initialData?.id || crypto.randomUUID(),
          name: name.trim(),
          description: description.trim() || undefined,
          tiers,
          quotas,
          personalAllowance,
          isDefault: isCreate ? isDefault : initialData?.isDefault || false,
        },
      });
      await onSave(next);
      setDirty(false);
    } catch (e) {
      setSaveFailed(failReason(e) ?? "Couldn't save this policy. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  const requestClose = () => {
    if (saving) return;
    if (dirty) setAskDiscard(true);
    else onClose();
  };

  const topTierShare = useMemo(() => {
    if (!tiers.length) return null;
    return [...tiers].sort((a, b) => b.minEarnings - a.minEarnings)[0];
  }, [tiers]);

  const errLine = stepError ? (
    <p role="alert" className="mt-2 text-[13px] font-medium text-[#be123c]">
      {stepError}
    </p>
  ) : null;

  const cell = cn(inputCls, '!h-11 tabular-nums');
  const quotaFieldError = stepError && stepError.startsWith('Weekly quota cannot') ? stepError : null;

  const footer = (
    <div className="flex w-full flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
      {!phone ? (
        <button type="button" onClick={requestClose} disabled={saving} className={btn.secondary}>
          Cancel
        </button>
      ) : null}
      <div className={cn('flex gap-3', phone && 'w-full')}>
        {!isFirst ? (
          <button type="button" onClick={goBack} disabled={saving} className={cn(btn.secondary, phone && 'flex-1')}>
            <ChevronLeft className="h-4 w-4" aria-hidden />
            Back
          </button>
        ) : null}
        {!isLast ? (
          <button type="button" onClick={goNext} className={cn(btn.primary, phone && 'flex-1')} data-testid="policy-next">
            Next
            <ChevronRight className="h-4 w-4" aria-hidden />
          </button>
        ) : (
          <button type="button" onClick={handleSave} disabled={saving} className={cn(btn.primary, phone && 'flex-1')} data-testid="policy-save">
            <BusyLabel busy={saving}>{isCreate ? 'Create Policy' : 'Save Changes'}</BusyLabel>
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      <MoneyDialog
        open={isOpen}
        onOpenChange={(o) => (!o ? requestClose() : undefined)}
        title={isCreate ? 'Create Policy' : 'Edit Policy'}
        description={phone ? `Step ${stepIndex + 1} of ${STEPS.length}` : `Step ${stepIndex + 1} of ${STEPS.length}: ${step.label}. Finish every step to save a complete policy.`}
        size="lg"
        locked={saving}
        testId="policy-editor"
        footer={footer}
      >
        {/* Progress — completed steps only clickable to go back */}
        <nav ref={setStepsRow} aria-label="Policy setup steps" className="-mt-1 mb-5 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
          {STEPS.map((s, i) => {
            const done = i < stepIndex;
            const active = i === stepIndex;
            return (
              <button
                key={s.id}
                type="button"
                disabled={i > stepIndex}
                aria-current={active ? 'step' : undefined}
                onClick={() => i < stepIndex && goTo(i)}
                className={cn(
                  'inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-full px-4 text-[14px] font-semibold transition',
                  active
                    ? 'bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)]'
                    : done
                      ? 'bg-[#e0e7ff] text-[#4338ca] hover:bg-[#c7d2fe]'
                      : 'cursor-not-allowed bg-[#f1f5f9] text-[#94a3b8] dark:bg-slate-800',
                )}
              >
                {done ? <Check className="h-3.5 w-3.5" aria-hidden /> : <span>{i + 1}.</span>}
                {s.label}
              </button>
            );
          })}
        </nav>

        {saveFailed ? (
          <div className="mb-4">
            <FailStrip onRetry={handleSave}>{saveFailed}</FailStrip>
          </div>
        ) : null}

        {step.id === 'basics' && (
          <div className="max-w-xl space-y-5">
            <div>
              <label htmlFor="policy-name" className={labelCls}>
                Policy name
              </label>
              <input
                id="policy-name"
                placeholder="e.g. Standard Fleet"
                value={name}
                onChange={(e) => {
                  touched();
                  setName(e.target.value);
                }}
                aria-invalid={stepError ? true : undefined}
                aria-describedby={stepError ? 'policy-name-error' : undefined}
                className={cn(inputCls, stepError && '!border-[#f43f5e]')}
                autoFocus={!phone}
              />
              {stepError ? (
                <p id="policy-name-error" role="alert" className="mt-1.5 text-[13px] font-medium text-[#be123c]">
                  {stepError}
                </p>
              ) : null}
            </div>
            <div>
              <label htmlFor="policy-desc" className={labelCls}>
                Description (optional)
              </label>
              <textarea
                id="policy-desc"
                placeholder="Who this rule is for"
                value={description}
                onChange={(e) => {
                  touched();
                  setDescription(e.target.value);
                }}
                rows={3}
                className={cn(inputCls, '!h-auto py-3')}
              />
            </div>
            {isCreate && (
              <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-[#e2e8f0] p-4 dark:border-slate-700">
                <Checkbox
                  checked={isDefault}
                  onCheckedChange={(v) => {
                    touched();
                    setIsDefault(v === true);
                  }}
                  className="mt-0.5"
                />
                <span>
                  <span className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">Make this the Default</span>
                  <span className="block text-[13px] text-[#64748b] dark:text-slate-400">Drivers with no Schedule assignment use Default.</span>
                </span>
              </label>
            )}
          </div>
        )}

        {step.id === 'tiers' && (
          <div className="space-y-4">
            <p className="text-[14px] text-[#475569] dark:text-slate-400">Set the monthly earnings ladder and each band&apos;s driver share %.</p>
            {phone ? (
              <div className="space-y-3">
                {tiers.map((tier, index) => (
                  <Panel key={tier.id} className="space-y-3 p-4">
                    <div className="flex items-center justify-between">
                      <span className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">Tier {index + 1}</span>
                      <button
                        type="button"
                        onClick={() => removeTier(tier.id)}
                        aria-label={`Remove tier ${tier.name || index + 1}`}
                        className="inline-flex h-11 w-11 items-center justify-center rounded-full border-[1.5px] border-[#d7dbe8] bg-white text-[#0b1026] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden />
                      </button>
                    </div>
                    <div>
                      <label htmlFor={`tier-name-${tier.id}`} className="mb-1 block text-[13px] font-semibold">
                        Tier name
                      </label>
                      <input id={`tier-name-${tier.id}`} value={tier.name} onChange={(e) => updateTier(tier.id, 'name', e.target.value)} className={cell} />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label htmlFor={`tier-min-${tier.id}`} className="mb-1 block text-[13px] font-semibold">
                          Min (J$)
                        </label>
                        <input id={`tier-min-${tier.id}`} type="number" inputMode="decimal" value={tier.minEarnings} onChange={(e) => updateTier(tier.id, 'minEarnings', Number(e.target.value))} className={cell} />
                      </div>
                      <div>
                        <label htmlFor={`tier-max-${tier.id}`} className="mb-1 block text-[13px] font-semibold">
                          Max (J$)
                        </label>
                        <input
                          id={`tier-max-${tier.id}`}
                          type="number"
                          inputMode="decimal"
                          placeholder="No limit"
                          value={tier.maxEarnings === null ? '' : tier.maxEarnings}
                          onChange={(e) => updateTier(tier.id, 'maxEarnings', e.target.value === '' ? null : Number(e.target.value))}
                          className={cell}
                        />
                      </div>
                    </div>
                    <div>
                      <label htmlFor={`tier-share-${tier.id}`} className="mb-1 block text-[13px] font-semibold">
                        Driver share (%)
                      </label>
                      <input id={`tier-share-${tier.id}`} type="number" inputMode="decimal" value={tier.sharePercentage} onChange={(e) => updateTier(tier.id, 'sharePercentage', Number(e.target.value))} className={cell} />
                    </div>
                  </Panel>
                ))}
              </div>
            ) : (
              <div className="overflow-hidden rounded-2xl border border-[#e2e8f0] dark:border-slate-700">
                <div className="grid grid-cols-[1.1fr_1.2fr_1.2fr_1fr_44px] gap-3 bg-[#f5f6fe] px-4 py-3 text-[13px] font-semibold text-[#475569] dark:bg-slate-800 dark:text-slate-400">
                  <span>Tier name</span>
                  <span>Min earnings (J$)</span>
                  <span>Max earnings (J$)</span>
                  <span>Driver share (%)</span>
                  <span className="sr-only">Remove</span>
                </div>
                {tiers.map((tier) => (
                  <div key={tier.id} className="grid grid-cols-[1.1fr_1.2fr_1.2fr_1fr_44px] items-center gap-3 border-t border-[#eef0f6] px-4 py-3 dark:border-slate-800">
                    <input aria-label="Tier name" value={tier.name} onChange={(e) => updateTier(tier.id, 'name', e.target.value)} className={cell} />
                    <input aria-label={`${tier.name} min earnings`} type="number" value={tier.minEarnings} onChange={(e) => updateTier(tier.id, 'minEarnings', Number(e.target.value))} className={cell} />
                    <input
                      aria-label={`${tier.name} max earnings`}
                      type="number"
                      placeholder="No limit"
                      value={tier.maxEarnings === null ? '' : tier.maxEarnings}
                      onChange={(e) => updateTier(tier.id, 'maxEarnings', e.target.value === '' ? null : Number(e.target.value))}
                      className={cell}
                    />
                    <div className="relative">
                      <input
                        aria-label={`${tier.name} driver share %`}
                        type="number"
                        value={tier.sharePercentage}
                        onChange={(e) => updateTier(tier.id, 'sharePercentage', Number(e.target.value))}
                        className={cn(cell, 'pr-8')}
                      />
                      <span aria-hidden className="absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-[#64748b]">
                        %
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeTier(tier.id)}
                      aria-label={`Remove tier ${tier.name}`}
                      className="inline-flex h-11 w-11 items-center justify-center rounded-full border-[1.5px] border-[#d7dbe8] text-[#0b1026] hover:bg-[#fff1f2] hover:text-[#e11d48] dark:border-slate-600 dark:text-slate-100"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </button>
                  </div>
                ))}
              </div>
            )}
            {errLine}
            <button type="button" onClick={addTier} className={cn(btn.secondary, 'w-full')}>
              <Plus className="h-4 w-4" aria-hidden />
              Add tier level
            </button>
          </div>
        )}

        {step.id === 'quotas' && (
          <div className="space-y-4">
            <QuotaConfigTab
              config={quotas}
              error={quotaFieldError}
              onChange={(next) => {
                touched();
                setQuotas(next);
                if (next.weekly.enabled && next.weekly.amount > 0) setConfirmQuotaOff(false);
              }}
            />
            {!weeklyOn && (
              <label className={cn('flex cursor-pointer items-start gap-3 rounded-2xl border p-4', stepError && !quotaFieldError ? 'border-[#f43f5e] bg-[#fff1f2]' : 'border-[#fde68a] bg-[#fffbeb]')}>
                <Checkbox checked={confirmQuotaOff} onCheckedChange={(v) => setConfirmQuotaOff(v === true)} className="mt-0.5" />
                <span>
                  <span className="text-[15px] font-semibold text-[#0b1026]">Leave weekly quota off for this policy</span>
                  <span className="block text-[13px] text-[#475569]">
                    Goals and Personal Allowance quota % will not use a weekly target unless you set one here (or a Personal Allowance override later).
                  </span>
                </span>
              </label>
            )}
            {stepError && !quotaFieldError ? errLine : null}
          </div>
        )}

        {step.id === 'personal' && (
          <div className="space-y-4">
            <PersonalAllowanceConfigTab
              config={personalAllowance}
              quotaConfig={quotas}
              error={paOn ? stepError : null}
              onChange={(next) => {
                touched();
                setPersonalAllowance(next);
                if (next.enabled) setConfirmPaOff(false);
              }}
            />
            {!paOn && (
              <label className={cn('flex cursor-pointer items-start gap-3 rounded-2xl border p-4', stepError ? 'border-[#f43f5e] bg-[#fff1f2]' : 'border-[#fde68a] bg-[#fffbeb]')}>
                <Checkbox checked={confirmPaOff} onCheckedChange={(v) => setConfirmPaOff(v === true)} className="mt-0.5" />
                <span>
                  <span className="text-[15px] font-semibold text-[#0b1026]">Leave Personal Allowance off for this policy</span>
                  <span className="block text-[13px] text-[#475569]">Drivers on this policy will not earn free Personal km from quota %.</span>
                </span>
              </label>
            )}
            {!paOn ? errLine : null}
          </div>
        )}

        {step.id === 'review' && (
          <div className="space-y-4">
            <p className="text-[14px] text-[#475569] dark:text-slate-400">Confirm everything looks right, then {isCreate ? 'create' : 'save'} the policy.</p>
            <div className="divide-y divide-[#eef0f6] overflow-hidden rounded-2xl border border-[#e2e8f0] dark:divide-slate-800 dark:border-slate-700">
              <ReviewRow title="Basics">
                <p className="font-semibold text-[#0b1026] dark:text-slate-50">{name.trim() || '—'}</p>
                {description.trim() ? <p className="text-[#475569]">{description.trim()}</p> : null}
                {isCreate && isDefault ? <p className="text-[13px] font-semibold text-[#4338ca]">Will be Default</p> : null}
              </ReviewRow>
              <ReviewRow title="Tier ladder">
                {tiers.length} tier{tiers.length === 1 ? '' : 's'}
                {topTierShare ? ` · Top share ${topTierShare.sharePercentage}% (${topTierShare.name})` : ''}
              </ReviewRow>
              <ReviewRow title="Earning quota">
                {weeklyOn ? `Weekly ${jd(quotas.weekly.amount)} · ${quotas.weekly.workingDays?.length || 0} working days` : 'Weekly quota off'}
              </ReviewRow>
              <ReviewRow title="Personal Allowance">
                {paOn ? `On · ${personalAllowance.bands.length} band${personalAllowance.bands.length === 1 ? '' : 's'}` : 'Off'}
              </ReviewRow>
            </div>
            <p className={helpCls}>Saving changes the Rules only. Schedule versions already saved keep the rules they were saved with.</p>
          </div>
        )}
      </MoneyDialog>

      <DiscardChangesPopup
        open={askDiscard}
        onKeep={() => setAskDiscard(false)}
        onDiscard={() => {
          setAskDiscard(false);
          setDirty(false);
          onClose();
        }}
      />
    </>
  );
}

function ReviewRow({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1 p-4 text-[15px] text-[#334155] dark:text-slate-300">
      <p className="text-[13px] font-semibold text-[#64748b]" style={headingFont}>
        {title}
      </p>
      {children}
    </div>
  );
}
