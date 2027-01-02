import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Car,
  Check,
  Download,
  HelpCircle,
  LayoutGrid,
  Link as LinkIcon,
  ListChecks,
  Loader2,
  Mail,
  Map as MapIcon,
  Navigation as NavIcon,
  Package,
  PackageOpen,
  RefreshCw,
  Ship,
  SlidersHorizontal,
  Truck,
  UserCog,
  WifiOff,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { MAP_LICENCE } from '@roam/street-map';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog';
import { Switch } from '../ui/switch';
import { useIsMobile } from '../ui/use-mobile';
import { cn } from '../ui/utils';
import { BUSINESS_TYPES } from '../../utils/businessTypes';
import { useBusinessConfig } from '../auth/BusinessConfigContext';
import { api } from '../../services/api';
import { InstallDesktopGuideCard } from '../pwa/PwaLifecycleHost';
import { usePwa } from '../pwa/pwaContext';
import { usePermissions } from '../../hooks/usePermissions';
import { UBER_FLEET_PORTAL } from '../../constants/uberFleetPortal';
import { SUPPORT_EMAIL } from '../auth/fleet-auth/AuthKit';
import { OwnerSecurityCard } from './OwnerSecurityCard';
import { FleetEnableDriverCard, useOwnerCanDrive } from './FleetEnableDriverCard';
import { AiShareCard } from './AiShare';
import { ServiceLinesSettingsCard } from './ServiceLinesSettingsCard';
import { FleetSetupChecklistCard } from './FleetSetupChecklistCard';
import { OPEN_SETTINGS_TAB_EVENT } from './settingsEvents';
import { btn, CardShimmer, Chip, headingFont, IconCircle, Panel, SCard, type Tone } from './settingsLook';
import { SettingsHead } from './SettingsHead';
import { PhoneHelp, PhoneTitle } from '../phone/PhoneFrame';
import { PhoneRow } from './PhoneRow';
import { YourPlan } from '../../plan/YourPlan';
import { ChoosePlan } from '../../plan/ChoosePlan';
import { Bills } from '../../plan/Bills';
import { inApp } from '../../plan/PlanContext';

/**
 * Settings (Stitch "Roam Fleet Settings", 16 Dec): General, Integrations, Help & Training.
 * System Hardening and the old Maintenance tab are gone: "Remove all test data" was deleted and the
 * locked-records list moved to Fleet Admin → Health (Roam staff only).
 * Desktop/tablet: pill tabs. Phone: a list of the 3 tabs, each opens full screen with a back arrow;
 * each part of General is its own screen on phone. The open tab lives in the web address (?tab=).
 */

type Tab = 'general' | 'plan' | 'integrations' | 'help';
/** Parts of General: cards on one page on desktop, a screen each on a phone. */
type Part = 'driving' | 'checklist' | 'platforms' | 'preferences' | 'ownership';
/** Choosing a package, and the bills, are pages of their own, reached from Your plan. */
type View = 'home' | 'choose' | 'bills' | Tab | Part;

const TABS: { id: Tab; label: string; helper: string; tone: Tone; icon: React.ReactNode }[] = [
  { id: 'general', label: 'General', helper: 'Checklist, preferences, ownership', tone: 'indigo', icon: <SlidersHorizontal className="h-5 w-5" /> },
  { id: 'plan', label: 'Your plan', helper: 'What you have and what you can add', tone: 'emerald', icon: <PackageOpen className="h-5 w-5" /> },
  { id: 'integrations', label: 'Integrations', helper: 'Connect Uber Fleet', tone: 'sky', icon: <LinkIcon className="h-5 w-5" /> },
  { id: 'help', label: 'Help & Training', helper: 'Guides, install help and support', tone: 'violet', icon: <BookOpen className="h-5 w-5" /> },
];

const PARTS: Record<Part, string> = {
  driving: 'Drive with Roam Driver',
  checklist: 'Setup checklist',
  platforms: 'Your platforms',
  preferences: 'Preferences',
  ownership: 'Ownership',
};
const isPart = (v: View): v is Part => v in PARTS;

const VIEWS: View[] = ['general', 'plan', 'choose', 'bills', 'integrations', 'help', ...(Object.keys(PARTS) as Part[])];

/** Old bookmarks (?tab=hardening / maintenance) land on General. */
function readView(): View {
  if (typeof window === 'undefined') return 'home';
  const t = new URLSearchParams(window.location.search).get('tab');
  if (!t) return 'home';
  return (VIEWS as string[]).includes(t) ? (t as View) : 'general';
}


