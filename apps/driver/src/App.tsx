import React, { useRef } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { DriverProvider, useDriver } from './contexts/DriverContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { NavigationPreferenceProvider } from './contexts/NavigationPreferenceContext';
import { OfflineProvider } from './components/providers/OfflineProvider';
import { DriverLoginPage } from './components/auth/DriverLoginPage';
import { DriverPasswordRecoveryPage } from './components/auth/DriverPasswordRecoveryPage';
import { DriverSetupFlow } from './components/opening/setup/DriverSetupFlow';
import { DriverShell } from './components/layout/DriverShell';
import { AppErrorBoundary } from './components/layout/AppErrorBoundary';
import { ActiveRideRecoveryProvider, useActiveRideRecovery } from './contexts/ActiveRideRecoveryContext';
import { BrowserRouter } from 'react-router-dom';
import { AuthRecoveryGate, TestCopyBar, isPasswordRecoveryUrl } from '@roam/auth-client';
import { DriverAdminPortal } from './admin/DriverAdminPortal';
import { DriverLoadingScreen, NoConnectionScreen, OpenOnceWithSignalScreen } from './components/opening/OpeningStatusScreens';
import { DriverWebsiteGate } from './components/opening/GetAppPage';
import { wantsGetAppPage } from './utils/driverWebHost';
import { SignInAgainScreen } from './components/offline/SignInAgain';
import { Toaster } from 'sonner';
import { AccountDeletedNotice } from '@roam/ui';
import { registerSignOutCleanup } from './services/offline/signOutWipe';
import { signalMonitor, useSignalStatus } from './services/offline/signal';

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
// 4.10: sign-out wipes the in-memory copies too (the next driver never sees them).
registerSignOutCleanup(() => queryClient.clear());

function AuthenticatedDriverRouteInner() {
  const { profile, loading, needsSignal, noSavedCopy } = useDriver();
  const { sendLocked } = useAuth();
  const { recoveryLoaded } = useActiveRideRecovery();

  // P0.3 (plan 4.2): the saved copy opens at once; these screens only show when there is none.
  if (!profile && sendLocked && noSavedCopy) {
    // Refused sign-in and nothing of this driver on the phone: there is nothing to keep open.
    return <DriverLoginPage />;
  }
  if (!profile && needsSignal) {
    return <OpenOnceWithSignalScreen onRetry={askSignal} />;
  }

  if (loading || !recoveryLoaded) {
    return <DriverLoadingScreen />;
  }

  // One setup flow for every new driver (email, Google or Apple). Only after the server really
  // answered "no profile": a failed read keeps `loading` and never lands here.
  if (profile === null || !profile.onboardingComplete) {
    return <DriverSetupFlow />;
  }

  return <DriverShell />;
}

/** Try again: one real check of the server; true = signal is back. */
const askSignal = () => signalMonitor.checkNow().then((s) => s !== 'offline');

function AuthenticatedDriverRoute() {
  return (
    <ActiveRideRecoveryProvider>
      <AuthenticatedDriverRouteInner />
    </ActiveRideRecoveryProvider>
  );
}

function AppContent() {
  const { user, loading, signInAgainOpen } = useAuth();
  const signal = useSignalStatus();
  // P1.6: once the sign-in form is on screen, losing signal must not throw away what was typed;
  // the form itself says "Needs signal to sign in".
  const loginShown = useRef(false);
  if (user) loginShown.current = false;

  // Signed-out opening screens can't do anything offline: say so instead of spinning.
  if (signal === 'offline' && !user && !loading && !loginShown.current) {
    return <NoConnectionScreen onRetry={askSignal} />;
  }

  // P0.3: no 2-second splash and no server wait: `loading` is only the phone reading its own copy.
  if (loading) {
    return <DriverLoadingScreen />;
  }

  if (!user) {
    loginShown.current = true;
    return <DriverLoginPage />;
  }

  // "Sign in again" from the sending lock: the sign-in screen over the app, nothing wiped.
  if (signInAgainOpen) {
    return <SignInAgainScreen />;
  }

  return (
    <DriverProvider>
      <AuthenticatedDriverRoute />
    </DriverProvider>
  );
}

/** Toasts float just under the top bar, so Back, the menu and the bell stay in reach. */
const TOAST_OFFSET = { top: 'calc(var(--safe-t) + 64px)' };

/** Test copy only: the bar takes its room from --safe-t, so no screen is pushed down or covered. */
function DriverTestCopyBar() {
  return (
    <div className="h-0" data-test-copy>
      <TestCopyBar />
    </div>
  );
}

function DriverApp() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <NavigationPreferenceProvider>
          <AuthProvider>
            <OfflineProvider>
              <AppErrorBoundary>
                <AppContent />
                <Toaster position="top-center" className="ck-toaster" offset={TOAST_OFFSET} mobileOffset={TOAST_OFFSET} />
                <AccountDeletedNotice />
              </AppErrorBoundary>
            </OfflineProvider>
          </AuthProvider>
        </NavigationPreferenceProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default function App() {
  const isAdmin = window.location.pathname.startsWith('/admin');

  // Driver's own Set a new password screen; the admin portal keeps the shared one.
  if (!isAdmin && isPasswordRecoveryUrl()) {
    return (
      <>
        <DriverTestCopyBar />
        <ThemeProvider>
          <DriverPasswordRecoveryPage />
        </ThemeProvider>
      </>
    );
  }

  if (!isAdmin && wantsGetAppPage()) {
    return (
      <>
        <DriverTestCopyBar />
        <ThemeProvider>
          <DriverWebsiteGate>
            <DriverApp />
          </DriverWebsiteGate>
        </ThemeProvider>
      </>
    );
  }

  return (
    <>
      {isAdmin ? <TestCopyBar /> : <DriverTestCopyBar />}
      <AuthRecoveryGate
      title="Reset password"
      subtitle={isAdmin ? 'Roam Driver Admin' : 'Roam Driver'}
      signInHref={isAdmin ? '/admin' : '/'}
    >
      {isAdmin ? (
        <BrowserRouter basename="/admin">
          <DriverAdminPortal />
        </BrowserRouter>
      ) : (
        <DriverApp />
      )}
    </AuthRecoveryGate>
    </>
  );
}
