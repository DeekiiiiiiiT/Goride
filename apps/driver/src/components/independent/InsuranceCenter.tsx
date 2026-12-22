import React from 'react';
import { AlertCircle, CheckCircle, Shield } from 'lucide-react';
import { Screen } from '../frame/Screen';
import { useAuth } from '../../contexts/AuthContext';
import { useDriver } from '../../contexts/DriverContext';
import { useCurrentDriver } from '../../hooks/useCurrentDriver';
import { getDocStatus, useDriverProfileExtras } from '../../hooks/useDriverProfileExtras';
import { SavedCopyNote } from '../offline/SavedCopyNote';

export function InsuranceCenter() {
  const { user } = useAuth();
  const { profile } = useDriver();
  const { driverRecord } = useCurrentDriver();
  const { vehicle, loading, known, block } = useDriverProfileExtras(driverRecord, user);

  const expiry =
    (vehicle?.insuranceExpiry as string | undefined) ||
    (driverRecord?.insuranceExpiry as string | undefined) ||
    (driverRecord?.insurance_expiry as string | undefined) ||
    undefined;
  const provider =
    profile?.insuranceProvider ||
    (driverRecord?.insuranceProvider as string | undefined) ||
    (vehicle?.insuranceProvider as string | undefined) ||
    undefined;

  const hasPolicy = Boolean(expiry || provider);
  // Driver offline L5 (G2-16): with no car answer and no saved copy, never claim "No policy on file".
  const unknown = !loading && !hasPolicy && !known;
  const status = getDocStatus(expiry);

  return (
    <Screen title="Insurance" bodyClassName="gap-3">
      <SavedCopyNote blocks={[block]} bellOnly />
      <section className="ck-glass flex items-center gap-4 rounded-3xl p-4" aria-label="Insurance status" aria-busy={loading}>
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--ck-chip-active-bg)] ck-accent">
          <Shield className="h-6 w-6" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[17px] font-semibold ck-text">Your policy</p>
          {loading ? (
            <p className="text-[15px] ck-muted">Loading…</p>
          ) : hasPolicy ? (
            <>
              <p className="text-[15px] ck-muted">
                {provider ? `${provider} · ` : ''}
                {status.text}
              </p>
              {expiry ? (
                <p className="text-[14px] ck-muted">
                  Runs out {new Date(expiry).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                </p>
              ) : null}
            </>
          ) : (
            <p className="text-[15px] ck-muted">{unknown ? '—' : 'No policy on file'}</p>
          )}
        </div>
        {loading || unknown ? null : hasPolicy && status.status === 'valid' ? (
          <CheckCircle className="h-6 w-6 shrink-0 ck-accent" aria-hidden />
        ) : (
          <AlertCircle className="h-6 w-6 shrink-0 ck-gold" aria-hidden />
        )}
      </section>
      <p className="px-1 text-[15px] ck-muted">Contact support to update your insurance.</p>
    </Screen>
  );
}
