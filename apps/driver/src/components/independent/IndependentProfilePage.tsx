// Section 07 (Stitch P2 profile_seat_memory / profile_choose_roam_tag / personal_information_seat_settings_sheet):
// Profile in the Cockpit look. Same data and save rules as before (saved copies, needs-signal, locked tag).
import { useFleetPlan } from '../../hooks/useFleetPlan';
import React, { useCallback, useEffect, useMemo, useState, useId } from 'react';
import { actionErrorText, NeedsSignalNote, useNeedsSignal } from '../offline/NeedsSignal';
import { toast } from 'sonner';
import { Building2, ChevronRight, CircleCheck, Clock, Copy, Star, User } from 'lucide-react';
import { formatDriverRoamTagDisplay, normalizeDriverRoamTagName, validateDriverRoamTagName } from '@roam/types';
import { useAuth } from '../../contexts/AuthContext';
import { useDriver } from '../../contexts/DriverContext';
import { useCurrentDriver } from '../../hooks/useCurrentDriver';
import { useDriverProfileExtras } from '../../hooks/useDriverProfileExtras';
import { api } from '../../services/api';
import { claimDriverRoamTag } from '../../lib/driverRoamTagService';
import { buildProfileDocuments, documentsSummary } from './profileDocuments';
import { useMyBankAccount } from '../../hooks/useMyBankAccount';
import { useSavedInvites, useSavedRoamTag } from '../../hooks/useSavedProfileBits';
import { SavedCopyNote } from '../offline/SavedCopyNote';
import { InfoTip } from '../cockpit/InfoTip';
import { Skeleton } from '../cockpit/CockpitState';
import { CockpitSheet } from '../cockpit/CockpitSheet';
import { Screen, ScreenTabs, TabPanel } from '../frame/Screen';
import { Chip } from '../fleet/expenses/ExpenseListParts';
import { CK_INPUT } from '../fleet/expenses/ExpenseStepParts';

type Props = {
  onNavigate: (page: string) => void;
};

function Row({ label, value, onClick, icon: Icon, children }: { label: string; value?: string; onClick: () => void; icon?: typeof User; children?: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-16 w-full items-center gap-3 px-5 py-3 text-left">
      {Icon ? <Icon className="h-5 w-5 shrink-0 ck-muted" aria-hidden /> : null}
      <span className="shrink-0 text-[17px] ck-text">{label}</span>
      <span className="min-w-0 flex-1 truncate text-right text-[15px] ck-muted">{children ?? value}</span>
      <ChevronRight className="h-5 w-5 shrink-0 ck-muted" aria-hidden />
    </button>
  );
}

