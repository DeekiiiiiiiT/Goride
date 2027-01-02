import { useEffect } from 'react';
import { publicGet } from './api';
import { learnKinds } from './app/kinds';
import { keep, read } from './app/store';
import { HashRouter, Navigate, Route, Routes, useParams } from 'react-router-dom';
import { TestCopyBar } from '@roam/auth-client/components/TestCopyBar.tsx';
import { AuthProvider, useAuth } from './auth';
import { PhoneSignedIn } from './phoneAlerts';
import { plugSend } from './api';
import { isMine, noteSent, nowAndThen, readQueue, refuseJob, removeJob } from './offline';
import { PlugDeleteAccount } from './PlugDeleteAccount';
import { AddScreen, SentScreen } from './app/Add';
import { HomeScreen } from './app/Home';
import { NearbyScreen } from './app/Nearby';
import { CountryScreen, Door, KeepsAgreement, ResetScreen, SignInScreen, TownScreen, WelcomeScreen } from './app/Opening';
import { AddVehicleScreen } from './app/AddVehicle';
import { LabelScreen } from './app/Label';
import { FuelSavedScreen, LogFuelScreen } from './app/Fuel';
import { CostScreen } from './app/Cost';
import { SpendingScreen } from './app/Spending';
import { AlertSettingsScreen, AlertsScreen, MeScreen, PrivacyScreen, ReportsScreen, SettingsScreen, SupportScreen } from './app/Me';
import { changed } from './app/mine';
import { PausedScreen, SavedScreen, SearchScreen } from './app/Pages';
import { FindPartScreen } from './app/FindPart';
import { PapersScreen } from './app/Papers';
import { PartScreen } from './app/Part';
import { toast } from './app/parts';
import { LogServiceScreen, PlanItemScreen, PlanScreen } from './app/Service';
import { VehicleScreen } from './app/Vehicle';
import { MechanicsScreen, ShopsScreen } from './app/Mechanics';
import { PlaceScreen } from './app/Place';
import { FindTownScreen, GoScreen, RouteScreen, WaysScreen } from './app/Go';
import { BusScreen } from './app/buses';
import { HelpNearScreen, HelpScreen as SosScreen } from './app/Help';
import { HoldScreen } from './app/Holds';
import { OneOrderScreen, OrdersAndHoldsScreen } from './app/Orders';
import { PricesScreen } from './app/Prices';
import { ProblemScreen } from './app/Problem';
import { OrderScreen } from './app/YourOrder';
import { AfterSignIn, AppShell } from './app/Shell';
import { begin } from './app/store';

// The last list of kinds, before the first screen is drawn.
learnKinds(read<Parameters<typeof learnKinds>[0]>('plug-kinds'));

/** Being sent now. The pages can load again, or the signal return, before an earlier send is done. */
const sending = new Set<string>();

function SyncOffline() {
  const { signedIn, joined } = useAuth();
  // What kinds of place there are, from Dominion. The last answer is used until this one comes.
  useEffect(() => { publicGet<Parameters<typeof learnKinds>[0]>('/places/taxonomy').then((lists) => { learnKinds(lists); keep('plug-kinds', lists); }).catch(() => undefined); }, []);
  useEffect(() => {
    if (!signedIn || !joined) return undefined;
    const flush = () => {
      if (!navigator.onLine) return;
      for (const job of readQueue()) {
        if (sending.has(job.id) || job.refused || !isMine(job)) continue;
        sending.add(job.id);
        const answer = plugSend(job.path, 'POST', job.body);
        noteSent(job.id, answer);
        void answer.then(() => { removeJob(job.id); changed(); }).catch((err: Error & { status?: number }) => {
          // The server said no, so sending it again won't help. A fill waits under History to be put right.
          const no = err.status && err.status >= 400 && err.status < 500 && ![401, 408, 429].includes(err.status);
          // Paused in Roam Plug Admin: it stays here and goes when that part is back.
          if (!no || (err as { body?: { code?: string } }).body?.code === 'off') return;
          if (job.path === '/fuel-logs') { refuseJob(job.id, err.message); toast("A fill wasn't saved. See History"); } else { removeJob(job.id); toast(err.message); }
        }).finally(() => sending.delete(job.id));
      }
    };
    window.addEventListener('online', flush);
    flush();
    const stop = nowAndThen(flush, 30_000);
    return () => { stop(); window.removeEventListener('online', flush); };
  }, [signedIn, joined]);
  return null;
}

begin();

