import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { plugSend, publicGet } from '../api';
import { supabasePlugApp } from '../authClient';
import { carQuery, openCar } from '../live/stock';
import { Failed } from '../live/stockParts';
import { EmptyGarageScreen } from './generated/EmptyGarageScreen';
import { EmptyInboxScreen } from './generated/EmptyInboxScreen';
import { ExploreLoadingScreen } from './generated/ExploreLoadingScreen';
import { FirstSaveScreen } from './generated/FirstSaveScreen';
import { HomeExploreScreen } from './generated/HomeExploreScreen';
import { MyVehiclesScreen } from './generated/MyVehiclesScreen';
import { NotificationsScreen } from './generated/NotificationsScreen';
import { PartsCategoriesScreen } from './generated/PartsCategoriesScreen';
import { OfflineChipScreen } from './generated/OfflineChipScreen';
import { PartsComingSoonScreen } from './generated/PartsComingSoonScreen';
import { SavedScreen } from './generated/SavedScreen';

export function ExploreGate() {
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && !navigator.onLine);
  const [mode, setMode] = useState<'loading' | 'empty' | 'ready'>('loading');
  useEffect(() => {
    const on = () => setOffline(false);
    const off = () => setOffline(true);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  useEffect(() => {
    void publicGet<{ stations: unknown[] }>('/stations')
      .then(() => setMode('ready'))
      .catch(() => setMode('ready'));
  }, []);
  if (offline) return <OfflineChipScreen />;
  if (mode === 'loading') return <ExploreLoadingScreen />;
  return <HomeExploreScreen />;
}

/** Someone's own list. "Nothing yet" only when the server says so: a failed call says it couldn't load. */
function useOwnList(path: string, key: 'vehicles' | 'notifications') {
  const [mode, setMode] = useState<'loading' | 'empty' | 'ready' | 'failed'>('loading');
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let on = true;
    let timer = 0;
    setMode('loading');
    const slow = new Promise<never>((_, no) => { timer = window.setTimeout(() => no(new Error('slow')), 15_000); });
    void Promise.race([plugSend<Partial<Record<typeof key, unknown[]>>>(path, 'GET'), slow])
      .then((body) => { if (on) setMode(body[key]?.length ? 'ready' : 'empty'); })
      .catch(async (err: { status?: number }) => {
        // The server also refuses someone who isn't signed in. They have no list to miss.
        const signedOut = Boolean(err.status) && !(await supabasePlugApp.auth.getSession()).data.session;
        if (on) setMode(signedOut ? 'empty' : 'failed');
      })
      .finally(() => window.clearTimeout(timer));
    return () => { on = false; window.clearTimeout(timer); };
  }, [path, key, turn]);
  const again = useCallback(() => setTurn((n) => n + 1), []);
  useEffect(() => {
    if (mode !== 'failed') return undefined;
    window.addEventListener('online', again);
    return () => window.removeEventListener('online', again);
  }, [mode, again]);
  return { mode, again };
}

function CouldNotLoad({ screen, title, what, again }: { screen: string; title: string; what: string; again: () => void }) {
  return (
    <div data-plug-screen={screen} data-filled="1" className="bg-surface text-on-surface min-h-screen">
      <header className="px-5 pt-safe"><h1 className="min-h-16 flex items-center font-headline-sm text-headline-sm">{title}</h1></header>
      <main className="px-4 pt-2"><Failed ask={{ error: `Couldn't load your ${what}`, again }} /></main>
    </div>
  );
}

export function GarageGate() {
  const { mode, again } = useOwnList('/garage', 'vehicles');
  if (mode === 'loading') return <ExploreLoadingScreen />;
  if (mode === 'failed') return <CouldNotLoad screen="garage-failed" title="My Garage" what="garage" again={again} />;
  if (mode === 'empty') return <EmptyGarageScreen />;
  return <MyVehiclesScreen />;
}

export function InboxGate() {
  const { mode, again } = useOwnList('/notifications', 'notifications');
  if (mode === 'loading') return <ExploreLoadingScreen />;
  if (mode === 'failed') return <CouldNotLoad screen="inbox-failed" title="Inbox" what="inbox" again={again} />;
  if (mode === 'empty') return <EmptyInboxScreen />;
  return <NotificationsScreen />;
}

export function SavedGate() {
  const first = sessionStorage.getItem('plug-first-fill') === '1';
  return first ? <FirstSaveScreen /> : <SavedScreen />;
}

export function PartsGate() {
  const [soon, setSoon] = useState<boolean | null>(null);
  useEffect(() => {
    void openCar().then((car) => {
      const query = carQuery(car);
      if (!query) return setSoon(true);
      return publicGet<{ comingSoon?: boolean; parts?: unknown[] }>(`/parts?${query}`)
        .then((body) => setSoon(Boolean(body.comingSoon) || (body.parts || []).length === 0))
        .catch(() => setSoon(true));
    });
  }, []);
  if (soon == null) return <ExploreLoadingScreen />;
  if (soon) return <PartsComingSoonScreen />;
  return <PartsCategoriesScreen />;
}

export function GateFrame({ children }: { children: ReactNode }) {
  return children;
}
