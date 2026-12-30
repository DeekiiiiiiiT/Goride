import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, Trash2, TriangleAlert } from 'lucide-react';
import { DeleteAccountDialog } from '@roam/ui';
import { getSupabaseFunctionsBaseUrl, publicAnonKey } from '@roam/api-client';
import { accountDeletionMailto } from '@roam/business-config/legalUrls';
import { MAP_LICENCE } from '@roam/street-map';
import { NavigationSettingsRow } from './NavigationSettingsRow';
import { NavigationPreferenceSheet } from './NavigationPreferenceSheet';
import { supabase } from '../../utils/supabase/client';
import { ThemeSwitchRow } from '../layout/ThemeSwitchRow';
import { Screen } from '../frame/Screen';
import { CockpitSheet } from '../cockpit/CockpitSheet';
import { useAuth } from '../../contexts/AuthContext';
import { useDriver } from '../../contexts/DriverContext';
import { appleCodeForAccountDeletion, usesNativeAppleSheet } from '../../utils/driverSocialAuth';
import { useOffline } from '../providers/OfflineProvider';
import { offlineStorage } from '../../services/offlineStorage';
import { ItemsOnThisPhone } from '../offline/ItemsOnThisPhone';
import { NeedsSignalNote, useNeedsSignal } from '../offline/NeedsSignal';

async function accessToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export function DriverSettingsPage({ onOpenProfile }: { onOpenProfile?: () => void } = {}) {
  const [navigationOpen, setNavigationOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const { signOut, user } = useAuth();
  const { profile, fleet, isFleetDriver } = useDriver();
  const name =
    profile?.displayName || [profile?.firstName, profile?.lastName].filter(Boolean).join(' ').trim() || user?.email || '';
  const who = [name, isFleetDriver ? fleet?.name || profile?.fleetName : null].filter(Boolean).join(' · ');
  // G3-18: delete needs signal, and every item saved on this phone must reach the fleet first —
  // deleting would otherwise lose work the fleet has never seen.
  const needsSignal = useNeedsSignal();
  const { processQueue } = useOffline();
  const [checking, setChecking] = useState(false);
  const [unsent, setUnsent] = useState<{ waiting: number; needsLook: number } | null>(null);
  const [itemsOpen, setItemsOpen] = useState(false);

  const startDelete = async () => {
    setChecking(true);
    setUnsent(null);
    try {
      const before = await offlineStorage.counts();
      if (before.waiting > 0) await processQueue(true);
      const after = await offlineStorage.counts();
      if (after.waiting + after.needsLook > 0) setUnsent(after);
      else setDeleteOpen(true);
    } catch {
      setUnsent({ waiting: 1, needsLook: 0 });
    } finally {
      setChecking(false);
    }
  };

  return (
    <Screen title="Settings" bodyClassName="gap-5">
      <section aria-label="App">
        <h2 className="mb-2 px-1 text-[16px] ck-muted">App</h2>
        <div className="space-y-3">
          <NavigationSettingsRow onClick={() => setNavigationOpen(true)} />
          <ThemeSwitchRow className="ck-glass min-h-16 rounded-3xl px-5 text-[17px]" />
          {/* The map licence: this line is what lets the credit fade off the maps. */}
          <a href={MAP_LICENCE} target="_blank" rel="noopener noreferrer" className="ck-glass flex min-h-16 w-full items-center justify-between gap-4 rounded-3xl px-5 text-left text-[17px] ck-text">
            Map data
            <span className="flex items-center gap-2 text-[15px] ck-muted">
              © OpenStreetMap
              <ChevronRight className="h-5 w-5" aria-hidden />
            </span>
          </a>
        </div>
      </section>

      <section aria-label="Account">
        <h2 className="mb-2 px-1 text-[16px] ck-muted">Account</h2>
        <button
          type="button"
          onClick={() => void startDelete()}
          disabled={needsSignal || checking}
          className="ck-glass flex min-h-20 w-full items-center gap-4 rounded-3xl px-4 py-3 text-left disabled:opacity-60"
          data-testid="driver-delete-account"
        >
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[var(--ck-danger-border)] text-[var(--ck-danger)]">
            <Trash2 className="h-5 w-5" aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[18px] font-semibold text-[var(--ck-danger)]">Delete my account</span>
            {checking ? <span className="block text-[14px] ck-muted">Sending what is saved on this phone first…</span> : null}
            {needsSignal ? <NeedsSignalNote className="mt-1" /> : null}
          </span>
          <ChevronRight className="h-5 w-5 shrink-0 ck-muted" aria-hidden />
        </button>
        <CockpitSheet
          open={unsent !== null}
          onOpenChange={(o) => (!o ? setUnsent(null) : undefined)}
          title="Not sent yet"
          footer={
            <button
              type="button"
              onClick={() => {
                setUnsent(null);
                setItemsOpen(true);
              }}
              className="ck-btn ck-btn-primary w-full"
            >
              See items on this phone
            </button>
          }
        >
          {unsent ? (
            <div className="space-y-2 pb-2 text-[16px]" role="alert" data-testid="delete-blocked-unsent">
              <p className="flex items-start gap-2 font-semibold ck-gold">
                <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
                {unsent.waiting + unsent.needsLook === 1 ? '1 item' : `${unsent.waiting + unsent.needsLook} items`} on this phone haven't reached your fleet yet.
              </p>
              <p className="ck-muted">
                Deleting now would lose them.
                {unsent.needsLook > 0 ? ' Fix the ones marked "Needs a look" first.' : ' Try again when they have sent.'}
              </p>
            </div>
          ) : null}
        </CockpitSheet>
        {itemsOpen ? createPortal(<ItemsOnThisPhone onClose={() => setItemsOpen(false)} />, document.body) : null}
      </section>

      {onOpenProfile ? (
        <button type="button" onClick={onOpenProfile} className="ck-glass flex min-h-16 w-full items-center justify-between rounded-3xl px-5 text-left text-[17px] ck-text">
          Open Profile
          <ChevronRight className="h-5 w-5 ck-muted" aria-hidden />
        </button>
      ) : null}

      <NavigationPreferenceSheet
        open={navigationOpen}
        onOpenChange={setNavigationOpen}
        variant="independent"
      />

      <DeleteAccountDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        functionsBaseUrl={getSupabaseFunctionsBaseUrl()}
        apiKey={publicAnonKey}
        getAccessToken={accessToken}
        onDeleted={signOut}
        look="roam-driver"
        who={who || undefined}
        extraGoes={['Your licence and address photos']}
        contactHref={accountDeletionMailto()}
        confirmWithApple={usesNativeAppleSheet() ? appleCodeForAccountDeletion : undefined}
      />
    </Screen>
  );
}