/** Links people already have still open the right page. */
function OldStation() {
  return <Navigate to={`/places/${encodeURIComponent(useParams().id || '')}`} replace />;
}
/** Everyone has one vehicle, so its number is no longer in the address. */
const CAR_PAGE: Record<string, string> = { schedule: 'plan', service: 'plan', 'log-service': 'service', history: 'spending', spend: 'spending', documents: 'papers' };
function OldVehicle() {
  const page = CAR_PAGE[(useParams()['*'] || '').split('/')[0]];
  return <Navigate to={page ? `/garage/${page}` : '/garage'} replace />;
}
const OLD: [string, string][] = [
  ...['/explore/*', '/filters', '/parish', '/search/empty', '/places/mechanic', '/places/facility'].map((path): [string, string] => [path, '/nearby']),
  ...['/gps', '/offline', '/admin'].map((path): [string, string] => [path, '/home']),
  ...['/signup', '/login', '/otp', '/consent', '/profile', '/how', '/permissions'].map((path): [string, string] => [path, '/signin']),
  ['/tolls', '/nearby?show=tolls'], ['/account', '/me'], ['/contributions/*', '/me/reports'], ['/map/withdraw', '/me/reports'], ['/map/*', '/add'], ['/pending', '/home'],
  ['/parts/results', '/parts'], ['/parts/soon', '/parts'], ['/inbox/*', '/me/alerts'], ['/account/notifications', '/me/alert-settings'], ['/account/privacy', '/me/privacy'], ['/settings', '/me/settings'], ['/help', '/me/support'],
  ['/garage/empty', '/garage'], ['/garage/added', '/garage'], ['/garage/add/*', '/garage/add'], ['/fuel/first', '/fuel/saved'], ['/fuel/*', '/fuel'], ['/parts/soon', '/parts'],
];

export default function App() {
  return (
    <AuthProvider>
      <TestCopyBar />
      <HashRouter>
        <SyncOffline />
        <PlugDeleteAccount />
        <AfterSignIn />
        <PhoneSignedIn />
        <KeepsAgreement />
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/" element={<Door />} />
            <Route path="/welcome" element={<WelcomeScreen />} />
            <Route path="/signin" element={<SignInScreen />} />
            <Route path="/reset" element={<ResetScreen />} />
            <Route path="/country" element={<CountryScreen />} />
            <Route path="/town" element={<TownScreen />} />
            <Route path="/home" element={<HomeScreen />} />
            <Route path="/nearby" element={<NearbyScreen />} />
            <Route path="/search" element={<SearchScreen />} />
            {OLD.map(([path, to]) => <Route key={path} path={path} element={<Navigate to={to} replace />} />)}
            <Route path="/stations/:id/*" element={<OldStation />} />
            <Route path="/places/:id" element={<PlaceScreen />} />
            <Route path="/add" element={<AddScreen />} />
            <Route path="/add/sent" element={<SentScreen />} />
            <Route path="/go" element={<GoScreen />} />
            <Route path="/go/find" element={<FindTownScreen />} />
            <Route path="/go/ways" element={<WaysScreen />} />
            <Route path="/routes/:id" element={<RouteScreen />} />
            <Route path="/buses/:id" element={<BusScreen />} />
            <Route path="/sos" element={<SosScreen />} />
            <Route path="/sos/:kind" element={<HelpNearScreen />} />
            <Route path="/me" element={<MeScreen />} />
            <Route path="/saved" element={<SavedScreen />} />
            <Route path="/me/holds" element={<Navigate to="/me/orders" replace />} />
            <Route path="/me/holds/:id" element={<HoldScreen />} />
            <Route path="/me/orders" element={<OrdersAndHoldsScreen />} />
            <Route path="/me/orders/:id" element={<OneOrderScreen />} />
            <Route path="/me/orders/:id/prices" element={<PricesScreen />} />
            <Route path="/me/reports" element={<ReportsScreen />} />
            <Route path="/me/alerts" element={<AlertsScreen />} />
            <Route path="/me/alert-settings" element={<AlertSettingsScreen />} />
            <Route path="/me/settings" element={<SettingsScreen />} />
            <Route path="/me/privacy" element={<PrivacyScreen />} />
            <Route path="/me/support" element={<SupportScreen />} />
            <Route path="/garage" element={<VehicleScreen />} />
            <Route path="/garage/add" element={<AddVehicleScreen />} />
            <Route path="/garage/label" element={<LabelScreen />} />
            <Route path="/garage/plan" element={<PlanScreen />} />
            <Route path="/garage/plan/:code" element={<PlanItemScreen />} />
            <Route path="/garage/service" element={<LogServiceScreen />} />
            <Route path="/garage/history" element={<Navigate to="/garage/spending" replace />} />
            <Route path="/garage/cost" element={<CostScreen />} />
            <Route path="/garage/spending" element={<SpendingScreen />} />
            <Route path="/garage/papers" element={<PapersScreen />} />
            <Route path="/garage/:id/*" element={<OldVehicle />} />
            <Route path="/fuel" element={<LogFuelScreen />} />
            <Route path="/fuel/saved" element={<FuelSavedScreen />} />
            <Route path="/parts" element={<FindPartScreen />} />
            <Route path="/parts/find" element={<FindPartScreen />} />
            <Route path="/parts/:id" element={<PartScreen />} />
            <Route path="/mechanics" element={<MechanicsScreen />} />
            <Route path="/mechanics/problem" element={<ProblemScreen />} />
            <Route path="/mechanics/shops" element={<ShopsScreen />} />
            <Route path="/mechanics/order" element={<OrderScreen />} />
            <Route path="/paused" element={<PausedScreen />} />
            <Route path="*" element={<Navigate to="/home" replace />} />
          </Route>
        </Routes>
      </HashRouter>
    </AuthProvider>
  );
}
