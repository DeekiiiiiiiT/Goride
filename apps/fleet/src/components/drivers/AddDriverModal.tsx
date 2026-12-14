import React, { useEffect, useMemo, useState } from 'react';
import { useForm, FormProvider } from 'react-hook-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogTitle,
  ResponsiveDialogDescription,
} from '../ui/responsive-dialog';
import { api } from '../../services/api';
import { toast } from 'sonner';
import { cn } from '../ui/utils';
import { findMatchingDriver } from '../../utils/identityMatcher';
import { AddDriverLicenseStep, isLicenseReview } from './AddDriverLicenseStep';
import { AddDriverDetailsStep } from './AddDriverDetailsStep';
import { AddDriverModalFooter } from './AddDriverModalFooter';
import {
  type AddDriverFormValues,
  type LicenseSubStep,
  clearAddDriverDraft,
  defaultAddDriverValues,
  isBlankAddDriverValues,
  loadAddDriverDraft,
  saveAddDriverDraft,
} from './addDriverForm';
import { AtSign, Check, X } from 'lucide-react';
import './look/driversLook.css';
import './look/B.css';
import { formatDriverRoamTagDisplay, normalizeDriverRoamTagName } from '@roam/types';

interface AddDriverModalProps {
  isOpen: boolean;
  onClose: () => void;
  onDriverAdded: (driver: unknown) => void;
}

type AddMode = 'roam_tag' | 'new_profile';

