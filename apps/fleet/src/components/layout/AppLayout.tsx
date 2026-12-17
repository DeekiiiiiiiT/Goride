import React from 'react';
import { getSupabaseFunctionsBaseUrl, publicAnonKey, syncCatalog } from '@roam/api-client';
import { DeleteAccountDialog } from '@roam/ui';
import { OPEN_SETTINGS_TAB_EVENT } from '../settings/settingsEvents';
import { supabase } from '../../utils/supabase/client';
import { SUPPORT_EMAIL } from '../auth/fleet-auth/AuthKit';
import { Toaster } from 'sonner';
import { SidebarProvider } from '../ui/sidebar';
import { useIsCompact, useIsMobile } from '../ui/use-mobile';
import { AnnouncementBanner } from './AnnouncementBanner';
import { AppSidebar } from './AppSidebar';
import { AccountMenu, AppTopNav } from './AppTopNav';
import { FleetMaintenanceAlertsMenu } from './FleetMaintenanceAlertsMenu';
import { OfflineBanner } from './OfflineBanner';
import { ReconAlertsMenu } from './ReconAlertsMenu';
import { FleetFooter, FleetPhoneNav, FleetStatusStrip } from './FleetChrome';
import { resolveNavPageTitle } from './fleetNavModel';
import { useFleetNavModel } from './useFleetNavModel';

async function fleetAccessToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

interface AppLayoutProps {
  children: React.ReactNode;
  currentPage?: string;
  onNavigate?: (page: string) => void;
  onLogout?: () => void;
}

export function AppLayout({ children, currentPage, onNavigate, onLogout }: AppLayoutProps) {
  const isMobile = useIsMobile();
  /** Phone and tablet: title bar + bottom bar + menu drawer (the desktop top menu doesn't fit under 1024px). */
  const compact = useIsCompact();
  const nav = useFleetNavModel();
  const pageTitle = resolveNavPageTitle(nav, currentPage) ?? 'Roam Fleet';
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const openDelete = React.useCallback(() => setDeleteOpen(true), []);

  React.useEffect(() => {
    syncCatalog('fleet');
  }, []);

  React.useEffect(() => {
    const isDark = localStorage.getItem('preference_dark_mode') === 'true';
    if (isDark) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, []);

  return (
    <SidebarProvider
      defaultOpen={false}
      // Lock shell to the viewport so chrome stays put and only the content pane scrolls.
      className="h-dvh max-h-dvh min-h-0 overflow-hidden"
    >
      <div className="flex h-full min-h-0 w-full overflow-hidden bg-[#f6f7fc] dark:bg-slate-900">
        {/* Mobile drawer only — desktop peer sidebar stays unmounted via md:hidden */}
        <div className="lg:hidden">
          <AppSidebar
            currentPage={currentPage}
            onNavigate={onNavigate}
            onLogout={onLogout}
            onDeleteAccount={openDelete}
          />
        </div>

        <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <AnnouncementBanner />

          {/* Desktop top navbar */}
          <div className="hidden shrink-0 lg:block">
            <AppTopNav
              currentPage={currentPage}
              onNavigate={onNavigate}
              onLogout={onLogout}
              onDeleteAccount={openDelete}
            />
          </div>

          {/* Phone + tablet title bar: page title, two bells, account. The menu opens from More in the bottom bar. */}
          <header className="z-40 flex min-h-16 shrink-0 items-center gap-1 border-b border-[#e9ecf5] bg-white pl-4 pr-2 safe-t safe-x lg:hidden">
            <h1 className="min-w-0 flex-1 truncate text-[20px] font-extrabold tracking-tight text-slate-900 md:text-[22px]">
              {pageTitle}
            </h1>
            <ReconAlertsMenu compact onNavigate={onNavigate} />
            <FleetMaintenanceAlertsMenu compact onOpenVehicle={() => onNavigate?.('maintenance')} />
            <AccountMenu
              compact
              currentPage={currentPage}
              onNavigate={onNavigate}
              onLogout={onLogout}
              onDeleteAccount={openDelete}
            />
          </header>
          <OfflineBanner />

          <FleetStatusStrip onNavigate={onNavigate} />
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-4 pl-[max(1rem,env(safe-area-inset-left,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))] pb-[max(1.5rem,env(safe-area-inset-bottom,0px))] md:p-8">
            <div className="w-full min-w-0 md:mx-auto md:max-w-[1400px]">{children}</div>
          </div>
          <FleetFooter />
          {compact ? <FleetPhoneNav currentPage={currentPage} onNavigate={onNavigate} /> : null}
        </main>
      </div>
      <DeleteAccountDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        functionsBaseUrl={getSupabaseFunctionsBaseUrl()}
        apiKey={publicAnonKey}
        getAccessToken={fleetAccessToken}
        onDeleted={() => onLogout?.()}
        onHandOver={() => {
          // Open Settings on General (the Ownership card), on phone too where Settings opens on its list.
          onNavigate?.('settings');
          window.history.replaceState({ page: 'settings' }, '', '/settings?tab=general');
          window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_TAB_EVENT, { detail: 'general' }));
        }}
        contactHref={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('Please close my company')}`}
        look="roam-fleet"
      />
      <Toaster
        position={isMobile ? 'top-center' : 'top-right'}
        richColors
        closeButton
        offset={isMobile ? 'max(0.75rem, env(safe-area-inset-top, 0px))' : undefined}
        style={{ zIndex: 99999 }}
      />
    </SidebarProvider>
  );
}
