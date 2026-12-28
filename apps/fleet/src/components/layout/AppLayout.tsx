import React from 'react';
import { getSupabaseFunctionsBaseUrl, publicAnonKey, syncCatalog } from '@roam/api-client';
import { DeleteAccountDialog } from '@roam/ui';
import { AiShareNotice } from '../settings/AiShare';
import { OPEN_SETTINGS_TAB_EVENT } from '../settings/settingsEvents';
import { supabase } from '../../utils/supabase/client';
import { SUPPORT_EMAIL } from '../auth/fleet-auth/AuthKit';
import { Toaster } from 'sonner';
import { useIsCompact, useIsMobile } from '../ui/use-mobile';
import { AnnouncementBanner } from './AnnouncementBanner';
import { AccountMenu, AppTopNav } from './AppTopNav';
import { AppUpdateGate } from './AppUpdateGate';
import { OfflineBanner } from './OfflineBanner';
import { FleetFooter, FleetStatusStrip } from './FleetChrome';
import { PhoneFrameProvider, usePhoneShell } from '../phone/PhoneFrame';
import { PhoneMenu, PhoneNav } from '../phone/PhoneNav';
import { PhoneTopBar } from '../phone/PhoneTopBar';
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

export function AppLayout(props: AppLayoutProps) {
  return (
    <PhoneFrameProvider>
      <AppShell {...props} />
    </PhoneFrameProvider>
  );
}

function AppShell({ children, currentPage, onNavigate, onLogout }: AppLayoutProps) {
  const isMobile = useIsMobile();
  /** Phone and tablet: title bar + bottom bar + menu drawer (the desktop top menu doesn't fit under 1024px). */
  const compact = useIsCompact();
  const shell = usePhoneShell();
  const [menuOpen, setMenuOpen] = React.useState(false);
  const scroller = React.useRef<HTMLDivElement>(null);
  // A new screen starts at its top.
  React.useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [currentPage, compact ? shell.title : null]);
  const nav = useFleetNavModel();
  const pageTitle = resolveNavPageTitle(nav, currentPage) ?? 'Roam Fleet';
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const openDelete = React.useCallback(() => setDeleteOpen(true), []);

  React.useEffect(() => {
    syncCatalog('fleet');
  }, []);

  React.useEffect(() => {
    // Phones are light only: there is no dark switch there.
    document.documentElement.classList.toggle('dark', !isMobile && localStorage.getItem('preference_dark_mode') === 'true');
  }, [isMobile]);

  return (
    // Locked to the viewport: the bars stay put and only the content pane scrolls.
    <div className="flex h-dvh max-h-dvh min-h-0 w-full overflow-hidden max-lg:overflow-clip">
      <div className="flex h-full min-h-0 w-full overflow-hidden max-lg:overflow-clip bg-[#f6f7fc] dark:bg-slate-900">
        <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden max-lg:overflow-clip">
          {compact ? null : <AnnouncementBanner />}

          {/* Desktop top navbar */}
          <div className="hidden shrink-0 lg:block">
            <AppTopNav
              currentPage={currentPage}
              onNavigate={onNavigate}
              onLogout={onLogout}
              onDeleteAccount={openDelete}
            />
          </div>

          {/* Phone + tablet: one top bar with one bell; notices never push the page. The menu opens from More. */}
          {compact ? (
            <PhoneTopBar title={pageTitle} onNavigate={onNavigate}>
              {isMobile ? null : (
                <AccountMenu compact currentPage={currentPage} onNavigate={onNavigate} onLogout={onLogout} onDeleteAccount={openDelete} />
              )}
            </PhoneTopBar>
          ) : (
            <OfflineBanner />
          )}

          <FleetStatusStrip onNavigate={onNavigate} />
          <AiShareNotice />
          {isMobile ? (
            <div ref={shell.slotRefs.fixed} data-frame="fixed" className="z-30 overflow-x-clip flex shrink-0 flex-col gap-2 border-b border-[#e9ecf5] bg-[#f6f7fc] safe-x py-2 empty:hidden" />
          ) : null}
          <div ref={scroller} data-frame="scroll" className="min-h-0 max-lg:relative flex-1 overflow-y-auto overscroll-contain max-md:overflow-x-hidden py-4 pl-[max(1rem,env(safe-area-inset-left,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))] md:p-8">
            <div className="w-full min-w-0 md:mx-auto md:max-w-[1400px]">{children}</div>
          </div>
          <FleetFooter />
          {isMobile ? (
            <div ref={shell.slotRefs.footer} data-frame="footer" className="z-30 flex shrink-0 flex-col gap-2 border-t border-[#e9ecf5] bg-white safe-x py-3 empty:hidden" />
          ) : null}
          {compact ? (
            <>
              {shell.nav ? <PhoneNav currentPage={currentPage} onNavigate={onNavigate} menuOpen={menuOpen} onOpenMenu={() => setMenuOpen(true)} /> : null}
              {/* Solid room behind the phone's own buttons. */}
              <div aria-hidden data-frame="system" className="h-[var(--safe-b)] shrink-0 bg-white" />
              <PhoneMenu open={menuOpen} onOpenChange={setMenuOpen} currentPage={currentPage} onNavigate={onNavigate} onLogout={onLogout} onDeleteAccount={openDelete} />
            </>
          ) : null}
        </main>
      </div>
      <AppUpdateGate home={currentPage === 'dashboard'} />
      <DeleteAccountDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        functionsBaseUrl={getSupabaseFunctionsBaseUrl()}
        apiKey={publicAnonKey}
        getAccessToken={fleetAccessToken}
        onDeleted={() => onLogout?.()}
        onHandOver={() => {
          // The Ownership card: on General, or its own screen on a phone.
          onNavigate?.('settings');
          window.history.replaceState({ page: 'settings' }, '', '/settings?tab=ownership');
          window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_TAB_EVENT, { detail: 'ownership' }));
        }}
        contactHref={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('Please close my company')}`}
        look="roam-fleet"
      />
      <Toaster
        position={isMobile ? 'top-center' : 'top-right'}
        richColors
        closeButton
        // Phone: under the top bar, so a message never covers Back, Search or the bell.
        offset={isMobile ? 'calc(var(--safe-t) + 64px)' : undefined}
        mobileOffset={{ top: 'calc(var(--safe-t) + 64px)' }}
        style={{ zIndex: 99999 }}
      />
    </div>
  );
}
