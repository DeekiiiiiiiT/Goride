import React, { useState } from 'react';
import { ChevronRight, Trash2 } from 'lucide-react';
import { DeleteAccountDialog } from '@roam/ui';
import { getSupabaseFunctionsBaseUrl, publicAnonKey } from '@roam/api-client';
import { accountDeletionMailto } from '@roam/business-config/legalUrls';
import { NavigationSettingsRow } from './NavigationSettingsRow';
import { NavigationPreferenceSheet } from './NavigationPreferenceSheet';
import { supabase } from '../../utils/supabase/client';
import { useAuth } from '../../contexts/AuthContext';
import { appleCodeForAccountDeletion, usesNativeAppleSheet } from '../../utils/driverSocialAuth';

async function accessToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export function DriverSettingsPage() {
  const [navigationOpen, setNavigationOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const { signOut } = useAuth();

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
          onClick={() => setDeleteOpen(true)}
          className="flex min-h-14 w-full items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-left transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800"
          data-testid="driver-delete-account"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300">
            <Trash2 className="h-4 w-4" aria-hidden />
          </span>
          <span className="flex-1">
            <span className="block text-sm font-semibold text-rose-700 dark:text-rose-300">Delete my account</span>
            <span className="block text-xs text-slate-500 dark:text-slate-400">Remove your sign-in and personal details</span>
          </span>
          <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden />
        </button>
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
