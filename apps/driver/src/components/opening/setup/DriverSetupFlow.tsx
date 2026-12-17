import React, { useEffect, useRef, useState } from 'react';
import { differenceInYears, format, isValid, parseISO } from 'date-fns';
import type { User } from '@supabase/supabase-js';
import {
  Briefcase,
  Calendar,
  Car,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Send,
  Link2,
} from 'lucide-react';
import { normalizeFleetTagName } from '@roam/types';
import { supabase } from '../../../utils/supabase/client';
import { useAuth } from '../../../contexts/AuthContext';
import { useDriver, type DriverProfile } from '../../../contexts/DriverContext';
import { api } from '../../../services/api';
import { saveDriverOnboardingProfile } from '../../../utils/saveDriverProfile';
import { getAuthErrorMessage } from '../../../utils/supabaseAuthErrors';
import { toE164ForCountry } from '../../../utils/phoneE164';
import { DEFAULT_PHONE_COUNTRY, flagEmoji, type PhoneCountry } from '../../../utils/phoneCountries';
import { useIpDefaultCountry } from '../../../hooks/useIpDefaultCountry';
import {
  GOOGLE_ONBOARDING_ARCHETYPE,
  GOOGLE_ONBOARDING_PHONE,
  defaultRoamFleetSignupUrl,
} from '../../../utils/googleDriverSignup';
import {
  BackButton,
  CheckRow,
  Field,
  FieldError,
  Heading,
  IconTile,
  Notice,
  OpeningPage,
  PrimaryButton,
  ProgressSteps,
  SecondaryButton,
  SignOutButton,
  TextInput,
} from '../OpeningKit';
import { DobSheet, MIN_DRIVER_AGE } from './DobSheet';
import { CountrySheet } from './CountrySheet';
import { useSignOutWithSavedWork } from '../../offline/SignOutSavedWorkSheet';

type Step = 'about' | 'phone' | 'drive' | 'join' | 'own';
type Gender = 'male' | 'female';

