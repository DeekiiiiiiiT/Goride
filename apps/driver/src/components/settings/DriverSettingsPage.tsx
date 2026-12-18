import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, Trash2 } from 'lucide-react';
import { DeleteAccountDialog } from '@roam/ui';
import { getSupabaseFunctionsBaseUrl, publicAnonKey } from '@roam/api-client';
import { accountDeletionMailto } from '@roam/business-config/legalUrls';
import { NavigationSettingsRow } from './NavigationSettingsRow';
import { NavigationPreferenceSheet } from './NavigationPreferenceSheet';
import { supabase } from '../../utils/supabase/client';
import { useAuth } from '../../contexts/AuthContext';
import { appleCodeForAccountDeletion, usesNativeAppleSheet } from '../../utils/driverSocialAuth';
import { useOffline } from '../providers/OfflineProvider';
import { offlineStorage } from '../../services/offlineStorage';
import { ItemsOnThisPhone } from '../offline/ItemsOnThisPhone';
import { NeedsSignalNote, useNeedsSignal } from '../offline/NeedsSignal';

async function accessToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export function DriverSettingsPage() {
  const [navigationOpen, setNavigationOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const { signOut } = useAuth();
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
    <div className="space-y-6">
      <h1 className="text-xl font-bold text-slate-900 dark:text-white">Settings</h1>

      <section>
        <h2 className="mb-3 px-1 text-sm font-semibold text-slate-900 dark:text-white">App</h2>
        <NavigationSettingsRow onClick={() => setNavigationOpen(true)} />
      </section>

      <section>
        <h2 className="mb-3 px-1 text-sm font-semibold text-slate-900 dark:text-white">Account</h2>
        <button
          type="button"
          onClick={() => void startDelete()}
          disabled={needsSignal || checking}
          className="flex min-h-14 w-full items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-left transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800"
          data-testid="driver-delete-account"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300">
            <Trash2 className="h-4 w-4" aria-hidden />
          </span>
          <span className="flex-1">
            <span className="block text-sm font-semibold text-rose-700 dark:text-rose-300">Delete my account</span>
            <span className="block text-xs text-slate-500 dark:text-slate-400">
              {checking ? 'Sending what is saved on this phone first…' : 'Remove your sign-in and personal details'}
            </span>
            {needsSignal ? <NeedsSignalNote className="mt-1" /> : null}
          </span>
          <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden />
        </button>
        {unsent ? (
          <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100" role="alert" data-testid="delete-blocked-unsent">
            <p className="font-semibold">
              {unsent.waiting + unsent.needsLook === 1 ? '1 item' : `${unsent.waiting + unsent.needsLook} items`} on this phone haven't reached your fleet yet.
            </p>
            <p className="mt-1">
              Deleting your account now would lose them, so it can't be done yet.
              {unsent.needsLook > 0 ? ' Fix the ones marked "Needs a look" first.' : ' Try again when they have sent.'}
            </p>
            <button
              type="button"
              onClick={() => setItemsOpen(true)}
              className="mt-3 flex min-h-[44px] w-full items-center justify-center rounded-xl border border-amber-400 bg-white text-sm font-semibold text-amber-900 dark:bg-slate-900 dark:text-amber-100"
            >
              See items on this phone
            </button>
          </div>
        ) : null}
        {itemsOpen ? createPortal(<ItemsOnThisPhone onClose={() => setItemsOpen(false)} />, document.body) : null}
      </section>

      <p className="px-1 text-xs text-slate-500 dark:text-slate-400">
        Set your Roam Tag and manage fleet invites from Profile.
      </p>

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
        extraGoes={['Your licence and address photos']}
        contactHref={accountDeletionMailto()}
        confirmWithApple={usesNativeAppleSheet() ? appleCodeForAccountDeletion : undefined}
      />
    </div>
  );
}
