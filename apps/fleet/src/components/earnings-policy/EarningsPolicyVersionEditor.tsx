import React, { useEffect, useState } from 'react';
import { EarningsPolicyCardPreview } from './EarningsPolicyCardPreview';
import type { EarningsPolicy, EarningsPolicyVersion } from '../../types/earningsPolicy';
import { upsertPolicyVersion } from '../../utils/earningsPolicyVersion';
import { cn } from '../ui/utils';
import { useIsMobile } from '../ui/use-mobile';
import { BusyLabel, DiscardChangesPopup, FailStrip, failReason, MoneyDialog, btn, inputCls, labelCls } from '../money/moneyLook';

/** Create or rename a frozen version (content only — no dates/drivers). */
export function EarningsPolicyVersionEditor({
  isOpen,
  onClose,
  onSave,
  policy,
  editingVersion,
}: {
  isOpen: boolean;
  onClose: () => void;
  /** Throws on failure (stays open, keeps the name). */
  onSave: (policy: EarningsPolicy) => Promise<void>;
  policy: EarningsPolicy;
  editingVersion: EarningsPolicyVersion | null;
}) {
  const phone = useIsMobile();
  const [name, setName] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [failed, setFailed] = useState<string | false>(false);
  const [askDiscard, setAskDiscard] = useState(false);

  const displayBundle = editingVersion
    ? { ...policy, tiers: editingVersion.tiers, quotas: editingVersion.quotas, personalAllowance: editingVersion.personalAllowance }
    : policy;

  useEffect(() => {
    if (!isOpen) return;
    setName(editingVersion?.name || '');
    setFailed(false);
    setAskDiscard(false);
  }, [isOpen, editingVersion]);

  const dirty = name !== (editingVersion?.name || '');

  const handleSubmit = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setFailed(false);
    try {
      const next = upsertPolicyVersion({ policy, versionId: editingVersion?.id, name: name.trim() || null });
      await onSave(next);
    } catch (e) {
      setFailed(failReason(e) ?? "Couldn't save this version. Check your connection and try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const requestClose = () => {
    if (isSubmitting) return;
    if (dirty) setAskDiscard(true);
    else onClose();
  };

  return (
    <>
      <MoneyDialog
        open={isOpen}
        onOpenChange={(o) => (!o ? requestClose() : undefined)}
        title={editingVersion ? 'Rename version' : 'Add version'}
        description={
          editingVersion
            ? 'Optional label only. Frozen rules stay as they were when this version was created.'
            : 'Freezes today’s Rules (tiers, quotas, personal allowance). Assign drivers with their own start Mondays after.'
        }
        size="sm"
        locked={isSubmitting}
        testId="version-editor"
        footer={
          <>
            {!phone ? (
              <button type="button" onClick={requestClose} disabled={isSubmitting} className={btn.secondary}>
                Cancel
              </button>
            ) : null}
            <button type="button" onClick={handleSubmit} disabled={isSubmitting} className={cn(btn.primary, phone && 'w-full')} data-testid="version-save">
              <BusyLabel busy={isSubmitting}>{editingVersion ? 'Save' : 'Add version'}</BusyLabel>
            </button>
          </>
        }
      >
        <div className="space-y-5">
          {failed ? <FailStrip onRetry={handleSubmit}>{failed}</FailStrip> : null}
          <div>
            <label htmlFor="version-name" className={labelCls}>
              Name (optional)
            </label>
            <input id="version-name" placeholder='e.g. "Launch ladder"' value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
          </div>
          <div>
            <p className="mb-2 text-[14px] font-semibold text-[#475569] dark:text-slate-400">{editingVersion ? 'Frozen snapshot (read-only)' : 'Will freeze from Rules'}</p>
            <EarningsPolicyCardPreview policy={displayBundle} compact />
          </div>
        </div>
      </MoneyDialog>
      <DiscardChangesPopup
        open={askDiscard}
        onKeep={() => setAskDiscard(false)}
        onDiscard={() => {
          setAskDiscard(false);
          onClose();
        }}
      />
    </>
  );
}
