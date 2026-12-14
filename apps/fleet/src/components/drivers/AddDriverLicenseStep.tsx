import React from 'react';
import { Camera, FileText } from 'lucide-react';
import { AddDriverFileUpload, useFilePreview } from './AddDriverFileUpload';
import { AddDriverField, AddDriverMatchWarning } from './AddDriverDetailsStep';
import type { LicenseSubStep } from './addDriverForm';

type Props = {
  licenseStep: LicenseSubStep;
  licenseFront: File | null;
  licenseBack: File | null;
  onLicenseFront: (f: File) => void;
  onLicenseBack: (f: File) => void;
  matchedDriver: { name?: string } | null;
  /** Go back to the photo screen (front and back) to change a photo. */
  onBackToPhotos?: () => void;
};

/** Step 1 is the licence: add both photos, then check what was read from them. */
export function isLicenseReview(licenseStep: LicenseSubStep): boolean {
  return licenseStep === 'front-review' || licenseStep === 'back-review';
}

function PhotoThumb({ file, label }: { file: File | null; label: string }) {
  const url = useFilePreview(file);
  return (
    <figure className="w-[calc(50%-8px)] max-w-[204px]">
      <div className="rounded-[24px] bg-[var(--rfd-panel)] p-2.5">
        <div className="flex aspect-[180/110] w-full items-center justify-center overflow-hidden rounded-[18px] bg-[var(--rfd-card)]">
          {url ? (
            <img src={url} alt={`${label} of the licence`} className="h-full w-full object-cover" />
          ) : (
            <span className="flex flex-col items-center gap-1 text-xs text-[var(--rfd-muted)]">
              <FileText className="h-6 w-6" aria-hidden="true" />
              {file ? file.name : 'No photo'}
            </span>
          )}
        </div>
      </div>
      <figcaption className="mt-2 px-1 text-[15px] text-[var(--rfd-ink)]">{label}</figcaption>
    </figure>
  );
}

export function AddDriverLicenseStep({
  licenseStep,
  licenseFront,
  licenseBack,
  onLicenseFront,
  onLicenseBack,
  matchedDriver,
  onBackToPhotos,
}: Props) {
  if (!isLicenseReview(licenseStep)) {
    return (
      <div className="space-y-6 animate-in fade-in duration-200">
        <AddDriverFileUpload
          label="Front of the licence"
          required
          file={licenseFront}
          onFileSelect={onLicenseFront}
          icon={Camera}
          prompt="Take a photo or upload the front"
          addedText="Photo added. Details are read from it when you continue."
        />
        <AddDriverFileUpload
          label="Back of the licence"
          required
          file={licenseBack}
          onFileSelect={onLicenseBack}
          icon={Camera}
          prompt="Take a photo or upload the back"
          addedText="Photo added. Details are read from it when you continue."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      <div>
        <div className="flex flex-wrap gap-4">
          <PhotoThumb file={licenseFront} label="Front" />
          <PhotoThumb file={licenseBack} label="Back" />
        </div>
        {onBackToPhotos ? (
          <button
            type="button"
            onClick={onBackToPhotos}
            className="mt-1 inline-flex min-h-11 items-center rounded-xl px-1 text-[15px] font-semibold text-[var(--rfd-primary)] hover:underline focus-visible:outline-2 focus-visible:outline-[var(--rfd-primary)]"
          >
            Back to the photos
          </button>
        ) : null}
      </div>

      {matchedDriver ? <AddDriverMatchWarning name={matchedDriver.name} /> : null}

      <section className="space-y-4">
        <div>
          <h3 className="rfdb-section">Read from the photos</h3>
          <p className="mt-1 text-[15px] text-[var(--rfd-body)]">Check every value. Fix anything the photo got wrong.</p>
        </div>
        <div className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
          <AddDriverField name="firstName" label="First name" placeholder="e.g. Devon" />
          <AddDriverField name="lastName" label="Last name" />
          <AddDriverField name="dob" label="Date of birth" type="date" />
          <AddDriverField name="licenseNumber" label="Licence number" />
          <AddDriverField name="licenseExpiry" label="Expiry date" type="date" />
          <AddDriverField name="licenseClass" label="Class" placeholder="e.g. C" />
        </div>
        <p className="text-sm text-[var(--rfd-muted)]">You can check the rest of the licence on the next step.</p>
      </section>
    </div>
  );
}
