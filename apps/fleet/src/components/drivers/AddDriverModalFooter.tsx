import { Loader2 } from 'lucide-react';
import type { LicenseSubStep } from './addDriverForm';
import { isLicenseReview } from './AddDriverLicenseStep';

type Props = {
  step: number;
  licenseStep: LicenseSubStep;
  isScanning: boolean;
  isLoading: boolean;
  hasFront: boolean;
  hasBack: boolean;
  onClose: () => void;
  /** Read the front and back photos, then show what was read. */
  onReadLicence: () => void;
  setLicenseStep: (s: LicenseSubStep) => void;
  setStep: (n: number) => void;
  onConfirmDetails: () => void;
};

/** Wizard footer (Stitch add_driver_*): quiet button on the left, Roam gradient button on the right. */
export function AddDriverModalFooter({
  step,
  licenseStep,
  isScanning,
  isLoading,
  hasFront,
  hasBack,
  onClose,
  onReadLicence,
  setLicenseStep,
  setStep,
  onConfirmDetails,
}: Props) {
  const row = 'flex w-full items-center justify-between gap-3';

  if (step === 1) {
    if (!isLicenseReview(licenseStep)) {
      const missing = !hasFront || !hasBack;
      return (
        <div className={row}>
          <button type="button" className="rfd-btn rfd-btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <div className="flex flex-col items-end gap-1">
            <button
              type="button"
              className="rfd-btn rfd-btn-primary"
              onClick={onReadLicence}
              disabled={isScanning || missing}
              aria-describedby={missing ? 'add-driver-photos-needed' : undefined}
            >
              {isScanning ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
              {isScanning ? 'Reading the licence…' : 'Continue to details'}
            </button>
            {missing && !isScanning ? (
              <span id="add-driver-photos-needed" className="text-xs text-[var(--rfd-muted)]">
                Add both photos first
              </span>
            ) : null}
          </div>
        </div>
      );
    }
    return (
      <div className={row}>
        <button type="button" className="rfd-btn rfd-btn-secondary" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="rfd-btn rfd-btn-primary"
          onClick={() => {
            setLicenseStep('back-review');
            setStep(2);
          }}
        >
          Continue to details
        </button>
      </div>
    );
  }

  if (step === 2) {
    return (
      <div className={row}>
        <button
          type="button"
          className="rfd-btn rfd-btn-secondary"
          onClick={() => {
            setStep(1);
            setLicenseStep('back-review');
          }}
        >
          Back
        </button>
        <button type="button" className="rfd-btn rfd-btn-primary" onClick={onConfirmDetails}>
          Confirm details
        </button>
      </div>
    );
  }

  return (
    <div className={row}>
      <button type="button" className="rfd-btn rfd-btn-secondary" onClick={() => setStep(2)} disabled={isLoading}>
        Back
      </button>
      <button type="submit" className="rfd-btn rfd-btn-primary min-w-[150px]" disabled={isLoading}>
        {isLoading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
        {isLoading ? 'Creating…' : 'Create profile'}
      </button>
    </div>
  );
}
