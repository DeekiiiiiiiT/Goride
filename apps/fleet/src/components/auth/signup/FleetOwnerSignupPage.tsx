// Pick what you run (the look of Stitch screen 13), then Stitch screens 9 (Create your fleet) and 10 (Sign up with email)
import React, { useEffect, useState } from 'react';
import { Mail } from 'lucide-react';
import { FleetEmailSignupForm } from './FleetEmailSignupForm';
import { API_ENDPOINTS } from '../../../services/apiConfig';
import { withProductLineHeaders } from '../../../config/productLine';
import { fleetAuthReturn } from '../../../utils/fleetAuthCallback';
import { supabaseAnonFunctionHeaders } from '@roam/api-client';
import { isNativeCapacitorPlatform } from '@roam/types';
import { DEFAULT_KIND, openKind, type OpenKindId } from '../../../config/transportKinds';
import { saveSignupKind } from '../../../utils/signupKind';
import { KIND_TITLE, KindPicker } from './KindPicker';
import {
  AppleButton,
  AuthHeading,
  AuthSplitShell,
  BackButton,
  ErrorBox,
  GoogleButton,
  OrDivider,
  PrimaryButton,
  SecondaryButton,
  SwitchLine,
  TermsLine,
} from '../fleet-auth/AuthKit';
import { oauthErrorMessage, startFleetOAuth, type FleetOAuthProvider } from '../fleet-auth/fleetOAuth';

// Phone sign-up (FleetPhoneAuthWizard) is kept in code but not offered for now.
type SubView = 'kind' | 'main' | 'email';

/** ?line=rideshare on a link picks it. A kind that isn't open can't be picked this way. */
const kindFromLink = (): OpenKindId =>
  openKind(new URLSearchParams(window.location.search).get('line')) ?? DEFAULT_KIND;

export function FleetOwnerSignupPage({
  fromRoamdriver,
}: {
  fromRoamdriver?: boolean;
}) {
  const [subView, setSubView] = useState<SubView>('kind');
  const [kind, setKind] = useState<OpenKindId>(kindFromLink);
  const [error, setError] = useState<string | null>(null);
  const [oauthBusy, setOauthBusy] = useState<FleetOAuthProvider | null>(null);
  const [registrationMode, setRegistrationMode] = useState<'open' | 'invite_only' | 'domain_restricted'>('open');
  const [freeDays, setFreeDays] = useState<number | null>(null);
  const [allowedDomains, setAllowedDomains] = useState<string[]>([]);
  const [passwordPolicy, setPasswordPolicy] = useState<{
    minLength: number;
    requireUppercase: boolean;
    requireNumber: boolean;
    requireSpecialChar: boolean;
  } | null>(null);

  useEffect(() => {
    fetch(`${API_ENDPOINTS.admin}/platform-status`, {
      headers: withProductLineHeaders(supabaseAnonFunctionHeaders()),
    })
      .then((res) => res.json())
      .then((data) => {
        if (data.passwordPolicy) setPasswordPolicy(data.passwordPolicy);
        setFreeDays(data.trialDays ?? null);
        if (data.registrationMode) setRegistrationMode(data.registrationMode);
        if (Array.isArray(data.allowedDomains)) setAllowedDomains(data.allowedDomains);
      })
      .catch(() => {});
  }, []);

  // Phone app: Google or Apple came back without signing in.
  useEffect(
    () =>
      fleetAuthReturn.listen((notice) => {
        setSubView('main');
        setOauthBusy(null);
        setError(notice.text);
      }),
    [],
  );

  const goLogin = () => {
    window.history.replaceState({}, '', '/');
    window.location.href = '/';
  };

  const handleOAuth = async (provider: FleetOAuthProvider) => {
    setError(null);
    setOauthBusy(provider);
    try {
      await startFleetOAuth(provider);
      // Phone app: the page is still here behind the browser. Closing it must leave working buttons.
      if (isNativeCapacitorPlatform()) setOauthBusy(null);
    } catch (err) {
      setError(oauthErrorMessage(provider, err));
      setOauthBusy(null);
    }
  };

  if (subView === 'email') {
    return (
      <AuthSplitShell>
        <FleetEmailSignupForm
          kind={kind}
          passwordPolicy={passwordPolicy}
          allowedDomains={registrationMode === 'domain_restricted' ? allowedDomains : []}
          onBack={() => {
            setSubView('main');
            setError(null);
          }}
          onSignIn={goLogin}
          onSuccess={() => {
            window.history.replaceState({}, '', '/');
            window.location.reload();
          }}
        />
      </AuthSplitShell>
    );
  }

  if (registrationMode === 'invite_only') {
    return (
      <AuthSplitShell>
        <AuthHeading
          title="Joining is by invite only"
          subtitle="New fleets can't sign up right now. If you're joining a fleet, ask the owner to invite you."
        />
        <SecondaryButton type="button" onClick={goLogin}>
          Back to sign in
        </SecondaryButton>
      </AuthSplitShell>
    );
  }

  if (subView === 'kind') {
    return (
      <AuthSplitShell>
        <AuthHeading title={KIND_TITLE} />
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveSignupKind(kind);
            setSubView('main');
          }}
        >
          <KindPicker value={kind} onChange={setKind} freeDays={freeDays} />
          <PrimaryButton type="submit" className="mt-6">
            Continue
          </PrimaryButton>
        </form>
        <SwitchLine prompt="Already have a fleet?" action="Sign in" onClick={goLogin} />
      </AuthSplitShell>
    );
  }

  return (
    <AuthSplitShell>
      <BackButton
        onClick={() => {
          setError(null);
          setSubView('kind');
        }}
      />
      <AuthHeading
        title="Create your fleet"
        subtitle={
          fromRoamdriver
            ? 'Set up Roam Fleet to manage your drivers. Your Roam Driver account works here too.'
            : 'Set up Roam Fleet in a few minutes. Free to start.'
        }
      />

      {error ? <ErrorBox title={error} /> : null}

      <div className="space-y-3">
        <GoogleButton loading={oauthBusy === 'google'} disabled={oauthBusy !== null} onClick={() => void handleOAuth('google')} />
        <AppleButton loading={oauthBusy === 'apple'} disabled={oauthBusy !== null} onClick={() => void handleOAuth('apple')} />
      </div>

      <OrDivider />

      <SecondaryButton
        type="button"
        onClick={() => {
          setError(null);
          setSubView('email');
        }}
      >
        <Mail className="h-4 w-4 text-[#64748b]" aria-hidden />
        Continue with email
      </SecondaryButton>

      <SwitchLine prompt="Already have a fleet?" action="Sign in" onClick={goLogin} />

      <TermsLine />
    </AuthSplitShell>
  );
}
