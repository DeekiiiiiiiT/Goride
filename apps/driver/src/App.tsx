import React, { useEffect, useState } from 'react';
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
import { DriverLoadingScreen, NoConnectionScreen } from './components/opening/OpeningStatusScreens';
import { Toaster } from 'sonner';
import { AccountDeletedNotice } from '@roam/ui';

const SPLASH_MIN_MS = 2000;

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

/** Online/offline for the opening screens (the signed-in shell has its own banner). */
function useBrowserOnline(): [boolean, () => void] {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return [online, () => setOnline(navigator.onLine)];
}

function AuthenticatedDriverRouteInner() {
  const { profile, loading } = useDriver();
  const { recoveryLoaded } = useActiveRideRecovery();

  if (loading || !recoveryLoaded) {
    return <DriverLoadingScreen />;
  }

  // One setup flow for every new driver (email, Google or Apple).
  if (profile === null || !profile.onboardingComplete) {
    return <DriverSetupFlow />;
  }

  return <DriverShell />;
}

function AuthenticatedDriverRoute() {
  return (
    <ActiveRideRecoveryProvider>
      <AuthenticatedDriverRouteInner />
    </ActiveRideRecoveryProvider>
  );
}

function AppContent() {
  const { user, loading } = useAuth();
  const [splashMinElapsed, setSplashMinElapsed] = useState(false);
  const [online, recheckOnline] = useBrowserOnline();

  useEffect(() => {
    const timer = window.setTimeout(() => setSplashMinElapsed(true), SPLASH_MIN_MS);
    return () => window.clearTimeout(timer);
  }, []);

  // Signed-out opening screens can't do anything offline: say so instead of spinning.
  if (!online && !user && !loading) {
    return <NoConnectionScreen onRetry={recheckOnline} />;
  }

  if (loading || !splashMinElapsed) {
    return <DriverLoadingScreen />;
  }

  if (!user) {
    return <DriverLoginPage />;
  }

  return (
    <DriverProvider>
      <AuthenticatedDriverRoute />
    </DriverProvider>
  );
}

export default function App() {
  const isAdmin = window.location.pathname.startsWith('/admin');

  // Driver's own Set a new password screen; the admin portal keeps the shared one.
  if (!isAdmin && isPasswordRecoveryUrl()) {
    return (
      <>
        <TestCopyBar />
        <ThemeProvider>
          <DriverPasswordRecoveryPage />
        </ThemeProvider>
      </>
    );
  }

  return (
    <>
      <TestCopyBar />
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
        <QueryClientProvider client={queryClient}>
          <ThemeProvider>
            <NavigationPreferenceProvider>
              <AuthProvider>
                <OfflineProvider>
                  <AppErrorBoundary>
                    <AppContent />
                    <Toaster position="top-center" />
                    <AccountDeletedNotice />
                  </AppErrorBoundary>
                </OfflineProvider>
              </AuthProvider>
            </NavigationPreferenceProvider>
          </ThemeProvider>
        </QueryClientProvider>
      )}
    </AuthRecoveryGate>
    </>
  );
}
