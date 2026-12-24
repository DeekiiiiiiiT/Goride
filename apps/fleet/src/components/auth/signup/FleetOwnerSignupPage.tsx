// Stitch: Roam Fleet sign-in flow — screen 9 (Create your fleet) and screen 10 (Sign up with email)
import React, { useEffect, useState } from 'react';
import { Mail } from 'lucide-react';
import { FleetEmailSignupForm } from './FleetEmailSignupForm';
import { API_ENDPOINTS } from '../../../services/apiConfig';
import { withProductLineHeaders } from '../../../config/productLine';
import { fleetAuthReturn } from '../../../utils/fleetAuthCallback';
import { supabaseAnonFunctionHeaders } from '@roam/api-client';
import { isNativeCapacitorPlatform } from '@roam/types';
import type { ServiceLine } from '../BusinessConfigContext';
import {
  AppleButton,
  AuthHeading,
  AuthSplitShell,
  ErrorBox,
  GoogleButton,
  OrDivider,
  SecondaryButton,
  SwitchLine,
  TermsLine,
} from '../fleet-auth/AuthKit';
import { oauthErrorMessage, startFleetOAuth, type FleetOAuthProvider } from '../fleet-auth/fleetOAuth';

// Phone sign-up (FleetPhoneAuthWizard) is kept in code but not offered for now.
type SubView = 'main' | 'email';

export function FleetOwnerSignupPage({
  fromRoamdriver,
}: {
  fromRoamdriver?: boolean;
  initialLine?: ServiceLine;
}) {
  const [subView, setSubView] = useState<SubView>('main');
  const [error, setError] = useState<string | null>(null);
  const [oauthBusy, setOauthBusy] = useState<FleetOAuthProvider | null>(null);
  const [registrationMode, setRegistrationMode] = useState<'open' | 'invite_only' | 'domain_restricted'>('open');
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

  return (
    <AuthSplitShell>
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
