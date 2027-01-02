// Stitch: Roam Fleet sign-in flow — screens 11–17 (fleet setup steps + "Your fleet is ready")
import { businessTypeForLines, hasDriverWeeks } from '@roam/business-config';
import React, { useEffect, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { useAuth } from '../AuthContext';
import { provisionFleetOwnerAccount } from '../../../services/fleetOwnerAuth';
import { supabase } from '../../../utils/supabase/client';
import { API_ENDPOINTS } from '../../../services/apiConfig';
import { withProductLineHeaders } from '../../../config/productLine';
import { supabaseAnonFunctionHeaders } from '@roam/api-client';
import { DEFAULT_KIND, kindLabel, type OpenKindId } from '../../../config/transportKinds';
import { clearSignupKind, savedSignupKind, saveSignupKind } from '../../../utils/signupKind';
import { KIND_TITLE, KindPicker } from './KindPicker';
import {
  ArrowIcon,
  AuthHeading,
  AuthSplitShell,
  ErrorBox,
  FieldLabel,
  inputClass,
  PillButton,
  PrimaryButton,
  SecondaryButton,
  StepBars,
  TextField,
} from '../fleet-auth/AuthKit';

type WizardStep = 'kind' | 'company' | 'company-detail' | 'line-detail' | 'owner' | 'ready';

const STEP_NUMBER: Record<Exclude<WizardStep, 'ready'>, number> = {
  kind: 1,
  company: 2,
  'company-detail': 3,
  'line-detail': 4,
  owner: 5,
};

const PARISHES = [
  'Kingston',
  'St. Andrew',
  'St. Catherine',
  'Clarendon',
  'Manchester',
  'St. Elizabeth',
  'Westmoreland',
  'Hanover',
  'St. James',
  'Trelawny',
  'St. Ann',
  'St. Mary',
  'Portland',
  'St. Thomas',
];

const RIDE_APPS = ['Uber', 'inDrive', 'Roam', 'Other'];
const SIZE_BANDS = ['1–5', '6–15', '16–50', '50+'];

const splitList = (v: string) =>
  v
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

/* ── Small pieces ─────────────────────────────────────────────────────── */

function ChipGroup({
  options,
  selected,
  onToggle,
  label,
}: {
  options: string[];
  selected: string[];
  onToggle: (value: string) => void;
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2.5">
      {options.map((opt) => {
        const on = selected.includes(opt);
        return (
          <button
            key={opt}
            type="button"
            aria-pressed={on}
            onClick={() => onToggle(opt)}
            className={`min-h-[44px] rounded-full border px-5 text-sm font-medium transition-colors ${
              on
                ? 'border-[#4f46e5] bg-[#4f46e5] text-[#ffffff] dark:border-[#818cf8] dark:bg-[#818cf8] dark:text-[#0b0b14]'
                : 'border-[#e2e8f0] bg-[#ffffff] text-[#334155] hover:border-[#cbd5e1] dark:border-[#2a2a35] dark:bg-[#16161f] dark:text-[#e2e8f0]'
            }`}
          >
            {opt}
          </button>
        );
      })}
    </div>
  );
}

function Question({ children }: { children: React.ReactNode }) {
  return <p className="mb-3 text-[14px] font-medium text-[#334155] dark:text-[#e2e8f0]">{children}</p>;
}

function NavRow({
  onBack,
  onNext,
  nextLabel = 'Continue',
  nextDisabled,
  loading,
}: {
  onBack: () => void;
  onNext: () => void;
  nextLabel?: string;
  nextDisabled?: boolean;
  loading?: boolean;
}) {
  return (
    <div className="mt-8 flex gap-4">
      <SecondaryButton type="button" className="flex-1" onClick={onBack}>
        Back
      </SecondaryButton>
      <PrimaryButton type="button" className="flex-1" disabled={nextDisabled} loading={loading} onClick={onNext}>
        {nextLabel}
      </PrimaryButton>
    </div>
  );
}

/* ── Wizard ───────────────────────────────────────────────────────────── */

export function FleetOwnerSignupComplete({
  fromRoamdriver,
}: {
  fromRoamdriver?: boolean;
}) {
  const { user, signOut } = useAuth();
  // Picked before Google or Apple: go on from there. Nothing kept: ask.
  const [keptKind] = useState(savedSignupKind);
  const [kind, setKind] = useState<OpenKindId>(keptKind ?? DEFAULT_KIND);
  const [step, setStep] = useState<WizardStep>(keptKind ? 'company' : 'kind');
  // A new Google/Apple account can land here even when joining is invite-only; say so
  // now instead of at the last step (the server refuses to create the fleet).
  const [inviteOnly, setInviteOnly] = useState(false);
  const [freeDays, setFreeDays] = useState<number | null>(null);
  useEffect(() => {
    fetch(`${API_ENDPOINTS.admin}/platform-status`, {
      headers: withProductLineHeaders(supabaseAnonFunctionHeaders()),
    })
      .then((res) => res.json())
      .then((data) => {
        setInviteOnly(data?.registrationMode === 'invite_only');
        setFreeDays(data?.trialDays ?? null);
      })
      .catch(() => {});
  }, []);
  const [companyName, setCompanyName] = useState('');
  const [tradingName, setTradingName] = useState('');
  const [parish, setParish] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [trn, setTrn] = useState('');
  const [ridesharePlatforms, setRidesharePlatforms] = useState('');
  const [fleetSize, setFleetSize] = useState('');
  const [name, setName] = useState(
    (user?.user_metadata?.name as string) ||
      (user?.user_metadata?.full_name as string) ||
      user?.email?.split('@')[0] ||
      '',
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openingDashboard, setOpeningDashboard] = useState(false);

  const go = (next: WizardStep) => {
    setError(null);
    setStep(next);
  };

  const toggleInList = (value: string, current: string, set: (v: string) => void) => {
    const list = splitList(current);
    set((list.includes(value) ? list.filter((v) => v !== value) : [...list, value]).join(', '));
  };

  const finish = async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;
      if (!token) throw new Error('Session expired. Please sign in again.');

      const trimmedCompany = companyName.trim();
      const trimmedName = name.trim();

      // Also says this login belongs to Roam Fleet: older servers refuse the next call without it.
      const { error: detailsError } = await supabase.auth.updateUser({
        data: {
          name: trimmedName || undefined,
          companyName: trimmedCompany || undefined,
          serviceLines: [kind],
          businessType: businessTypeForLines([kind]),
          onboarding: {
            tradingName: tradingName.trim() || undefined,
            parish: parish.trim() || undefined,
            contactPhone: contactPhone.trim() || undefined,
            trn: trn.trim() || undefined,
            ridesharePlatforms: ridesharePlatforms.trim() || undefined,
            fleetSize: fleetSize.trim() || undefined,
          },
        },
      });
      if (detailsError) throw detailsError;

      if (trimmedCompany) {
        localStorage.setItem('roam_fleet_name', trimmedCompany);
        window.dispatchEvent(new Event('fleetNameUpdated'));
      }

      const result = await provisionFleetOwnerAccount(token, {
        name: trimmedName || undefined,
        companyName: trimmedCompany || undefined,
        serviceLines: [kind],
        alsoDrive: hasDriverWeeks([kind]),
      });
      if (!result.success) throw new Error(result.error || 'Could not create fleet.');

      clearSignupKind();
      localStorage.setItem('roam_fleet_show_checklist', '1');
      setStep('ready');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  };

  const openDashboard = async () => {
    setOpeningDashboard(true);
    try {
      // New owner rights live in a fresh sign-in token.
      await supabase.auth.refreshSession();
    } catch {
      /* the dashboard re-checks on load */
    }
    window.history.replaceState({}, '', '/');
    window.location.reload();
  };

  const signedInAs = user?.email ? (
      <div className="mt-8 flex flex-wrap items-center justify-center gap-2 text-[13px] text-[#64748b] dark:text-[#a1a1aa]">
        <span>Signed in as {user.email}</span>
        <PillButton
          onClick={() => {
            void signOut().then(() => {
              window.history.replaceState({}, '', '/signup');
              window.location.href = '/signup';
            });
          }}
        >
          Not you?
        </PillButton>
      </div>
  ) : null;

  const errorBox = error ? <ErrorBox title={error} /> : null;
  const bars = step !== 'ready' ? <StepBars current={STEP_NUMBER[step]} total={5} /> : null;

  if (inviteOnly && step !== 'ready') {
    return (
      <AuthSplitShell>
        <AuthHeading
          title="Joining is by invite only"
          subtitle={`${user?.email ? `${user.email} isn't part of a fleet yet. ` : ''}New fleets can't sign up right now. Ask the fleet owner to invite you, then sign in again.`}
        />
        <SecondaryButton
          type="button"
          onClick={() => {
            void signOut().then(() => {
              window.history.replaceState({}, '', '/');
              window.location.href = '/';
            });
          }}
        >
          Sign out
        </SecondaryButton>
      </AuthSplitShell>
    );
  }

  /* ── Ready ── */
  if (step === 'ready') {
    const company = companyName.trim() || 'Your fleet';
    return (
      <AuthSplitShell>
        <div className="text-center">
          <div className="relative mx-auto mb-8 h-28 w-28" aria-hidden>
            <span className="absolute left-1 top-3 h-2 w-2 rounded-full bg-[#818cf8]" />
            <span className="absolute right-2 top-5 h-2.5 w-2.5 rounded-full bg-[#10b981]" />
            <span className="absolute bottom-6 left-0 h-1.5 w-1.5 rounded-full bg-[#c4b5fd]" />
            <span className="absolute bottom-3 right-4 h-2 w-2 rounded-full bg-[#818cf8]" />
            <span className="absolute bottom-1 left-5 h-2.5 w-2.5 rounded-full bg-[#34d399]" />
            <div className="absolute inset-4 flex items-center justify-center rounded-full bg-[#ecfdf5] dark:bg-[#064e3b]">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#059669]">
                <Check className="h-7 w-7 text-[#ffffff]" strokeWidth={3} />
              </div>
            </div>
          </div>
          <AuthHeading center title={`${company} is ready`} subtitle="Here's what to do first:" />
        </div>
        <ol className="mb-8 divide-y divide-[#e2e8f0] rounded-[20px] border border-[#e2e8f0] bg-[#ffffff] px-6 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_24px_rgba(15,23,42,0.06)] dark:divide-[#2a2a35] dark:border-[#2a2a35] dark:bg-[#16161f]">
          {(hasDriverWeeks([kind]) ? ['Add your first car', 'Add your drivers', 'Invite your office staff'] : ['Add your first car', 'Set its rental price', 'Add your agreement wording']).map((text, i) => (
            <li key={text} className="flex items-center gap-4 py-5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#eef2ff] text-sm font-semibold text-[#4f46e5] dark:bg-[#1e1b4b] dark:text-[#a5b4fc]">
                {i + 1}
              </span>
              <span className="text-[15px] text-[#0f172a] dark:text-[#f8fafc]">{text}</span>
            </li>
          ))}
        </ol>
        <PrimaryButton type="button" loading={openingDashboard} onClick={() => void openDashboard()}>
          Go to my dashboard
          {!openingDashboard ? <ArrowIcon /> : null}
        </PrimaryButton>
      </AuthSplitShell>
    );
  }

  return (
    <AuthSplitShell>
      {bars}

      {/* Step 1 — what the fleet runs */}
      {step === 'kind' && (
        <>
          <AuthHeading title={KIND_TITLE} />
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveSignupKind(kind);
              go('company');
            }}
          >
            <KindPicker value={kind} onChange={setKind} freeDays={freeDays} />
            <PrimaryButton type="submit" className="mt-6">
              Continue
            </PrimaryButton>
          </form>
          {signedInAs}
        </>
      )}

      {/* Step 2 — company name */}
      {step === 'company' && (
        <>
          <AuthHeading
            title="What's your company called?"
            subtitle={
              fromRoamdriver
                ? 'Finish setting up Roam Fleet. You can keep using Roam Driver with the same account.'
                : hasDriverWeeks([kind]) ? 'This is the name your drivers and staff will see.' : 'This is the name your renters and staff will see.'
            }
          />
          {errorBox}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (companyName.trim()) go('company-detail');
            }}
          >
            <TextField
              id="fleet-company-name"
              label="Company or fleet name"
              placeholder="Island Cabs Ltd"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              autoFocus
            />
            <div className="mt-8 flex gap-4">
              <SecondaryButton type="button" className="flex-1" onClick={() => go('kind')}>
                Back
              </SecondaryButton>
              <PrimaryButton type="submit" className="flex-1" disabled={!companyName.trim()}>
                Continue
              </PrimaryButton>
            </div>
          </form>
          {signedInAs}
        </>
      )}

      {/* Step 3 — company details */}
      {step === 'company-detail' && (
        <>
          <AuthHeading title="A few more details" subtitle="You can change these later in Settings." />
          {errorBox}
          <div className="space-y-5">
            <TextField
              id="trading-name"
              label="Trading name"
              optional
              value={tradingName}
              onChange={(e) => setTradingName(e.target.value)}
            />
            <div>
              <FieldLabel htmlFor="parish">Parish</FieldLabel>
              <div className="relative">
                <select
                  id="parish"
                  value={parish}
                  onChange={(e) => setParish(e.target.value)}
                  className={`${inputClass()} appearance-none pr-10`}
                >
                  <option value="">Choose a parish</option>
                  {PARISHES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748b]" aria-hidden />
              </div>
            </div>
            <div>
              <FieldLabel htmlFor="contact-phone">Contact phone</FieldLabel>
              <div className="relative">
                <span className="pointer-events-none absolute left-4 top-1/2 flex -translate-y-1/2 items-center gap-2 border-r border-[#e2e8f0] pr-3 text-sm text-[#334155] dark:border-[#2a2a35] dark:text-[#e2e8f0]">
                  <span aria-hidden>🇯🇲</span>+1
                </span>
                <input
                  id="contact-phone"
                  type="tel"
                  autoComplete="tel"
                  placeholder="876-555-0142"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  className={`${inputClass()} pl-[92px]`}
                />
              </div>
            </div>
            <TextField
              id="trn"
              label="TRN / GCT number"
              optional
              placeholder="123-456-789"
              value={trn}
              onChange={(e) => setTrn(e.target.value)}
            />
          </div>
          <NavRow onBack={() => go('company')} onNext={() => go('line-detail')} />
        </>
      )}

      {/* Step 4 — about the fleet */}
      {step === 'line-detail' && (
        <>
          <AuthHeading title="Tell us about your fleet" subtitle="This helps us set up your dashboard." />
          {errorBox}
          <div>
                {hasDriverWeeks([kind]) ? <>
                <Question>Which ride apps do you use?</Question>
                <ChipGroup
                  label="Ride apps"
                  options={RIDE_APPS}
                  selected={splitList(ridesharePlatforms)}
                  onToggle={(v) => toggleInList(v, ridesharePlatforms, setRidesharePlatforms)}
                />
                </> : null}
                <div className={hasDriverWeeks([kind]) ? 'mt-6' : ''}>
                  <Question>{hasDriverWeeks([kind]) ? 'How many drivers?' : 'How many cars?'}</Question>
                  <ChipGroup
                    label={hasDriverWeeks([kind]) ? 'Number of drivers' : 'Number of cars'}
                    options={SIZE_BANDS}
                    selected={fleetSize ? [fleetSize] : []}
                    onToggle={(v) => setFleetSize(fleetSize === v ? '' : v)}
                  />
                </div>
          </div>
          <NavRow onBack={() => go('company-detail')} onNext={() => go('owner')} />
        </>
      )}

      {/* Step 5 — about you */}
      {step === 'owner' && (
        <>
          <AuthHeading title="Last step — about you" subtitle="You'll be the owner of this fleet." />
          {errorBox}
          <TextField
            id="fleet-owner-name"
            label="Your full name"
            autoComplete="name"
            placeholder="Your name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <div className="mt-6 rounded-[20px] border border-[#e2e8f0] bg-[#f8fafc] p-6 dark:border-[#2a2a35] dark:bg-[#16161f]">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-[17px] font-semibold text-[#0f172a] dark:text-[#f8fafc]">Your fleet</span>
              <PillButton onClick={() => go('company')}>Edit</PillButton>
            </div>
            <dl className="divide-y divide-[#e2e8f0] text-[15px] dark:divide-[#2a2a35]">
              {[
                ['Company', companyName.trim()],
                ['Parish', parish || '—'],
                ['Runs', kindLabel(kind)],
              ].map(([k, v]) => (
                <div key={k} className="flex items-center justify-between gap-4 py-3">
                  <dt className="text-[#64748b] dark:text-[#a1a1aa]">{k}</dt>
                  <dd className="text-right font-medium text-[#0f172a] dark:text-[#f8fafc]">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
          <NavRow
            onBack={() => go('line-detail')}
            onNext={() => void finish()}
            nextLabel="Create my fleet"
            loading={loading}
          />
        </>
      )}
    </AuthSplitShell>
  );
}