export function IndependentProfilePage({ onNavigate }: Props) {
  const plan = useFleetPlan();
  const { user } = useAuth();
  const { fleet, profile, isFleetDriver } = useDriver();
  const { driverRecord, loading: driverLoading } = useCurrentDriver();
  const { vehicle, metrics, loading: extrasLoading, known: vehicleKnown, block: extrasBlock } = useDriverProfileExtras(driverRecord, user);
  const [personalOpen, setPersonalOpen] = useState(false);
  const [tagOpen, setTagOpen] = useState(false);
  const [roamTagDraft, setRoamTagDraft] = useState('');
  const [roamTagLocked, setRoamTagLocked] = useState(false);
  const [roamTagSaving, setRoamTagSaving] = useState(false);
  const needsSignal = useNeedsSignal();
  // Driver offline L5 (G2-14 / G2-17): the Roam Tag and the invite count come from saved copies.
  const tagBlock = useSavedRoamTag(Boolean(user?.id));
  const invitesBlock = useSavedInvites(Boolean(user?.id));
  const pendingInviteCount = invitesBlock.data?.invites.length ?? 0;
  const roamTagLoading = Boolean(user?.id) && tagBlock.state === 'loading';
  const savedTag = tagBlock.data;
  useEffect(() => {
    if (!savedTag || roamTagSaving) return;
    setRoamTagDraft(savedTag.tag);
    setRoamTagLocked(savedTag.locked);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedTag?.tag, savedTag?.locked]);
  // With no tag on this phone and no signal, the box is read-only (nothing can be saved anyway).
  const tagUnknown = !savedTag && !roamTagLoading;

  const saveRoamTag = useCallback(async () => {
    if (roamTagLocked) return;
    const localCheck = validateDriverRoamTagName(roamTagDraft);
    if (localCheck) {
      const messages: Record<string, string> = {
        tag_length: 'Pick something between 3 and 24 characters.',
        tag_format: 'Use letters, numbers, and underscores only — no spaces.',
        tag_reserved: 'That name isn’t available. Try a different @tag.',
      };
      toast.error(messages[localCheck] || 'Invalid Roam Tag');
      return;
    }
    setRoamTagSaving(true);
    const result = await claimDriverRoamTag(normalizeDriverRoamTagName(roamTagDraft)).catch((e: unknown) => ({
      ok: false as const,
      error: actionErrorText(e, "Couldn't save your Roam Tag. Try again."),
    }));
    setRoamTagSaving(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    setRoamTagDraft(result.tag.custom_tag_name || roamTagDraft);
    setRoamTagLocked(true);
    toast.success('Roam Tag saved');
    void tagBlock.refresh();
  }, [roamTagDraft, roamTagLocked, tagBlock]);

  const copyRoamTag = useCallback(async () => {
    const tag = formatDriverRoamTagDisplay(roamTagDraft);
    if (!tag || tag === '@') return;
    try {
      await navigator.clipboard.writeText(tag);
      toast.success('Roam Tag copied');
    } catch {
      toast.error('Could not copy — try selecting the tag instead');
    }
  }, [roamTagDraft]);

  const avatarUrl =
    (driverRecord?.avatarUrl as string | undefined) ||
    (user?.user_metadata?.avatar_url as string | undefined) ||
    (user?.user_metadata?.picture as string | undefined) ||
    null;

  const name = driverRecord?.name || user?.user_metadata?.name || 'Driver';
  const displayId = driverRecord?.driverId || driverRecord?.id || user?.id || 'UNKNOWN';
  const idShort = `DRV-${String(displayId).replace(/-/g, '').slice(0, 5).toUpperCase()}`;
  const initials = name
    .split(' ')
    .map((n: string) => n[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);

  const rating = String(metrics?.ratingLast500 ?? driverRecord?.rating ?? '5.0');
  const statusLabel = (driverRecord?.status as string) || 'Active';
  const isActive = statusLabel.toLowerCase() === 'active';
  const fleetName = isFleetDriver ? fleet?.name || profile?.fleetName || null : null;

  // Same rules as Documents (L3): offline, nothing the phone can't know is shown as Valid or Missing.
  const documents = useMemo(
    () => buildProfileDocuments(driverRecord, vehicle, { vehicleKnown, offline: needsSignal }),
    [driverRecord, vehicle, vehicleKnown, needsSignal],
  );
  const docSummary = documentsSummary(documents);

  const plate = (vehicle?.licensePlate ?? vehicle?.plateNumber) as string | undefined;
  const vehicleLine = vehicle
    ? [`${vehicle.make ?? ''} ${vehicle.model ?? ''} ${vehicle.year ?? ''}`.trim(), plate].filter(Boolean).join(' · ') || 'Assigned vehicle'
    : vehicleKnown
      ? 'No vehicle assigned'
      : 'Needs signal';

  // A fleet driver's account lives in its own private place; the last 4 digits only.
  const bank = useMyBankAccount();
  const bankLine = needsSignal
    ? 'Needs signal'
    : bank.query.isLoading
      ? ''
      : bank.query.isError
        ? "Couldn't load"
        : bank.account
          ? `••${bank.account.last4 ?? ''}`
          : 'Add to get paid';

  const loading = driverLoading || extrasLoading;
  const tagText = roamTagDraft.replace(/^@+/, '');

  return (
    <Screen title="Profile" bodyClassName="gap-3">
      <SavedCopyNote blocks={[extrasBlock, tagBlock]} bellOnly />

      <section className="ck-glass rounded-3xl p-4" aria-label="Driver">
        {loading ? (
          <div className="flex items-center gap-4" role="status" aria-label="Loading">
            <Skeleton className="h-16 w-16 !rounded-full" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-6 w-40" />
              <Skeleton className="h-5 w-28" />
            </div>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-4">
              <span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[var(--ck-mint)] bg-[var(--ck-chip-active-bg)] text-[22px] font-bold ck-accent">
                {avatarUrl ? <img src={avatarUrl} alt="" className="h-full w-full object-cover" /> : initials}
              </span>
              <div className="min-w-0">
                <p className="ck-head truncate text-[24px] font-bold leading-tight ck-text">{name}</p>
                {fleetName ? (
                  <span className="mt-1 inline-flex min-h-8 max-w-full items-center gap-2 rounded-full border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] px-3 text-[14px] ck-text">
                    <Building2 className="h-4 w-4 shrink-0 ck-accent" aria-hidden />
                    <span className="truncate">{fleetName}</span>
                  </span>
                ) : (
                  <p className="text-[14px] ck-muted">ID: {idShort}</p>
                )}
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Chip tone="neutral" icon={Star}>{rating} rating</Chip>
              <Chip tone={isActive ? 'mint' : 'gold'} icon={isActive ? CircleCheck : Clock}>
                {statusLabel.charAt(0).toUpperCase() + statusLabel.slice(1)}
              </Chip>
            </div>
          </>
        )}
      </section>

      <section aria-label="Your details" className="ck-glass divide-y divide-[var(--ck-raised-border)] overflow-hidden rounded-3xl">
        <Row label="Roam Tag" onClick={() => setTagOpen(true)}>
          {roamTagLoading ? '' : roamTagLocked ? <span className="font-semibold ck-accent">@{tagText}</span> : tagUnknown ? 'Needs signal' : 'Choose yours'}
        </Row>
        <Row label="Fleet invites" onClick={() => onNavigate('fleet-invites')}>
          {pendingInviteCount > 0 ? (
            <Chip tone="gold" icon={Clock}>{pendingInviteCount} waiting</Chip>
          ) : (
            'No requests waiting'
          )}
        </Row>
        <Row label="Documents" value={loading ? '' : docSummary} onClick={() => onNavigate('documents')} />
        <Row label="My Vehicle" value={loading ? '' : vehicleLine} onClick={() => onNavigate('vehicle')} />
        {isFleetDriver && plan.has('driver_pay') ? <Row label="Bank account" value={bankLine} onClick={() => onNavigate('my-bank')} /> : null}
        <Row label="Personal information" onClick={() => setPersonalOpen(true)} />
      </section>

      <CockpitSheet open={tagOpen} onOpenChange={setTagOpen} title={roamTagLocked || roamTagLoading ? 'Roam Tag' : 'Choose your Roam Tag'} dismissible={!roamTagSaving}>
        <section className="pb-2" aria-label="Roam Tag">
          {roamTagLoading ? (
            <div role="status" aria-label="Loading your Roam Tag" className="space-y-2">
              <Skeleton className="h-5 w-24" />
              <Skeleton className="h-7 w-48" />
            </div>
          ) : roamTagLocked ? (
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1">
                  <p className="text-[15px] ck-muted">Your tag</p>
                  <InfoTip label="About your Roam Tag" text="Fleets invite you by this tag. It can't be changed." />
                </div>
                <p className="truncate text-[24px] font-bold ck-accent">@{tagText}</p>
              </div>
              <button
                type="button"
                aria-label="Copy Roam Tag"
                onClick={() => void copyRoamTag()}
                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)] ck-text"
              >
                <Copy className="h-5 w-5" aria-hidden />
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center gap-1">
                <p className="text-[15px] ck-muted">Fleets find you by this tag</p>
                <InfoTip label="About your Roam Tag" text="Fleets invite you by this tag. 3–24 letters, numbers or _. You can't change it later." />
              </div>
              <div className="relative">
                <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[16px] ck-muted">@</span>
                <input
                  value={tagText}
                  readOnly={tagUnknown}
                  aria-label="Roam Tag"
                  onChange={(e) =>
                    setRoamTagDraft(
                      e.target.value
                        .replace(/^@+/, '')
                        .toLowerCase()
                        .replace(/[^a-z0-9_]/g, ''),
                    )
                  }
                  placeholder="your_tag"
                  className={`${CK_INPUT} pl-9`}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                />
              </div>
              {tagUnknown ? (
                <p className="text-[14px] ck-muted" data-testid="roam-tag-unknown">
                  Connect to see your Roam Tag.
                </p>
              ) : (
                <>
                  <button
                    type="button"
                    className="ck-btn ck-btn-primary w-full"
                    disabled={roamTagSaving || needsSignal || !normalizeDriverRoamTagName(roamTagDraft)}
                    onClick={() => void saveRoamTag()}
                  >
                    {roamTagSaving ? 'Saving…' : 'Save Roam Tag'}
                  </button>
                  {needsSignal ? <NeedsSignalNote className="flex justify-center" /> : null}
                </>
              )}
            </div>
          )}
        </section>
      </CockpitSheet>

      <PersonalInfoSheet
        open={personalOpen}
        onOpenChange={setPersonalOpen}
        name={name}
        email={driverRecord?.email || user?.email || ''}
        phone={(driverRecord?.phone as string) || '—'}
        driverId={idShort}
        withBank={!isFleetDriver}
      />
    </Screen>
  );
}

