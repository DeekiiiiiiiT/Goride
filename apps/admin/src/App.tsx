import React, { useEffect } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  AuthRecoveryGate,
  TestCopyBar,
  clearDominionAccessDenied,
  dominionAccessDeniedMessage,
  flashAdminLoginError,
  recordDominionAccessDenied,
} from '@roam/auth-client';
import { PlatformConfigProvider, PlatformSessionProvider } from '@roam/platform-ops-ui';
import { AuthProvider, useAuth } from './components/auth/AuthContext';
import { AdminConfirmProvider } from '@roam/admin-core';
import { AdminLoginPage } from './components/admin/AdminLoginPage';
import { AdminPortal } from './components/admin/AdminPortal';
import { Toaster } from './components/ui/sonner';
import { VaultStage } from './components/vault/VaultStage';
import { VaultOpening } from './components/vault/VaultGate';
import { VaultRecovery } from './components/auth/VaultRecovery';
// Soft path rules shared with apps/admin/middleware.js (Vercel Edge cookie gate).
import { requiresSessionGate } from './middleware/sessionGate';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5,
      gcTime: 1000 * 60 * 30,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

/** Bridges Dominion AuthProvider session into shared platform-ops UI. */
function PlatformSessionFromAuth({ children }: { children: React.ReactNode }) {
  const { session } = useAuth();
  return (
    <PlatformSessionProvider accessToken={session?.access_token ?? null}>
      <PlatformConfigProvider>{children}</PlatformConfigProvider>
    </PlatformSessionProvider>
  );
}

function AppContent() {
  const { user, isPlatformUser, loading, signOut } = useAuth();
  // Path-based gate (Vite SPA): AuthProvider is authoritative; Edge middleware is soft cookie UX.
  const pathNeedsSession =
    typeof window !== 'undefined' && requiresSessionGate(window.location.pathname);

  useEffect(() => {
    if (isPlatformUser) clearDominionAccessDenied();
  }, [isPlatformUser]);

  // A signed-in account with no Dominion access goes back to the login screen.
  useEffect(() => {
    if (loading || !user || isPlatformUser) return;
    const count = recordDominionAccessDenied();
    flashAdminLoginError(dominionAccessDeniedMessage(count));
    void signOut();
  }, [loading, user, isPlatformUser, signOut]);

  if (loading || (user && !isPlatformUser)) {
    return <VaultOpening />;
  }

  if (!user || !isPlatformUser) {
    if (pathNeedsSession && typeof window !== 'undefined' && window.location.pathname !== '/') {
      window.history.replaceState(null, '', '/');
    }
    return <AdminLoginPage />;
  }

  return (
    <AdminConfirmProvider>
      <AdminPortal />
      <Toaster richColors position="top-right" />
    </AdminConfirmProvider>
  );
}

export default function App() {
  return (
    <>
      <VaultStage />
      <AuthRecoveryGate signInHref="/" render={(view) => <VaultRecovery {...view} />}>
        <QueryClientProvider client={queryClient}>
          <TestCopyBar />
          <AuthProvider>
            <PlatformSessionFromAuth>
              <AppContent />
            </PlatformSessionFromAuth>
          </AuthProvider>
        </QueryClientProvider>
      </AuthRecoveryGate>
    </>
  );
}