export function SettingsPage() {
  const isPhone = useIsMobile();
  const [asked, setView] = useState<View>(readView);
  // Only the owner chooses a package, and never in the installed app: anyone else gets Your plan.
  const picks = usePermissions().role === 'fleet_owner' && !inApp(), view: View = (asked === 'choose' || asked === 'bills') && !picks ? 'plan' : asked;
  const own = view === 'choose' || view === 'bills';
  // Old bookmarks (?tab=hardening / maintenance) open General: fix the address to match.
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('tab');
    if (t && !(VIEWS as string[]).includes(t)) window.history.replaceState({ page: 'settings' }, '', '/settings?tab=general');
  }, []);
  const rootRef = useRef<HTMLDivElement>(null);

  // Each phone screen opens at its top. The page scrolls inside the app frame, not the window.
  useLayoutEffect(() => {
    let el: HTMLElement | null = rootRef.current?.parentElement ?? null;
    while (el) {
      const oy = getComputedStyle(el).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && el.scrollTop > 0) el.scrollTop = 0;
      el = el.parentElement;
    }
    window.scrollTo(0, 0);
  }, [view]);

  const go = useCallback((next: View) => {
    setView(next);
    const url = next === 'home' ? '/settings' : `/settings?tab=${next}`;
    if (next === 'bills' && readView() === 'bills') return; // one bill is open: its address stays
    if (`${window.location.pathname}${window.location.search}` !== url) {
      window.history.pushState({ page: 'settings' }, '', url);
    }
  }, []);

  useEffect(() => {
    const onPop = () => setView(readView());
    const onOpen = (e: Event) => {
      const tab = (e as CustomEvent<View>).detail;
      if (tab === 'home' || (VIEWS as string[]).includes(tab)) go(tab);
    };
    window.addEventListener('popstate', onPop);
    window.addEventListener(OPEN_SETTINGS_TAB_EVENT, onOpen);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener(OPEN_SETTINGS_TAB_EVENT, onOpen);
    };
  }, [go]);

  // Desktop/tablet: Home and every part show General (the parts are cards there).
  const tab: Tab = view === 'home' || isPart(view) ? 'general' : own ? 'plan' : view;

  if (isPhone) {
    if (view === 'home') {
      return (
        <div ref={rootRef}>
          <PhoneHome onOpen={go} />
        </div>
      );
    }
    const title = view === 'choose' ? 'Choose a package' : view === 'bills' ? 'Bills' : isPart(view) ? PARTS[view] : TABS.find((t) => t.id === view)?.label ?? 'Settings';
    return (
      <div ref={rootRef} className="space-y-4 pb-2">
        <PhoneTitle title={title} level={1} onBack={() => go(isPart(view) ? 'general' : own ? 'plan' : 'home')} />
        {view === 'general' ? <PhoneGeneral onOpen={go} /> : null}
        {view === 'driving' ? <FleetEnableDriverCard onDone={() => go('general')} /> : null}
        {view === 'checklist' ? <FleetSetupChecklistCard /> : null}
        {view === 'platforms' ? <ServiceLinesSettingsCard /> : null}
        {view === 'ownership' ? <OwnerSecurityCard /> : null}
        {view === 'preferences' ? <PreferencesCard phone /> : null}
        {view === 'plan' ? <YourPlan onChoose={() => go('choose')} onBills={() => go('bills')} /> : null}
        {view === 'choose' ? <ChoosePlan onBack={() => go('plan')} /> : null}
        {view === 'bills' ? <Bills onBack={() => go('plan')} /> : null}
        {view === 'integrations' ? <IntegrationsPanel phone /> : null}
        {view === 'help' ? <HelpPanel phone /> : null}
      </div>
    );
  }

  // A page of its own, with its own way back.
  if (own) return <div ref={rootRef}>{view === 'bills' ? <Bills onBack={() => go('plan')} /> : <ChoosePlan onBack={() => go('plan')} />}</div>;

  return (
    <div ref={rootRef} className="space-y-6">
      <div>
        <h1 className="text-[36px] font-extrabold leading-[44px] tracking-[-0.02em] text-[#0b1026] dark:text-slate-50" style={headingFont}>
          Settings
        </h1>
      </div>

      <div
        role="tablist"
        aria-label="Settings sections"
        className="inline-flex max-w-full gap-1 overflow-x-auto rounded-full bg-white p-1.5 shadow-[inset_0_0_0_1px_#e9ecf5] [scrollbar-width:none] dark:bg-slate-900 dark:shadow-[inset_0_0_0_1px_#1e293b]"
      >
        {TABS.map((t) => {
          const on = t.id === tab;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`settings-tab-${t.id}`}
              aria-selected={on}
              aria-controls={`settings-panel-${t.id}`}
              onClick={() => go(t.id)}
              className={cn(
                'min-h-[44px] shrink-0 rounded-full px-5 text-[15px] font-semibold transition-all',
                on
                  ? 'bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white shadow-[0_10px_24px_-8px_rgba(79,70,229,0.45)]'
                  : 'text-[#0b1026] hover:bg-[#f5f6fe] dark:text-slate-200 dark:hover:bg-slate-800',
              )}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" id={`settings-panel-${tab}`} aria-labelledby={`settings-tab-${tab}`}>
        {tab === 'general' ? <GeneralPanel /> : null}
        {tab === 'plan' ? <YourPlan onChoose={() => go('choose')} onBills={() => go('bills')} /> : null}
        {tab === 'integrations' ? <IntegrationsPanel /> : null}
        {tab === 'help' ? <HelpPanel /> : null}
      </div>
    </div>
  );
}

/** Phone: the 3 tabs as one list; each row opens its own full screen. */
function PhoneHome({ onOpen }: { onOpen: (v: View) => void }) {
  return (
    <nav aria-label="Settings sections">
      <ul className="space-y-2.5">
        {TABS.map((t) => (
          <li key={t.id}>
            <PhoneRow lead={<IconCircle tone={t.tone}>{t.icon}</IconCircle>} title={t.label} sub={t.helper} onClick={() => onOpen(t.id)} />
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Phone: the parts of General, a screen each. */
function PhoneGeneral({ onOpen }: { onOpen: (v: View) => void }) {
  const { can } = usePermissions();
  const { canDrive } = useOwnerCanDrive();
  const rows: { id: Part; sub: string; tone: Tone; icon: React.ReactNode; show?: boolean }[] = [
    { id: 'checklist', sub: 'First steps for your fleet', tone: 'emerald', icon: <ListChecks className="h-5 w-5" /> },
    { id: 'preferences', sub: 'Business type, currency, time zone', tone: 'indigo', icon: <SlidersHorizontal className="h-5 w-5" /> },
    { id: 'platforms', sub: 'What is on for your fleet', tone: 'sky', icon: <LayoutGrid className="h-5 w-5" /> },
    { id: 'driving', sub: 'Turn on your own driver account', tone: 'amber', icon: <Car className="h-5 w-5" />, show: canDrive === false },
    { id: 'ownership', sub: 'Hand the fleet to someone else', tone: 'violet', icon: <UserCog className="h-5 w-5" />, show: can('settings.edit') },
  ];
  return (
    <ul className="space-y-2.5">
      {rows.filter((row) => row.show !== false).map((row) => (
        <li key={row.id}>
          <PhoneRow lead={<IconCircle tone={row.tone}>{row.icon}</IconCircle>} title={PARTS[row.id]} sub={row.sub} onClick={() => onOpen(row.id)} />
        </li>
      ))}
      <li><AiShareCard phone /></li>
    </ul>
  );
}

function GeneralPanel() {
  return (
    <div className="space-y-4 md:space-y-6">
      <FleetEnableDriverCard />
      <FleetSetupChecklistCard />
      <ServiceLinesSettingsCard />
      <AiShareCard />
      <PreferencesCard />
      <OwnerSecurityCard />
    </div>
  );
}

function usePreferences() {
  const phone = useIsMobile();
  const [isSaving, setIsSaving] = useState(false);
  // Locked Fleet Jamaica defaults — not user-selectable until multi-region orgs exist
  const currency = 'jmd';
  const timezone = 'America/Jamaica';
  const [darkMode, setDarkMode] = useState(false);

  const applyTheme = (isDark: boolean) => {
    // Phones are light only (AppLayout does the same).
    document.documentElement.classList.toggle('dark', isDark && !phone);
  };

  useEffect(() => {
    void (async () => {
      try {
        const prefs = await api.getPreferences();
        const localDarkMode = localStorage.getItem('preference_dark_mode');
        // Currency / timezone are locked Fleet defaults (legacy est-jam maps to America/Jamaica)
        localStorage.setItem('preference_currency', currency);
        localStorage.setItem('preference_timezone', timezone);
        if (prefs?.darkMode !== undefined) {
          setDarkMode(prefs.darkMode);
          applyTheme(prefs.darkMode);
        } else if (localDarkMode !== null) {
          const isDark = localDarkMode === 'true';
          setDarkMode(isDark);
          applyTheme(isDark);
        }
      } catch (err) {
        console.error('Failed to load preferences', err);
        const savedDarkMode = localStorage.getItem('preference_dark_mode');
        if (savedDarkMode !== null) {
          const isDark = savedDarkMode === 'true';
          setDarkMode(isDark);
          applyTheme(isDark);
        }
      }
    })();
  }, []);

  const save = async () => {
    setIsSaving(true);
    try {
      await api.savePreferences({ currency, timezone, darkMode });
      localStorage.setItem('preference_currency', currency);
      localStorage.setItem('preference_timezone', timezone);
      localStorage.setItem('preference_dark_mode', String(darkMode));
      toast.success('Preferences saved');
    } catch (err) {
      console.error(err);
      toast.error("Preferences weren't saved. Try again.");
    } finally {
      setIsSaving(false);
    }
  };

  const changeDarkMode = (checked: boolean) => {
    setDarkMode(checked);
    applyTheme(checked);
  };

  return { darkMode, changeDarkMode, save, isSaving };
}

function businessTypeIcon(icon: string | undefined) {
  if (icon === 'Car') return Car;
  if (icon === 'Package') return Package;
  if (icon === 'Navigation') return NavIcon;
  if (icon === 'Ship') return Ship;
  return Truck;
}

/** Desktop: a card with Save in its footer. Phone: its own screen; nothing there can be changed. */
function PreferencesCard({ phone = false }: { phone?: boolean }) {
  const { darkMode, changeDarkMode, save, isSaving } = usePreferences();
  const businessConfig = useBusinessConfig();
  const entry = BUSINESS_TYPES.find((bt) => bt.key === businessConfig.businessType);
  const BusinessIcon = businessTypeIcon(entry?.icon);

  const saveButton = (
    <button type="button" className={btn.primary} onClick={() => void save()} disabled={isSaving}>
      {isSaving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
      {isSaving ? 'Saving…' : 'Save changes'}
    </button>
  );

  if (phone) {
    return (
      <div className="space-y-2.5">
        <PhoneHelp text="Currency and time zone are set for Jamaica. To change your business type, contact support." />
        <PhoneRow lead={<IconCircle tone="indigo" size={40}><BusinessIcon className="h-5 w-5" /></IconCircle>} title="Business type" value={entry?.label ?? 'Rideshare'} />
        <PhoneRow title="Currency" value="JMD (J$)" />
        <PhoneRow title="Time zone" value="Jamaica" />
      </div>
    );
  }

  return (
    <>
      <SCard>
        <SettingsHead title="Preferences" />

        <div className="space-y-1">
          <p className="text-[14px] font-semibold text-[#0b1026] dark:text-slate-100">Business type</p>
          <p className="text-[13px] leading-5 text-[#475569] dark:text-slate-400">
            To change it, contact support.
          </p>
        </div>
        <Panel className="mt-3 flex items-center gap-3 p-4">
          <span aria-hidden className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-[#4f46e5] shadow-sm dark:bg-slate-900">
            <BusinessIcon className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1" aria-live="polite">
            <p className="text-[15px] font-bold text-[#0b1026] dark:text-slate-100">{entry?.label ?? 'Rideshare'}</p>
          </div>
          <Chip tone="emerald">Active</Chip>
        </Panel>

        <div className="my-5 h-px bg-[#e9ecf5] dark:bg-slate-800" />

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <p className="mb-2 text-[14px] font-semibold text-[#0b1026] dark:text-slate-100">Currency</p>
            <Panel className="px-4 py-3">
              <p className="text-[15px] font-bold text-[#0b1026] dark:text-slate-100">JMD (J$)</p>
            </Panel>
          </div>
          <div>
            <p className="mb-2 text-[14px] font-semibold text-[#0b1026] dark:text-slate-100">Time zone</p>
            <Panel className="px-4 py-3">
              <p className="text-[15px] font-bold text-[#0b1026] dark:text-slate-100">Jamaica</p>
            </Panel>
          </div>
        </div>
        <p className="mt-3 text-[13px] text-[#64748b] dark:text-slate-400">
          Currency and time zone are set for Jamaica.
        </p>

        <div className="mt-5 flex items-center justify-between gap-4 border-t border-[#e9ecf5] pt-5 dark:border-slate-800">
          <div className="min-w-0">
            <label htmlFor="settings-dark-mode" className="block text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">
              Dark mode
            </label>
          </div>
          {/* Stitch toggle: 52×28 track inside a 44px tap area. */}
          <Switch
            id="settings-dark-mode"
            className="relative h-11 w-[52px] data-[state=checked]:bg-transparent data-[state=unchecked]:bg-transparent dark:data-[state=unchecked]:bg-transparent before:absolute before:inset-x-0 before:top-2 before:bottom-2 before:rounded-full before:bg-[#cbd5e1] before:transition-colors data-[state=checked]:before:bg-gradient-to-r data-[state=checked]:before:from-[#4f46e5] data-[state=checked]:before:to-[#0ea5e9] dark:before:bg-slate-600 [&>span]:relative [&>span]:z-10 [&>span]:ml-1 [&>span]:size-5 [&>span]:bg-white! [&>span]:shadow-sm [&>span]:data-[state=checked]:translate-x-[24px]" checked={darkMode} onCheckedChange={changeDarkMode} aria-label="Dark mode" />
        </div>

        <div className="mt-5 flex justify-end border-t border-[#e9ecf5] pt-5 dark:border-slate-800">{saveButton}</div>
      </SCard>
    </>
  );
}

/** Uber scope codes → the plain words the owner sees. */
const SCOPE_WORDS: Record<string, string> = {
  'vehicle_suppliers.vehicles.read': 'View vehicles',
  'vehicle_suppliers.vehicles.assignment': 'Assign vehicles',
  'vehicle_suppliers.organizations.read': 'Organization details',
  'solutions.suppliers.reports': 'Reports',
  'solutions.suppliers.metrics.read': 'Metrics',
  'supplier.partner.payments': 'Payments',
};
const scopeWords = (code: string) => SCOPE_WORDS[code] ?? code;

type UberStatus = {
  connected: boolean;
  lastSync: string;
  secretsConfigured: boolean;
  scopes: string;
  lastSyncSummary: { vehiclesUpdated?: number; driversLinked?: number; unmatchedCount?: number } | null;
};

function IntegrationsPanel({ phone = false }: { phone?: boolean }) {
  const [status, setStatus] = useState<UberStatus | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [busy, setBusy] = useState<'connect' | 'disconnect' | 'sync' | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);

  const loadStatus = useCallback(async () => {
    try {
      const s = await api.getUberFleetStatus();
      setStatus({
        connected: s.status === 'connected',
        lastSync: s.lastSync || '-',
        secretsConfigured: !!s.secretsConfigured,
        scopes: s.scopes || '',
        lastSyncSummary: s.lastSyncSummary || null,
      });
      setLoadFailed(false);
    } catch (error) {
      console.error('Failed to load Uber Fleet status', error);
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleConnect = async () => {
    setBusy('connect');
    try {
      await api.connectUberFleet();
      toast.success('Uber Fleet connected');
      await loadStatus();
    } catch (error: any) {
      console.error(error);
      if (error?.code === 'SECRETS_MISSING') {
        toast.error('Server setup is not finished. Open the setup guide.');
        setSetupOpen(true);
      } else {
        toast.error(error?.message || "Uber Fleet didn't connect. Try again.");
      }
    } finally {
      setBusy(null);
    }
  };

  const handleDisconnect = async () => {
    setBusy('disconnect');
    try {
      await api.disconnectUberFleet();
      toast.info('Uber Fleet disconnected');
      await loadStatus();
    } catch (error: any) {
      toast.error(error?.message || "Uber Fleet didn't disconnect. Try again.");
    } finally {
      setBusy(null);
    }
  };

  const handleSync = async () => {
    setBusy('sync');
    try {
      const summary = await api.syncUberFleet();
      const matched = summary.vehiclesMatched ?? 0;
      const linked = summary.driversLinked ?? 0;
      const unmatched = summary.unmatchedUberVehicles?.length ?? 0;
      toast.success(
        `Synced ${matched} vehicle${matched === 1 ? '' : 's'}, linked ${linked} driver${linked === 1 ? '' : 's'}` +
          (unmatched ? ` (${unmatched} not matched on Uber)` : ''),
      );
      if (summary.warning) toast.warning(summary.warning);
      if (summary.errors?.length) toast.error(`${summary.errors.length} ${summary.errors.length === 1 ? 'car' : 'cars'} didn't sync. Try again.`);
      await loadStatus();
    } catch (error: any) {
      console.error(error);
      if (error?.code === 'SECRETS_MISSING') {
        toast.error('Server setup is not finished. Open the setup guide.');
        setSetupOpen(true);
      } else {
        toast.error(error?.message || "Sync didn't finish. Try again.");
      }
    } finally {
      setBusy(null);
    }
  };

  if (!status && loadFailed) {
    return (
      <SCard>
        <div role="alert" className="flex flex-col items-center gap-3 py-6 text-center">
          <IconCircle tone="amber" size={48}>
            <WifiOff className="h-6 w-6" />
          </IconCircle>
          <p className="text-[17px] font-bold text-[#0b1026] dark:text-slate-100" style={headingFont}>
            Couldn't load your integrations
          </p>
          <p className="text-[15px] text-[#475569] dark:text-slate-400">Check your connection and try again.</p>
          <button
            type="button"
            className={cn(btn.primary, 'mt-1 w-full md:w-auto')}
            disabled={retrying}
            onClick={() => {
              setRetrying(true);
              void loadStatus().finally(() => setRetrying(false));
            }}
          >
            {retrying ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <RefreshCw className="h-4 w-4" aria-hidden />}
            {retrying ? 'Trying…' : 'Try again'}
          </button>
        </div>
      </SCard>
    );
  }
  if (!status) return <CardShimmer lines={1} />;

  const connected = status.connected;
  const summary = status.lastSyncSummary;
  const spin = (kind: typeof busy) => (busy === kind ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null);

  const buttons = connected ? (
    <>
      <button type="button" className={cn(btn.secondary, phone && 'order-2')} onClick={() => setSetupOpen(true)}>
        Setup guide
      </button>
      <button type="button" className={cn(btn.primary, phone && 'order-1')} onClick={() => void handleSync()} disabled={!!busy}>
        {spin('sync') ?? <RefreshCw className="h-4 w-4" aria-hidden />}
        {busy === 'sync' ? 'Syncing…' : 'Sync now'}
      </button>
      <button type="button" className={cn(btn.danger, phone && 'order-3')} onClick={() => void handleDisconnect()} disabled={!!busy}>
        {spin('disconnect')}
        {busy === 'disconnect' ? 'Disconnecting…' : 'Disconnect'}
      </button>
    </>
  ) : (
    <>
      <button type="button" className={cn(btn.secondary, phone && 'order-2')} onClick={() => setSetupOpen(true)}>
        Setup guide
      </button>
      <button type="button" className={cn(btn.primary, phone && 'order-1')} onClick={() => void handleConnect()} disabled={!!busy}>
        {spin('connect')}
        {busy === 'connect' ? 'Connecting…' : 'Connect'}
      </button>
    </>
  );

  return (
    <SCard>
      <SettingsHead title="Platform integrations">
        Connect Uber Fleet to sync your vehicles and driver assignments. Trip imports stay separate.
        {phone ? ' Your Uber connection details stay on the server. Use Setup guide if Connect fails.' : ''}
      </SettingsHead>
      <Panel className="p-4 md:flex md:items-center md:gap-4 md:p-5">
        <div className="flex min-w-0 flex-1 items-start gap-4">
          <span
            aria-hidden
            className={cn(
              'inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-[14px] text-[20px] font-extrabold',
              'bg-[#e0e7ff] text-[#4338ca]',
            )}
            style={headingFont}
          >
            U
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <p className="text-[15px] font-bold text-[#0b1026] dark:text-slate-100">Uber Fleet</p>
              {connected ? (
                <Chip tone="emerald" icon={<Check className="h-3.5 w-3.5" aria-hidden />}>
                  Connected
                </Chip>
              ) : (
                <Chip tone={status.secretsConfigured ? 'neutral' : 'amber'}>
                  {status.secretsConfigured ? 'Not connected' : 'Server setup not finished'}
                </Chip>
              )}
            </div>
            {connected ? (
              <p className="mt-1 text-[13px] text-[#64748b] dark:text-slate-400">
                {status.lastSync === '-' ? 'Not synced yet' : `Synced ${status.lastSync}`}
              </p>
            ) : null}
            {summary && connected ? (
              <p className="mt-1 text-[13px] text-[#64748b] dark:text-slate-400">
                Last sync: {summary.vehiclesUpdated ?? 0} vehicles updated, {summary.driversLinked ?? 0} drivers linked
                {(summary.unmatchedCount ?? 0) > 0 ? `, ${summary.unmatchedCount} unmatched` : ''}
              </p>
            ) : null}
          </div>
        </div>
        {!phone ? <div className="mt-4 flex shrink-0 flex-wrap gap-3 md:mt-0">{buttons}</div> : null}
      </Panel>
      {phone ? <div className="mt-4 flex flex-col gap-3">{buttons}</div> : null}

      {!phone ? <div className="mt-5 flex items-start gap-2 border-t border-[#e9ecf5] pt-4 text-[13px] text-[#64748b] dark:border-slate-800 dark:text-slate-400">
        <LinkIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <span>Your Uber connection details stay on the server. Use Setup guide if Connect fails.</span>
      </div> : null}

      <UberSetup
        open={setupOpen}
        onOpenChange={setSetupOpen}
        phone={phone}
        secretsConfigured={status.secretsConfigured}
        scopes={status.scopes}
        busy={!!busy}
        onConnect={() => {
          setSetupOpen(false);
          void handleConnect();
        }}
      />
    </SCard>
  );
}

/** Desktop: 680px pop-up. Phone: full-screen step with a sticky button bar. */
function UberSetup({
  open,
  onOpenChange,
  phone,
  secretsConfigured,
  scopes,
  busy,
  onConnect,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  phone: boolean;
  secretsConfigured: boolean;
  scopes: string;
  busy: boolean;
  onConnect: () => void;
}) {
  const requested = scopes
    ? scopes.split(/[\s,]+/).filter(Boolean).map(scopeWords).join(', ')
    : UBER_FLEET_PORTAL.phase1Scopes.map(scopeWords).join(', ');
  const field = (value: string) => (
    <span className="mt-2 block break-all rounded-[12px] bg-[#f5f6fe] px-4 py-3 text-[14px] text-[#0b1026] dark:bg-slate-800 dark:text-slate-100">
      {value}
    </span>
  );
  const link = (href: string, text: string) => (
    <a className="inline-flex min-h-[44px] items-center font-medium text-[#4f46e5] underline-offset-2 hover:underline dark:text-indigo-300" href={href} target="_blank" rel="noreferrer">
      {text}
    </a>
  );
  const canConnect = secretsConfigured && !busy;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        hideCloseButton
        overlayClassName="bg-[#0b1026]/40 backdrop-blur-sm"
        className={cn(
          'gap-0 border-[#eef0f6] bg-white p-0 text-[#0b1026] dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100',
          phone
            ? 'inset-0 top-0 left-0 flex h-[100dvh] max-h-none w-full max-w-none translate-x-0 translate-y-0 flex-col rounded-none border-0'
            : 'flex max-h-[90vh] flex-col rounded-[28px] shadow-[0_20px_40px_-20px_rgba(79,70,229,0.35)] sm:max-w-[680px]',
        )}
        style={phone ? { paddingTop: 'var(--safe-t)' } : undefined}
      >
        <div className={cn('flex items-center gap-4', phone ? 'min-h-16 border-b border-[#e9ecf5] px-5 dark:border-slate-800' : 'px-7 pt-7')}>
          {!phone ? (
            <IconCircle tone="indigo" size={48}>
              <LinkIcon className="h-5 w-5" />
            </IconCircle>
          ) : null}
          <DialogTitle className={cn('flex-1', phone ? 'text-[20px] font-extrabold' : 'text-[22px] font-bold')} style={headingFont}>
            Uber Fleet setup
          </DialogTitle>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label="Close"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#475569] hover:bg-[#f1f5f9] dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className={cn('flex-1 overflow-y-auto', phone ? 'px-5 py-5' : 'px-7 pt-3 pb-2')}>
          <DialogDescription className="text-[15px] leading-[22px] text-[#475569] dark:text-slate-300">
            Do this once in Uber&apos;s developer portal (org: {UBER_FLEET_PORTAL.orgName}), then set server secrets. Never paste your Client
            Secret into RoamFleet.
          </DialogDescription>
          <ol className="mt-4 list-decimal space-y-3 pl-6 text-[15px] leading-[22px] text-[#0b1026] marker:font-semibold dark:text-slate-100">
            <li>
              Open {link('https://developer.uber.com/dashboard', 'developer.uber.com/dashboard')}, stay in {UBER_FLEET_PORTAL.orgName}, and click
              Applications (or Create Application).
            </li>
            <li>Name the app {UBER_FLEET_PORTAL.appNameSuggestion}.</li>
            <li>
              In Setup, set Privacy Policy to:
              {field(UBER_FLEET_PORTAL.privacyPolicyUrl)}
            </li>
            <li>
              Redirect URI:
              {field(UBER_FLEET_PORTAL.redirectUriProduction)}
            </li>
            <li>
              Webhook URL:
              {field(UBER_FLEET_PORTAL.webhookUrl)}
            </li>
            <li>
              Confirm Vehicles / Supplier Platform permissions include reports, metrics and payments (not just viewing vehicles). RoamFleet
              period imports need:
              <span className="mt-2 flex flex-wrap gap-2">
                {UBER_FLEET_PORTAL.phase1Scopes.map((s) => (
                  <span key={s} className="rounded-full bg-[#f5f6fe] px-3 py-1 text-[13px] font-semibold text-[#0b1026] dark:bg-slate-800 dark:text-slate-100">
                    {scopeWords(s)}
                  </span>
                ))}
              </span>
            </li>
            <li>In Supabase, open Edge Functions → Secrets, add your Uber Client ID and Client Secret, then redeploy the fleet server.</li>
          </ol>
          <Panel className="mt-5 space-y-1.5 p-4 text-[13px] text-[#475569] dark:text-slate-300">
            <p className={cn('font-semibold', secretsConfigured ? 'text-[#047857]' : 'text-[#b45309]')}>
              Server setup: {secretsConfigured ? 'done' : 'not finished'}
            </p>
            <p>Requested permissions: {requested}</p>
            <p>Guide: {link(UBER_FLEET_PORTAL.docsUrl, 'Vehicles getting started')}</p>
          </Panel>
        </div>

        <div
          className={cn(
            phone
              ? 'flex flex-col gap-3 border-t border-[#e9ecf5] px-5 pt-3 dark:border-slate-800'
              : 'flex flex-wrap items-center justify-end gap-3 px-7 pt-4 pb-7',
          )}
          style={phone ? { paddingBottom: 'calc(0.75rem + var(--phone-b))' } : undefined}
        >
          {phone ? (
            <>
              <button type="button" className={btn.primary} disabled={!canConnect} onClick={onConnect}>
                Connect now
              </button>
              {!secretsConfigured ? <p className="-mt-1 text-center text-[13px] text-[#64748b]">Finish server setup first.</p> : null}
              <button type="button" className={btn.secondary} onClick={() => onOpenChange(false)}>
                Close
              </button>
            </>
          ) : (
            <>
              {!secretsConfigured ? <p className="text-[13px] text-[#64748b]">Finish server setup first.</p> : null}
              <button type="button" className={btn.secondary} onClick={() => onOpenChange(false)}>
                Close
              </button>
              <button type="button" className={btn.primary} disabled={!canConnect} onClick={onConnect}>
                Connect now
              </button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Phone: installs the app where the browser can; else says how to get it on a computer. */
function PhoneInstallRow() {
  const { canInstallAnytime, installing, promptInstall, standalone } = usePwa();
  if (standalone) return null;
  const icon = <IconCircle tone="amber"><Download className="h-5 w-5" /></IconCircle>;
  return canInstallAnytime ? (
    <PhoneRow lead={icon} title="Install Roam Fleet" sub={installing ? 'Installing…' : 'Add it to this phone'} disabled={installing} onClick={() => void promptInstall()} />
  ) : (
    <PhoneRow lead={icon} title="Install on desktop" sub="In Chrome or Edge, open the menu and choose Install" />
  );
}

function HelpPanel({ phone = false }: { phone?: boolean }) {
  const items: { title: string; body: string; /** Phone. */ short: string; icon: React.ReactNode; href?: string }[] = [
    {
      title: 'Getting started guide',
      body: 'Learn how to set up your fleet, add drivers and import trips.',
      short: 'Set up, add drivers, import trips',
      icon: <BookOpen className="h-5 w-5" />,
    },
    {
      title: 'Knowledge base',
      body: 'Detailed articles and answers to common questions about every part of the app.',
      short: 'Answers to common questions',
      icon: <HelpCircle className="h-5 w-5" />,
    },
    {
      title: 'Contact support',
      body: 'Need help? Get in touch with our support team.',
      short: 'Email our team',
      icon: <Mail className="h-5 w-5" />,
      href: `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('Roam Fleet help')}`,
    },
  ];

  if (phone) {
    return (
      <div className="space-y-2.5">
        {[...items].reverse().map((it) => (
          <PhoneRow
            key={it.title}
            lead={<IconCircle tone="indigo">{it.icon}</IconCircle>}
            title={it.title}
            sub={it.href ? it.short : `${it.short} · coming soon`}
            href={it.href}
          />
        ))}
        <PhoneInstallRow />
        <PhoneRow lead={<IconCircle tone="sky"><MapIcon className="h-5 w-5" /></IconCircle>} title="Map data" sub="© OpenStreetMap" href={MAP_LICENCE} newTab />
      </div>
    );
  }

  return (
    <SCard>
      <SettingsHead title="Documentation & training" />
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
        <InstallDesktopGuideCard />
        {items.map((it) => {
          const inner = (
            <>
              <span className="md:mb-4">
                <IconCircle tone="indigo">{it.icon}</IconCircle>
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-[15px] font-bold text-[#0b1026] dark:text-slate-100">{it.title}</span>
                  {!it.href ? <Chip tone="neutral">Coming soon</Chip> : null}
                </span>
                <span className="mt-1.5 block text-[13px] leading-5 text-[#475569] dark:text-slate-300">{it.body}</span>
              </span>
            </>
          );
          const box = 'flex gap-4 rounded-2xl bg-[#f5f6fe] p-4 dark:bg-slate-800/60 md:flex-col md:gap-0 md:p-5';
          return it.href ? (
            <a key={it.title} href={it.href} className={cn(box, 'transition-colors hover:bg-[#eef0fd] dark:hover:bg-slate-800')}>
              {inner}
            </a>
          ) : (
            <div key={it.title} className={box}>
              {inner}
            </div>
          );
        })}
      </div>
      {/* The map licence: this line is what lets the credit fade off the maps. */}
      <div className="mt-5 flex items-center justify-between gap-4 border-t border-[#e9ecf5] pt-5 dark:border-slate-800">
        <span className="text-[15px] font-semibold text-[#0b1026] dark:text-slate-100">Map data</span>
        <a className={btn.secondary} href={MAP_LICENCE} target="_blank" rel="noopener noreferrer">© OpenStreetMap</a>
      </div>
    </SCard>
  );
}
