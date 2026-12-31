import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getSupabaseFunctionsBaseUrl, publicAnonKey } from '@roam/api-client';
import { accountDeletionMailto } from '@roam/business-config/legalUrls.ts';
import { AccountDeletedNotice, DeleteAccountDialog } from '@roam/ui/delete-account.tsx';
import { plugSend } from './api';
import { errText } from './app/account';
import { changed } from './app/mine';
import { useAuth } from './auth';
import { supabasePlugApp } from './authClient';

/** Fired by the Privacy & data screen's "Delete my account and data" button (shell/actions.ts). */
export const OPEN_DELETE_ACCOUNT_EVENT = 'plug-open-delete-account';

async function accessToken(): Promise<string | null> {
  const { data } = await supabasePlugApp.auth.getSession();
  return data.session?.access_token ?? null;
}

/** Delete my account (Apple 5.1.1(v)): the shared Roam flow. docs/account-deletion-plan.md */
export function PlugDeleteAccount() {
  const [open, setOpen] = useState(false);
  const auth = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(OPEN_DELETE_ACCOUNT_EVENT, show);
    return () => window.removeEventListener(OPEN_DELETE_ACCOUNT_EVENT, show);
  }, []);

  return (
    <>
      <DeleteAccountDialog
        open={open}
        onOpenChange={setOpen}
        functionsBaseUrl={getSupabaseFunctionsBaseUrl()}
        contactHref={accountDeletionMailto()}
        apiKey={publicAnonKey}
        getAccessToken={accessToken}
        onDeleted={async () => {
          await auth.signOut().catch(() => undefined);
          sessionStorage.removeItem('plug-profile-done');
          navigate('/welcome', { replace: true });
        }}
        onCarBack={async (order) => { try { await plugSend(`/orders/${order}/have-car`, 'POST', undefined, true, crypto.randomUUID()); changed(); } catch (err) { throw Object.assign(new Error(errText(err)), { cause: err }); } }}
        extraGoes={["Your vehicle and its papers' details", 'Your fuel, service and reminders', 'What you saved', 'Your holds and orders at shops']}
      />
      <AccountDeletedNotice />
    </>
  );
}