/** Name the sign-in provider already gave us (saved first_name/last_name, else Apple/Google full name). */
export function providerName(user: Pick<User, 'user_metadata'> | null): { first: string; last: string } {
  const meta = (user?.user_metadata ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const first = str(meta.first_name) || str(meta.given_name);
  const last = str(meta.last_name) || str(meta.family_name);
  if (first || last) return { first, last };
  const full = str(meta.full_name) || str(meta.name);
  if (!full || full.includes('@')) return { first: '', last: '' };
  const parts = full.split(/\s+/);
  return { first: parts[0] ?? '', last: parts.slice(1).join(' ') };
}

export function userSignedInWithApple(user: Pick<User, 'identities' | 'app_metadata'> | null): boolean {
  if (user?.identities?.some(i => i.provider === 'apple')) return true;
  return user?.app_metadata?.provider === 'apple';
}

/** "8765550142" → "876 555 0142" for 10-digit numbers; other lengths stay as typed. */
export function formatNational(digits: string): string {
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)} ${digits.slice(3)}`;
  if (digits.length <= 10) return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
  return digits;
}

function initialStep(profile: DriverProfile | null): Step {
  if (profile?.onboardingStep === GOOGLE_ONBOARDING_ARCHETYPE) return 'drive';
  if (profile?.onboardingStep === GOOGLE_ONBOARDING_PHONE) return 'phone';
  return 'about';
}

function nationalFromProfile(phone: string | undefined, country: PhoneCountry): string {
  const digits = (phone ?? '').replace(/\D/g, '');
  if (!digits) return '';
  return digits.startsWith(country.dial) && digits.length > country.nationalMaxLen
    ? digits.slice(country.dial.length)
    : digits.slice(-country.nationalMaxLen);
}

/**
 * First-time setup for every new driver (email, Google or Apple):
 * About you → Your phone number → How do you drive? → (Join a fleet | I run a fleet) → home.
 */
export function DriverSetupFlow() {
  const { user } = useAuth();
  const { requestSignOut, sheet: signOutSheet } = useSignOutWithSavedWork();
  const { profile, refreshProfile } = useDriver();
  const [step, setStep] = useState<Step>(() => initialStep(profile));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  /* About you */
  const fromProvider = providerName(user);
  const [firstName, setFirstName] = useState(profile?.firstName ?? fromProvider.first);
  const [lastName, setLastName] = useState(profile?.lastName ?? fromProvider.last);
  const [dob, setDob] = useState<Date | undefined>(() => {
    const d = profile?.dateOfBirth ? parseISO(profile.dateOfBirth) : undefined;
    return d && isValid(d) ? d : undefined;
  });
  const [dobOpen, setDobOpen] = useState(false);
  const [gender, setGender] = useState<Gender | null>(
    profile?.gender === 'male' || profile?.gender === 'female' ? profile.gender : null,
  );
  const [certified, setCertified] = useState(false);
  const [aboutErrors, setAboutErrors] = useState<Partial<Record<'first' | 'last' | 'dob' | 'gender' | 'certify', string>>>({});
  const appleHidName = userSignedInWithApple(user) && !fromProvider.first && !profile?.firstName;
  const aboutFormRef = useRef<HTMLFormElement>(null);

  /* Phone */
  const { country: ipCountry, geoReady } = useIpDefaultCountry();
  const [country, setCountry] = useState<PhoneCountry>(DEFAULT_PHONE_COUNTRY);
  const [manualCountry, setManualCountry] = useState(false);
  const [countryOpen, setCountryOpen] = useState(false);
  const [digits, setDigits] = useState(() => nationalFromProfile(profile?.phone, DEFAULT_PHONE_COUNTRY));
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const joinDraft = useRef<JoinDraft>({ mode: 'invite_code', code: '', tag: '' });

  useEffect(() => {
    if (geoReady && !manualCountry && !profile?.phone) setCountry(ipCountry);
  }, [geoReady, ipCountry, manualCountry, profile?.phone]);

  const go = (next: Step) => {
    setError(null);
    setStep(next);
    window.scrollTo(0, 0);
  };

  const alreadyInFleet = profile?.mode === 'fleet' && Boolean(profile.fleetId);

  const markComplete = async (extra: Record<string, unknown> = {}) => {
    if (!user) return;
    const { error: upErr } = await supabase
      .from('driver_profiles')
      .update({ onboarding_complete: true, onboarding_step: null, ...extra })
      .eq('user_id', user.id);
    if (upErr) throw upErr;
    await refreshProfile();
  };

  const submitAbout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !user) return;
    const next: typeof aboutErrors = {};
    if (!firstName.trim()) next.first = 'Enter your first name.';
    if (!lastName.trim()) next.last = 'Enter your last name.';
    if (!dob) next.dob = 'Pick your date of birth.';
    else if (differenceInYears(new Date(), dob) < MIN_DRIVER_AGE)
      next.dob = `You must be at least ${MIN_DRIVER_AGE} years old to drive with Roam.`;
    if (!gender) next.gender = 'Choose one.';
    if (!certified) next.certify = 'Tick the box to confirm your details.';
    setAboutErrors(next);
    setError(null);
    if (Object.keys(next).length) {
      window.requestAnimationFrame(() =>
        aboutFormRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
      );
      return;
    }
    setBusy(true);
    try {
      await saveDriverOnboardingProfile(user, profile, {
        display_name: `${firstName.trim()} ${lastName.trim()}`,
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        date_of_birth: format(dob!, 'yyyy-MM-dd'),
        gender: gender!,
        phone: profile?.phone ?? user.phone ?? null,
        onboarding_complete: false,
        onboarding_step: GOOGLE_ONBOARDING_PHONE,
      });
      await refreshProfile();
      go('phone');
    } catch (err) {
      setError(getAuthErrorMessage(err, "We couldn't save your details. Check your connection and try again."));
    } finally {
      setBusy(false);
    }
  };

  const submitPhone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !user) return;
    setPhoneError(null);
    setError(null);
    if (digits.length < country.nationalMinLen || digits.length > country.nationalMaxLen) {
      setPhoneError(
        country.nationalMinLen === country.nationalMaxLen
          ? `Enter all ${country.nationalMinLen} digits of your number.`
          : `Enter ${country.nationalMinLen} to ${country.nationalMaxLen} digits.`,
      );
      phoneRef.current?.focus();
      return;
    }
    setBusy(true);
    try {
      const phone = toE164ForCountry(country, digits);
      if (alreadyInFleet) {
        // Already linked to a fleet (joined by invite before setup): nothing left to choose.
        await markComplete({ phone });
        return;
      }
      const { error: upErr } = await supabase
        .from('driver_profiles')
        .update({ phone, onboarding_step: GOOGLE_ONBOARDING_ARCHETYPE })
        .eq('user_id', user.id);
      if (upErr) throw upErr;
      await refreshProfile();
      go('drive');
    } catch (err) {
      const raw = `${(err as { code?: string })?.code ?? ''} ${err instanceof Error ? err.message : (err as { message?: string })?.message ?? ''}`;
      if (/23505|duplicate key/i.test(raw)) {
        setPhoneError('This number is already on another Roam Driver account. Use a different number.');
        phoneRef.current?.focus();
      } else if (/23514|check constraint/i.test(raw)) {
        setPhoneError("That number doesn't look right. Check it and try again.");
        phoneRef.current?.focus();
      } else {
        setError(getAuthErrorMessage(err, "We couldn't save your number. Check your connection and try again."));
      }
    } finally {
      setBusy(false);
    }
  };

  const finishIndependent = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await markComplete({ mode: 'independent', fleet_id: null });
    } catch (err) {
      setError(getAuthErrorMessage(err, "We couldn't finish setting up. Check your connection and try again."));
      setBusy(false);
    }
  };

  // 4.10: the sheet is portaled, so it rides along with the one Sign out button on each step.
  const signOutBtn = (
    <>
      <SignOutButton onClick={() => void requestSignOut()} />
      {signOutSheet}
    </>
  );
  const navWithBack = (back: Step, withSignOut = true) => (
    <>
      <BackButton onClick={() => go(back)} />
      {withSignOut && signOutBtn}
    </>
  );
  const errorNotice = error ? (
    <div style={{ marginTop: 16 }}>
      <Notice tone="error">{error}</Notice>
    </div>
  ) : null;

  /* ── About you ─────────────────────────────────────────────────────── */
  if (step === 'about') {
    return (
      <OpeningPage
        busy={busy}
        nav={signOutBtn}
        actions={
          <PrimaryButton type="submit" form="driver-about" loading={busy} loadingText="Saving…">
            Continue
          </PrimaryButton>
        }
      >
        <ProgressSteps step={1} />
        <Heading
          title="About you"
          subtitle={
            appleHidName
              ? "Apple didn't share your name. Add it so your fleet knows who you are."
              : 'A few details to set up your driver profile.'
          }
        />
        <form ref={aboutFormRef} id="driver-about" noValidate onSubmit={e => void submitAbout(e)} className="ro-stack">
          <div className="ro-row2">
            <Field id="about-first" label="First name" error={aboutErrors.first}>
              {aria => (
                <TextInput
                  {...aria}
                  autoComplete="given-name"
                  placeholder="First name"
                  value={firstName}
                  onChange={e => {
                    setFirstName(e.target.value);
                    setAboutErrors(errs => ({ ...errs, first: undefined }));
                  }}
                />
              )}
            </Field>
            <Field id="about-last" label="Last name" error={aboutErrors.last}>
              {aria => (
                <TextInput
                  {...aria}
                  autoComplete="family-name"
                  placeholder="Last name"
                  value={lastName}
                  onChange={e => {
                    setLastName(e.target.value);
                    setAboutErrors(errs => ({ ...errs, last: undefined }));
                  }}
                />
              )}
            </Field>
          </div>
          <Field id="about-dob" label="Date of birth" error={aboutErrors.dob} helper="Tap to pick your date of birth.">
            {aria => (
              <button
                type="button"
                {...aria}
                className={`ro-select ${dob ? '' : 'ro-select--placeholder'}`}
                onClick={() => setDobOpen(true)}
                aria-haspopup="dialog"
              >
                {dob ? format(dob, 'd MMMM yyyy') : 'Pick a date'}
                <Calendar size={20} aria-hidden />
              </button>
            )}
          </Field>
          <div>
            <span className="ro-label" id="about-gender-label" style={{ marginBottom: 6 }}>
              Gender
            </span>
            <div
              className="ro-choices"
              role="radiogroup"
              aria-labelledby="about-gender-label"
              aria-describedby={aboutErrors.gender ? 'about-gender-error' : undefined}
            >
              {(['male', 'female'] as const).map(g => (
                <button
                  key={g}
                  type="button"
                  role="radio"
                  aria-checked={gender === g}
                  aria-invalid={aboutErrors.gender && !gender ? true : undefined}
                  className="ro-choice"
                  onClick={() => {
                    setGender(g);
                    setAboutErrors(errs => ({ ...errs, gender: undefined }));
                  }}
                >
                  {gender === g && <Check size={18} aria-hidden />}
                  {g === 'male' ? 'Male' : 'Female'}
                </button>
              ))}
            </div>
            {aboutErrors.gender && <FieldError id="about-gender-error">{aboutErrors.gender}</FieldError>}
          </div>
          <div>
            <CheckRow
              checked={certified}
              onChange={v => {
                setCertified(v);
                if (v) setAboutErrors(errs => ({ ...errs, certify: undefined }));
              }}
              invalid={Boolean(aboutErrors.certify)}
              describedBy={aboutErrors.certify ? 'about-certify-error' : undefined}
            >
              I confirm this information is true and complete.
            </CheckRow>
            {aboutErrors.certify && <FieldError id="about-certify-error">{aboutErrors.certify}</FieldError>}
          </div>
        </form>
        {errorNotice}
        <DobSheet
          open={dobOpen}
          onOpenChange={setDobOpen}
          value={dob}
          onDone={d => {
            setDob(d);
            setAboutErrors(errs => ({ ...errs, dob: undefined }));
            setDobOpen(false);
          }}
        />
      </OpeningPage>
    );
  }

  /* ── Your phone number ─────────────────────────────────────────────── */
  if (step === 'phone') {
    return (
      <OpeningPage
        busy={busy}
        nav={navWithBack('about')}
        actions={
          <PrimaryButton type="submit" form="driver-phone" loading={busy} loadingText="Saving…">
            Continue
          </PrimaryButton>
        }
      >
        <ProgressSteps step={2} />
        <Heading title="Your phone number" subtitle="We'll only use this to reach you about your trips." />
        <form id="driver-phone" noValidate onSubmit={e => void submitPhone(e)}>
          <label className="ro-label" htmlFor="driver-phone-input" style={{ marginBottom: 6 }}>
            Phone number
          </label>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="ro-country"
              onClick={() => setCountryOpen(true)}
              aria-haspopup="dialog"
              aria-label={`Country: ${country.name}, +${country.dial}. Change country`}
            >
              <span className="ro-country__flag" aria-hidden>
                {flagEmoji(country.iso2)}
              </span>
              <span className="ro-country__name">{country.name.length <= 10 ? country.name : country.iso2}</span>
              <span className="ro-country__dial">+{country.dial}</span>
              <ChevronDown size={18} aria-hidden />
            </button>
            <TextInput
              ref={phoneRef}
              id="driver-phone-input"
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              placeholder={formatNational(country.placeholder)}
              value={formatNational(digits)}
              onChange={e => {
                setDigits(e.target.value.replace(/\D/g, '').slice(0, country.nationalMaxLen));
                setPhoneError(null);
              }}
              aria-invalid={phoneError ? true : undefined}
              aria-describedby={phoneError ? 'driver-phone-error' : 'driver-phone-help'}
              style={{ minWidth: 0, flex: 1 }}
            />
          </div>
          {phoneError ? (
            <FieldError id="driver-phone-error">{phoneError}</FieldError>
          ) : (
            <p id="driver-phone-help" className="ro-helper">
              {country.name} · +{country.dial}
              {country.iso2 === 'JM' ? ' 876' : ''}
            </p>
          )}
        </form>
        {errorNotice}
        <CountrySheet
          open={countryOpen}
          onOpenChange={setCountryOpen}
          selected={country}
          onSelect={c => {
            setCountry(c);
            setManualCountry(true);
            setDigits(d => d.slice(0, c.nationalMaxLen));
          }}
        />
      </OpeningPage>
    );
  }

  /* ── How do you drive? ─────────────────────────────────────────────── */
  if (step === 'drive') {
    const cards: { key: string; icon: React.ReactNode; title: string; desc: string; onClick: () => void }[] = [
      {
        key: 'own',
        icon: <Car size={24} />,
        title: 'On my own',
        desc: "I drive with Roam Driver and I'm not part of a fleet.",
        onClick: () => void finishIndependent(),
      },
      {
        key: 'join',
        icon: <Link2 size={24} />,
        title: 'Join a fleet',
        desc: "I have an invite code or my fleet's tag.",
        onClick: () => go('join'),
      },
      {
        key: 'run',
        icon: <Briefcase size={24} />,
        title: 'I own or run a fleet',
        desc: 'I manage drivers and want to set up my fleet.',
        onClick: () => go('own'),
      },
    ];
    return (
      <OpeningPage busy={busy} nav={navWithBack('phone')}>
        <ProgressSteps step={3} />
        <Heading title="How do you drive?" subtitle="Choose the one that fits you best." />
        <div className="ro-stack" style={{ gap: 12 }}>
          {cards.map(c => (
            <button key={c.key} type="button" className="ro-card-btn" onClick={c.onClick} disabled={busy}>
              <IconTile size={48} icon={c.icon} />
              <span style={{ flex: 1, minWidth: 0 }}>
                <span className="ro-card-btn__title">{c.title}</span>
                <span className="ro-card-btn__desc">{c.desc}</span>
              </span>
              {busy && c.key === 'own' ? (
                <span className="ro-spinner" aria-label="Saving" />
              ) : (
                <ChevronRight size={22} aria-hidden style={{ color: 'var(--ro-muted)' }} />
              )}
            </button>
          ))}
        </div>
        {errorNotice}
      </OpeningPage>
    );
  }

  /* ── I run a fleet ─────────────────────────────────────────────────── */
  if (step === 'own') {
    return (
      <OpeningPage
        busy={busy}
        nav={navWithBack('drive')}
        actions={
          <>
            <SecondaryButton onClick={() => void finishIndependent()} loading={busy} loadingText="Saving…">
              Skip, continue as a driver
            </SecondaryButton>
            <a className="ro-btn ro-btn--primary" href={defaultRoamFleetSignupUrl()}>
              Create my fleet on Roam Fleet
              <ExternalLink size={18} aria-hidden />
            </a>
          </>
        }
      >
        <ProgressSteps step={3} />
        <div className="ro-center ro-center--fill">
          <IconTile icon={<Briefcase size={30} />} />
          <h1 className="ro-title" style={{ marginTop: 20 }}>
            I run a fleet
          </h1>
          <p className="ro-body" style={{ color: 'var(--ro-muted)' }}>
            Set up your fleet on Roam Fleet, our app for fleet owners. It takes care of your drivers, cars and pay. You
            can still use Roam Driver too.
          </p>
        </div>
        <div style={{ marginTop: 20 }}>
          <Notice tone="warm" icon={<Car size={18} aria-hidden />}>
            Your driver account stays ready. If you also drive, come back and finish setting up here.
          </Notice>
        </div>
        {errorNotice}
      </OpeningPage>
    );
  }

  /* ── Join a fleet ──────────────────────────────────────────────────── */
  return (
    <JoinFleetScreen
      draft={joinDraft.current}
      onDraftChange={d => {
        joinDraft.current = d;
      }}
      onBack={() => go('drive')}
      signOutButton={signOutBtn}
      onFinished={async () => {
        await markComplete();
      }}
    />
  );
}

/** Plain words for a failed join. The server's own text can be technical, so it is never shown. */
export function joinErrorMessage(mode: 'invite_code' | 'fleet_tag', raw: string): string {
  if (/network|fetch|offline|timeout/i.test(raw)) return "We couldn't reach Roam. Check your connection and try again.";
  if (/already/i.test(raw)) {
    return mode === 'invite_code'
      ? 'You are already in this fleet, or this code was already used.'
      : 'You already asked to join this fleet. Wait for the owner to approve.';
  }
  return mode === 'invite_code'
    ? "That invite code didn't work. Check it with your fleet admin and try again."
    : "We couldn't find a fleet with that tag. Check the spelling with your fleet owner.";
}

type JoinDraft = { mode: 'invite_code' | 'fleet_tag'; code: string; tag: string };

function JoinFleetScreen({
  draft,
  onDraftChange,
  onBack,
  signOutButton,
  onFinished,
}: {
  /** Kept by the parent so Back and returning keeps what was typed. */
  draft: JoinDraft;
  onDraftChange: (draft: JoinDraft) => void;
  onBack: () => void;
  signOutButton: React.ReactNode;
  onFinished: () => Promise<void>;
}) {
  const [mode, setMode] = useState<JoinDraft['mode']>(draft.mode);
  const [code, setCode] = useState(draft.code);
  const [tag, setTag] = useState(draft.tag);
  useEffect(() => {
    onDraftChange({ mode, code, tag });
  }, [onDraftChange, mode, code, tag]);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<{ orgName: string; tag: string } | null>(null);
  const [acceptedCode, setAcceptedCode] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const finish = async () => {
    setBusy(true);
    setError(null);
    try {
      await onFinished();
    } catch (err) {
      setError(getAuthErrorMessage(err, "We couldn't finish setting up. Check your connection and try again."));
      setBusy(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setFieldError(null);
    setError(null);
    if (mode === 'invite_code') {
      const c = code.trim().toUpperCase();
      if (!c) {
        setFieldError('Enter the invite code your fleet gave you.');
        inputRef.current?.focus();
        return;
      }
      // The code already worked: only finishing setup is left, so never send the code again.
      if (acceptedCode) {
        await finish();
        return;
      }
      setBusy(true);
      try {
        await api.acceptWorkforceInvite(c);
      } catch (err) {
        setFieldError(joinErrorMessage('invite_code', err instanceof Error ? err.message : ''));
        inputRef.current?.focus();
        setBusy(false);
        return;
      }
      setAcceptedCode(true);
      await finish();
      return;
    }
    const t = normalizeFleetTagName(tag);
    if (!t) {
      setFieldError('Enter the Fleet Tag for the fleet you want to join.');
      inputRef.current?.focus();
      return;
    }
    setBusy(true);
    try {
      const result = await api.requestFleetJoin(t, 'rideshare');
      setSent({ orgName: result.organization_name || 'the fleet', tag: result.fleet_tag || t });
    } catch (err) {
      setFieldError(joinErrorMessage('fleet_tag', err instanceof Error ? err.message : ''));
      inputRef.current?.focus();
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <OpeningPage
        busy={busy}
        nav={<BackButton onClick={() => setSent(null)} />}
        actions={
          <PrimaryButton onClick={() => void finish()} loading={busy} loadingText="Saving…">
            Continue
          </PrimaryButton>
        }
      >
        <ProgressSteps step={3} />
        <div className="ro-center ro-center--fill" role="status">
          <IconTile circle icon={<Send size={28} />} />
          <h1 className="ro-title" style={{ marginTop: 20 }}>
            Request sent
          </h1>
          <p className="ro-body">
            Waiting for {sent.orgName} (@{sent.tag}) to approve your request.
          </p>
        </div>
        <div style={{ marginTop: 20 }}>
          <Notice tone="info" icon={<Check size={18} aria-hidden />}>
            You can carry on as a driver while you wait. We&apos;ll link you to the fleet once they approve.
          </Notice>
        </div>
        {error && (
          <div style={{ marginTop: 16 }}>
            <Notice tone="error">{error}</Notice>
          </div>
        )}
      </OpeningPage>
    );
  }

  return (
    <OpeningPage
      busy={busy}
      nav={
        <>
          <BackButton onClick={onBack} />
          {signOutButton}
        </>
      }
      actions={
        <PrimaryButton type="submit" form="driver-join" loading={busy} loadingText={mode === 'invite_code' ? 'Joining…' : 'Sending…'}>
          {mode === 'invite_code' ? 'Join fleet' : 'Request to join'}
        </PrimaryButton>
      }
    >
      <ProgressSteps step={3} />
      <Heading title="Join a fleet" subtitle="Use your fleet's invite code, or ask to join with their Fleet Tag." />
      <div className="ro-seg" role="tablist" aria-label="How to join">
        {(
          [
            ['invite_code', 'Invite code'],
            ['fleet_tag', 'Fleet Tag'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={mode === key}
            className="ro-seg__tab"
            disabled={busy}
            onClick={() => {
              setMode(key);
              setFieldError(null);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <form id="driver-join" noValidate onSubmit={e => void submit(e)} style={{ marginTop: 20 }}>
        {mode === 'invite_code' ? (
          <Field id="join-code" label="Invite code" error={fieldError} helper="Ask your fleet admin for the 8-character code.">
            {aria => (
              <TextInput
                {...aria}
                ref={inputRef}
                className="ro-input--code"
                autoComplete="off"
                autoCapitalize="characters"
                maxLength={8}
                placeholder="8-character code"
                value={code}
                onChange={e => {
                  setCode(e.target.value.toUpperCase());
                  setFieldError(null);
                }}
              />
            )}
          </Field>
        ) : (
          <Field id="join-tag" label="Fleet Tag" error={fieldError} helper="Your fleet owner has to approve before you're linked.">
            {aria => (
              <div className="ro-inputwrap">
                <span className="ro-input__prefix" aria-hidden>
                  @
                </span>
                <TextInput
                  {...aria}
                  ref={inputRef}
                  className="ro-input--prefix"
                  autoComplete="off"
                  autoCapitalize="none"
                  maxLength={24}
                  placeholder="fleet_tag"
                  value={tag}
                  onChange={e => {
                    setTag(normalizeFleetTagName(e.target.value));
                    setFieldError(null);
                  }}
                />
              </div>
            )}
          </Field>
        )}
      </form>
      {error && (
        <div style={{ marginTop: 16 }}>
          <Notice tone="error">{error}</Notice>
        </div>
      )}
    </OpeningPage>
  );
}