function PersonalInfoSheet({
  open,
  onOpenChange,
  name,
  email,
  phone,
  driverId,
  withBank,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  name: string;
  email: string;
  phone: string;
  driverId: string;
  /** Independent drivers only; a fleet driver has the Bank account row. */
  withBank: boolean;
}) {
  const [bankInfo, setBankInfo] = useState({
    accountName: '',
    bankName: '',
    branch: '',
    accountNumber: '',
    accountType: 'Savings',
  });
  const [hasSavedBankInfo, setHasSavedBankInfo] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [picked, setTab] = useState<'details' | 'bank'>('details');
  const tab = withBank ? picked : 'details';
  const { driverRecord } = useCurrentDriver();
  // G3-16: bank details are saved only with signal and never kept on the phone.
  const needsSignal = useNeedsSignal();

  useEffect(() => {
    if (driverRecord?.bankInfo) {
      setBankInfo(driverRecord.bankInfo);
      if (driverRecord.bankInfo.accountNumber) setHasSavedBankInfo(true);
    }
  }, [driverRecord]);

  const saveBankInfo = async () => {
    if (!driverRecord) return;
    setIsSaving(true);
    try {
      await api.saveDriver({ ...driverRecord, bankInfo });
      toast.success('Bank details saved');
      setHasSavedBankInfo(true);
    } catch (e) {
      toast.error(actionErrorText(e, "Couldn't save your bank details. Try again."));
    } finally {
      setIsSaving(false);
    }
  };

  const requestChange = (
    <button
      type="button"
      className="ck-btn ck-btn-secondary w-full"
      disabled={needsSignal}
      onClick={() => toast.message('Change requests are reviewed by support')}
    >
      Request change
    </button>
  );

  return (
    <CockpitSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Personal information"
      tall
      dismissible={!isSaving}
      footer={
        <>
          {tab === 'details' ? (
            <>
              {needsSignal ? <NeedsSignalNote className="flex justify-center" /> : null}
              {requestChange}
            </>
          ) : needsSignal ? (
            <NeedsSignalNote className="flex justify-center" />
          ) : hasSavedBankInfo ? (
            <button type="button" className="ck-btn ck-btn-secondary w-full" onClick={() => toast.message('Contact support to update bank details')}>
              Change bank details
            </button>
          ) : (
            <button type="button" className="ck-btn ck-btn-primary w-full" onClick={() => void saveBankInfo()} disabled={isSaving || needsSignal}>
              {isSaving ? 'Saving…' : 'Save bank details'}
            </button>
          )}
        </>
      }
    >
      {withBank ? <div className="mb-4">
        <ScreenTabs
          label="Personal information"
          idBase="personal"
          tabs={[
            { id: 'details', label: 'Details' },
            { id: 'bank', label: 'Bank' },
          ]}
          value={tab}
          onChange={setTab}
        />
      </div> : null}
      <TabPanel idBase="personal" tab={tab}>
        {tab === 'details' ? (
        <div>
          <div className="mb-2 flex items-center justify-between">
            <p className="text-[15px] ck-muted">Your details</p>
            <InfoTip label="About your details" text="Your fleet or Roam support changes these. Tap Request change." />
          </div>
          <dl className="divide-y divide-[var(--ck-raised-border)] rounded-3xl border border-[var(--ck-raised-border)] bg-[var(--ck-raised)]">
            {[
              ['Full name', name],
              ['Email', email],
              ['Phone', phone],
              ['Driver ID', driverId],
            ].map(([k, v]) => (
              <div key={k} className="flex min-h-14 items-center justify-between gap-4 px-5">
                <dt className="shrink-0 text-[15px] ck-muted">{k}</dt>
                <dd className="min-w-0 truncate text-right text-[16px] ck-text">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
        ) : (
        <div className="space-y-4">
          {needsSignal ? (
            <p className="text-[15px] ck-muted" data-testid="bank-not-saved">
              Bank details are not saved on this phone. Connect to see or change them.
            </p>
          ) : (
            <>
              <EditableField
                label="Name on account"
                placeholder="As it appears at the bank"
                value={bankInfo.accountName}
                onChange={(v) => setBankInfo((p) => ({ ...p, accountName: v }))}
                readOnly={hasSavedBankInfo}
              />
              <EditableField label="Bank name" value={bankInfo.bankName} onChange={(v) => setBankInfo((p) => ({ ...p, bankName: v }))} readOnly={hasSavedBankInfo} />
              <EditableField label="Branch" value={bankInfo.branch} onChange={(v) => setBankInfo((p) => ({ ...p, branch: v }))} readOnly={hasSavedBankInfo} />
              <EditableField
                label="Account number"
                value={bankInfo.accountNumber}
                inputMode="numeric"
                onChange={(v) => setBankInfo((p) => ({ ...p, accountNumber: v }))}
                readOnly={hasSavedBankInfo}
              />
            </>
          )}
        </div>
        )}
      </TabPanel>
    </CockpitSheet>
  );
}

function EditableField({
  label,
  value,
  onChange,
  readOnly,
  placeholder,
  inputMode,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  readOnly?: boolean;
  placeholder?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
}) {
  const id = useId();
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-[15px] ck-muted">
        {label}
      </label>
      <input
        id={id}
        value={value}
        placeholder={placeholder}
        inputMode={inputMode}
        onChange={(e) => onChange(e.target.value)}
        readOnly={readOnly}
        className={`${CK_INPUT} ${readOnly ? 'opacity-80' : ''}`}
      />
    </div>
  );
}