export function AddDriverModal({
  isOpen,
  onClose,
  onDriverAdded,
}: AddDriverModalProps) {
  const queryClient = useQueryClient();
  const [addMode, setAddMode] = useState<AddMode>('new_profile');
  const [roamTag, setRoamTag] = useState('');
  const [tagInviteSent, setTagInviteSent] = useState<{ tag: string; name?: string | null } | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [step, setStep] = useState(1);
  const [licenseStep, setLicenseStep] = useState<LicenseSubStep>('front-upload');
  const [licenseFront, setLicenseFront] = useState<File | null>(null);
  const [licenseBack, setLicenseBack] = useState<File | null>(null);
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const { data: existingDrivers = [] } = useQuery({
    queryKey: ['drivers'],
    queryFn: () => api.getDrivers(),
    enabled: isOpen,
    staleTime: 2 * 60 * 1000,
  });

  const methods = useForm<AddDriverFormValues>({
    defaultValues: defaultAddDriverValues,
    mode: 'onSubmit',
  });
  const { getValues, setValue, setError, reset, watch, handleSubmit } = methods;

  const watchedName = watch(['firstName', 'lastName', 'licenseNumber']);
  const matchedDriver = useMemo(() => {
    const [firstName, lastName, licenseNumber] = watchedName;
    if (!firstName && !lastName && !licenseNumber) return null;
    return findMatchingDriver(
      { name: `${firstName} ${lastName}`.trim(), externalId: licenseNumber },
      existingDrivers as Parameters<typeof findMatchingDriver>[1],
    );
  }, [watchedName, existingDrivers]);

  const createByTag = useMutation({
    mutationFn: () =>
      api.createWorkforceInviteByRoamTag({
        roamTag: normalizeDriverRoamTagName(roamTag),
        serviceLine: 'rideshare',
      }),
    onSuccess: (data) => {
      const tag = data?.driver?.custom_tag_name || normalizeDriverRoamTagName(roamTag);
      setTagInviteSent({
        tag,
        name: data?.driver?.display_name ?? null,
      });
      void queryClient.invalidateQueries({ queryKey: ['workforce-invites'] });
      toast.success('Invite sent');
    },
    onError: (e: Error) => toast.error(e.message || 'Could not send invite'),
  });

  // Restore draft when opening
  useEffect(() => {
    if (!isOpen) return;
    // Only restore into an empty form: work kept in memory after a close is newer (B-15).
    const draft = loadAddDriverDraft();
    if (draft && isBlankAddDriverValues(getValues())) {
      reset(draft.values);
      setStep(draft.step);
      setLicenseStep(draft.licenseStep);
    }
  }, [isOpen, reset, getValues]);

  // Persist text fields (files stay in memory only)
  useEffect(() => {
    if (!isOpen) return;
    const sub = watch((values) => {
      saveAddDriverDraft({
        step,
        licenseStep,
        values: values as AddDriverFormValues,
      });
    });
    return () => sub.unsubscribe();
  }, [isOpen, watch, step, licenseStep]);

  useEffect(() => {
    if (!isOpen) return;
    saveAddDriverDraft({ step, licenseStep, values: getValues() });
  }, [step, licenseStep, isOpen, getValues]);

  /**
   * Read the front, then the back, of the licence (same two calls as before: front, then
   * front + back for the back-only fields), then show what was read.
   */
  const handleReadLicence = async () => {
    if (!licenseFront) {
      toast.error('Add a photo of the front of the licence');
      return;
    }
    if (!licenseBack) {
      toast.error('Add a photo of the back of the licence');
      return;
    }
    setIsScanning(true);
    let frontRead = false;
    let backRead = false;
    let readerDown = false;
    try {
      const res = await api.parseDocument(licenseFront, 'license', undefined);
      if (res.success && res.data) {
        if (res.data.firstName) setValue('firstName', res.data.firstName);
        if (res.data.lastName) setValue('lastName', res.data.lastName);
        if (res.data.middleName) {
          const parts = String(res.data.middleName).split(' ');
          setValue('middleName', parts[0] || '');
          if (parts.length > 1) setValue('middleName2', parts.slice(1).join(' '));
        }
        let code = res.data.countryCode || '+1';
        const nat = String(res.data.nationality || '').toUpperCase();
        if (nat.includes('JAMAICA') || nat.includes('JM')) code = '+876';
        setValue('countryCode', code);
        if (res.data.nationality) setValue('nationality', res.data.nationality);
        if (res.data.licenseNumber) setValue('licenseNumber', res.data.licenseNumber);
        if (res.data.expirationDate) setValue('licenseExpiry', res.data.expirationDate);
        if (res.data.dateOfBirth || res.data.dob) {
          setValue('dob', res.data.dateOfBirth || res.data.dob);
        }
        if (res.data.sex) setValue('sex', res.data.sex);
        if (res.data.class) setValue('licenseClass', res.data.class);
        if (res.data.collectorate) setValue('collectorate', res.data.collectorate);
        frontRead = true;
      }
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : '';
      if (msg.includes('503') || msg.includes('not configured')) readerDown = true;
    }
    if (!readerDown) {
      try {
        // API takes the front file too (L-5: never pass undefined).
        const res = await api.parseDocument(licenseFront, 'license', licenseBack);
        if (res.success && res.data) {
          if (res.data.licenseToDrive) setValue('licenseToDrive', res.data.licenseToDrive);
          if (res.data.controlNumber) setValue('controlNumber', res.data.controlNumber);
          if (res.data.nationality) setValue('nationality', res.data.nationality);
          if (res.data.originalIssueDate) setValue('originalIssueDate', res.data.originalIssueDate);
          backRead = true;
        }
      } catch {
        /* the owner can type what is missing */
      }
    }
    setIsScanning(false);
    setLicenseStep('front-review');
    if (readerDown) {
      toast.error('The licence reader is not working right now. Type the details in.');
    } else if (frontRead && backRead) {
      toast.success('Licence read. Check the details.');
    } else {
      toast.error('Some details could not be read. Check them and type in what is missing.');
    }
  };

  const handleScanAddress = async () => {
    if (!proofFile) return;
    setIsScanning(true);
    try {
      const res = await api.parseDocument(proofFile, 'address');
      if (res.success && res.data?.address) {
        setValue('address', res.data.address);
        toast.success('Address filled in from the bill. Check it.');
      } else {
        toast.info('Could not read the address. Type it in.');
      }
    } catch {
      /* user can type */
    } finally {
      setIsScanning(false);
    }
  };

  /** Every missing value on step 2, with the words shown under its box. */
  const step2Problems = (v: AddDriverFormValues): Array<[keyof AddDriverFormValues, string]> => {
    const out: Array<[keyof AddDriverFormValues, string]> = [];
    if (!v.firstName) out.push(['firstName', "Enter the driver's first name"]);
    if (!v.middleName) out.push(['middleName', "Enter the driver's first middle name"]);
    if (!v.lastName) out.push(['lastName', "Enter the driver's last name"]);
    if (!v.dob) out.push(['dob', 'Pick a date of birth']);
    if (!v.sex) out.push(['sex', "Pick the driver's sex"]);
    if (!v.email) out.push(['email', 'Enter an email address']);
    if (!v.nationality) out.push(['nationality', "Enter the driver's nationality"]);
    if (!v.licenseNumber) out.push(['licenseNumber', 'Enter the licence number']);
    if (!v.licenseClass) out.push(['licenseClass', 'Enter the licence class']);
    if (!v.licenseToDrive) out.push(['licenseToDrive', 'Enter what the licence lets them drive']);
    if (!v.controlNumber) out.push(['controlNumber', 'Enter the control number']);
    if (!v.collectorate) out.push(['collectorate', 'Enter the collectorate']);
    if (!v.licenseExpiry) out.push(['licenseExpiry', 'Pick the licence expiry date']);
    return out;
  };

  const onCreate = async (v: AddDriverFormValues) => {
    const problems: Array<[keyof AddDriverFormValues, string]> = [];
    if (!v.proofType) problems.push(['proofType', 'Pick the kind of bill']);
    else if (!proofFile) problems.push(['proofType', 'Add a photo or file of the bill']);
    if (!v.address) problems.push(['address', 'Enter the address on the bill']);
    if (!v.homeAddress || v.homeLat === '' || v.homeLng === '') {
      problems.push(['homeAddress', 'Pick a home from the search results']);
    }
    if (problems.length > 0) {
      problems.forEach(([field, message]) => setError(field, { type: 'manual', message }));
      toast.error(problems[0][1]);
      return;
    }
    if (!proofFile) return;
    setIsLoading(true);
    try {
      let licenseFrontUrl = '';
      let licenseBackUrl = '';
      let proofUrl = '';
      const uploads: Promise<void>[] = [];
      if (licenseFront) {
        uploads.push(api.uploadFile(licenseFront).then((res) => { licenseFrontUrl = res.url; }));
      }
      if (licenseBack) {
        uploads.push(api.uploadFile(licenseBack).then((res) => { licenseBackUrl = res.url; }));
      }
      uploads.push(api.uploadFile(proofFile).then((res) => { proofUrl = res.url; }));
      await Promise.all(uploads);

      const fullName = `${v.firstName} ${v.middleName ? v.middleName + ' ' : ''}${v.lastName}`.trim();
      const fullPhone = v.phoneNumber ? `${v.countryCode} ${v.phoneNumber}` : '';
      const res = await api.saveDriver({
        name: fullName,
        phone: fullPhone,
        email: v.email || '',
        status: v.status,
        address: v.address,
        homeAddress: v.homeAddress,
        homeLat: v.homeLat,
        homeLng: v.homeLng,
        homePinSource: 'home',
        licenseFrontUrl,
        licenseBackUrl,
        licenseUrl: licenseFrontUrl,
        proofOfAddressUrl: proofUrl,
        proofOfAddressType: v.proofType,
        addressDocUrl: proofUrl,
        licenseNumber: v.licenseNumber,
        licenseExpiry: v.licenseExpiry,
        dob: v.dob,
        licenseClass: v.licenseClass,
        licenseToDrive: v.licenseToDrive,
        controlNumber: v.controlNumber,
        nationality: v.nationality,
        originalIssueDate: v.originalIssueDate,
        vehicle: 'Unassigned',
        totalTrips: 0,
        totalEarnings: 0,
        todaysEarnings: 0,
        todaysTrips: 0,
        acceptanceRate: 100,
        tier: 'Bronze',
        avatarUrl: '',
        serviceLines: ['rideshare'],
        service_lines: ['rideshare'],
      });
      if (res.error) throw new Error(res.error);
      onDriverAdded(res.data);
      toast.success('Driver added');
      handleClose(true);
    } catch (error) {
      toast.error('Could not add the driver. Try again.');
    } finally {
      setIsLoading(false);
    }
  };

  /** Wipe the wizard and its saved draft (after create, or when the user chooses Discard). */
  const handleClose = (clearDraft = false) => {
    if (!clearDraft) {
      closeKeepingDraft();
      return;
    }
    reset(defaultAddDriverValues);
    // Clear after reset: reset fires the draft watcher (B-15).
    clearAddDriverDraft();
    setLicenseFront(null);
    setLicenseBack(null);
    setProofFile(null);
    setStep(1);
    setLicenseStep('front-upload');
    setAddMode('new_profile');
    setRoamTag('');
    setTagInviteSent(null);
    setConfirmDiscard(false);
    onClose();
  };

  /**
   * B-15: Escape, a click outside, the X and Cancel keep the typed details, the saved draft
   * and the licence / bill photos (this component stays mounted on the Drivers page).
   */
  const closeKeepingDraft = () => {
    if (tagInviteSent) {
      setTagInviteSent(null);
      setRoamTag('');
      setAddMode('new_profile');
    }
    setConfirmDiscard(false);
    onClose();
  };

  const allValues = watch();
  const hasTypedWork =
    !isBlankAddDriverValues(allValues) || Boolean(licenseFront || licenseBack || proofFile);

  const stepName = step === 1 ? 'Licence' : step === 2 ? 'Details' : 'Proof of address';
  const onPhotoScreen = step === 1 && !isLicenseReview(licenseStep);
  const pad = 'px-6 sm:px-9';

  return (
    <ResponsiveDialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) closeKeepingDraft();
      }}
    >
      <ResponsiveDialogContent
        hideCloseButton
        className="rfd rfd-dialog rfdb sm:max-w-[760px]"
      >
        <div className={cn(pad, 'border-b border-[var(--rfd-line)] pb-5 pt-6 sm:pt-8')}>
          <div className="flex items-start justify-between gap-4">
            <ResponsiveDialogTitle className="rfdb-title text-left">
              {addMode === 'roam_tag' ? 'Invite by Roam Tag' : 'Add driver'}
            </ResponsiveDialogTitle>
            <button
              type="button"
              className="rfdb-x"
              aria-label="Close"
              onClick={() => closeKeepingDraft()}
            >
              <X className="h-6 w-6" aria-hidden="true" />
            </button>
          </div>
          <ResponsiveDialogDescription className={addMode === 'roam_tag' ? 'rfdb-sub mt-1 text-left' : 'sr-only'}>
            {addMode === 'roam_tag'
              ? 'Invite a driver who already uses Roam Driver. They accept or decline in the app.'
              : `Step ${step} of 3: ${stepName}.`}
          </ResponsiveDialogDescription>
          {addMode === 'new_profile' ? (
            <div className="mt-4">
              <div className="mb-2 flex items-center justify-between text-sm">
                <span className="font-medium text-[var(--rfd-ink)]">
                  Step {step} of 3, {stepName}
                </span>
                <span className={cn('font-medium', step === 3 ? 'text-[var(--rfd-primary)]' : 'text-[var(--rfd-ink)]')}>
                  {step} of 3
                </span>
              </div>
              <div
                className="rfdb-progress"
                role="progressbar"
                aria-label="Add driver progress"
                aria-valuemin={1}
                aria-valuemax={3}
                aria-valuenow={step}
              >
                <span style={{ width: `${Math.round((step / 3) * 100)}%` }} />
              </div>
            </div>
          ) : null}
        </div>

        {addMode === 'roam_tag' ? (
          tagInviteSent ? (
            <div className={cn(pad, 'flex flex-col items-center gap-3 py-10 text-center')}>
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-500/15">
                <Check className="h-8 w-8 text-emerald-600 dark:text-emerald-400" strokeWidth={2.5} aria-hidden="true" />
              </span>
              <p className="rfdb-section">Invite sent</p>
              <p className="text-[15px] text-[var(--rfd-body)]">
                {formatDriverRoamTagDisplay(tagInviteSent.tag)}
                {tagInviteSent.name ? ` · ${tagInviteSent.name}` : ''}
              </p>
              <button type="button" className="rfd-btn rfd-btn-primary mt-3 w-full sm:w-auto" onClick={() => handleClose(false)}>
                Done
              </button>
            </div>
          ) : (
            <>
              <div className={cn(pad, 'rfdb-body py-6')}>
                <label htmlFor="add-driver-roam-tag" className="rfdb-label">
                  Driver&apos;s Roam Tag
                </label>
                <div className="relative">
                  <span
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[15px] font-semibold text-[var(--rfd-muted)]"
                    aria-hidden="true"
                  >
                    @
                  </span>
                  <input
                    id="add-driver-roam-tag"
                    className="rfdb-input"
                    style={{ paddingLeft: 32 }}
                    value={roamTag.replace(/^@+/, '')}
                    onChange={(e) => setRoamTag(e.target.value.replace(/^@+/, '').toLowerCase())}
                    placeholder="driver_handle"
                    autoCapitalize="none"
                    autoComplete="off"
                  />
                </div>
                <p className="rfdb-hint">They&apos;ll get an invite in the app to accept or decline.</p>
              </div>
              <div className={cn(pad, 'rfdb-foot flex items-center justify-between gap-3 py-5')}>
                <button
                  type="button"
                  className="rfd-btn rfd-btn-secondary"
                  onClick={() => {
                    setAddMode('new_profile');
                    setTagInviteSent(null);
                  }}
                >
                  Back
                </button>
                <button
                  type="button"
                  className="rfd-btn rfd-btn-primary"
                  disabled={createByTag.isPending || !normalizeDriverRoamTagName(roamTag)}
                  onClick={() => createByTag.mutate()}
                >
                  {createByTag.isPending ? 'Sending…' : 'Send invite'}
                </button>
              </div>
            </>
          )
        ) : (
          <FormProvider {...methods}>
            <form onSubmit={handleSubmit(onCreate)} className="flex min-h-0 flex-1 flex-col" noValidate>
              <div className={cn(pad, 'rfdb-body space-y-6 py-6')}>
                {hasTypedWork ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--rfd-panel)] px-4 py-2 text-sm text-[var(--rfd-body)]">
                    {confirmDiscard ? (
                      <>
                        <span>Start over? The typed details and photos will be lost.</span>
                        <span className="flex gap-2">
                          <button type="button" className="rfd-btn rfd-btn-secondary rfd-btn-sm" onClick={() => setConfirmDiscard(false)}>
                            Keep
                          </button>
                          <button type="button" className="rfd-btn rfd-btn-danger rfd-btn-sm" onClick={() => handleClose(true)}>
                            Start over
                          </button>
                        </span>
                      </>
                    ) : (
                      <>
                        <span>Your progress is kept if you close this.</span>
                        <button type="button" className="rfd-btn rfd-btn-secondary rfd-btn-sm" onClick={() => setConfirmDiscard(true)}>
                          Start over
                        </button>
                      </>
                    )}
                  </div>
                ) : null}

                {onPhotoScreen ? (
                  <div className="flex flex-col gap-3 rounded-2xl border border-[var(--rfd-line)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <span className="text-sm text-[var(--rfd-body)]">
                      Driver already uses Roam Driver? Invite them by their Roam Tag instead.
                    </span>
                    <button
                      type="button"
                      className="rfd-btn rfd-btn-secondary rfd-btn-sm shrink-0"
                      onClick={() => setAddMode('roam_tag')}
                    >
                      <AtSign className="h-4 w-4" aria-hidden="true" />
                      Invite by Roam Tag
                    </button>
                  </div>
                ) : null}

                {step === 1 && (
                  <AddDriverLicenseStep
                    licenseStep={licenseStep}
                    licenseFront={licenseFront}
                    licenseBack={licenseBack}
                    onLicenseFront={setLicenseFront}
                    onLicenseBack={setLicenseBack}
                    matchedDriver={matchedDriver}
                    onBackToPhotos={() => setLicenseStep('front-upload')}
                  />
                )}
                {(step === 2 || step === 3) && (
                  <AddDriverDetailsStep
                    step={step}
                    proofFile={proofFile}
                    onProofFile={setProofFile}
                    isScanning={isScanning}
                    onScanAddress={handleScanAddress}
                    matchedDriver={matchedDriver}
                  />
                )}
              </div>

              <div className={cn(pad, 'rfdb-foot py-5')}>
                <AddDriverModalFooter
                  step={step}
                  licenseStep={licenseStep}
                  isScanning={isScanning}
                  isLoading={isLoading}
                  hasFront={!!licenseFront}
                  hasBack={!!licenseBack}
                  onClose={() => handleClose(false)}
                  onReadLicence={() => void handleReadLicence()}
                  setLicenseStep={setLicenseStep}
                  setStep={setStep}
                  onConfirmDetails={() => {
                    const problems = step2Problems(getValues());
                    if (problems.length > 0) {
                      problems.forEach(([field, message]) => setError(field, { type: 'manual', message }));
                      toast.error(problems[0][1]);
                      return;
                    }
                    setStep(3);
                  }}
                />
              </div>
            </form>
          </FormProvider>
        )}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
