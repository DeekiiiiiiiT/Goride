import { useEffect } from 'react';
import { HashRouter, Navigate, Outlet, Route, Routes, useParams } from 'react-router-dom';
import { TestCopyBar } from '@roam/auth-client/components/TestCopyBar.tsx';
import { AuthProvider } from './auth';
import { plugSend } from './api';
import { readQueue, removeJob } from './offline';
import { PlugShell } from './shell/provider';
import { PlugDeleteAccount } from './PlugDeleteAccount';
import { AddScreen, SentScreen } from './app/Add';
import { NearbyScreen } from './app/Nearby';
import { CountryScreen, Door, KeepsAgreement, ResetScreen, SignInScreen, TownScreen, WelcomeScreen } from './app/Opening';
import { MeScreen, PausedScreen, SavedScreen as SavedPlacesScreen, SearchScreen } from './app/Pages';
import { PlaceScreen } from './app/Place';
import { FindTownScreen, GoScreen, RouteScreen, WaysScreen } from './app/Go';
import { HelpNearScreen, HelpScreen as SosScreen } from './app/Help';
import { AfterSignIn, AppShell } from './app/Shell';
import { begin } from './app/store';
import { GarageGate, InboxGate, PartsGate, SavedGate } from './screens/gates';
import { ApprovedScreen } from './screens/generated/ApprovedScreen';
import { AddVehicleMakeScreen } from './screens/generated/AddVehicleMakeScreen';
import { ConfirmOdometerScreen } from './screens/generated/ConfirmOdometerScreen';
import { ContributionsScreen } from './screens/generated/ContributionsScreen';
import { DocumentReminderScreen } from './screens/generated/DocumentReminderScreen';
import { DocumentsScreen } from './screens/generated/DocumentsScreen';
import { FuelDetailsScreen } from './screens/generated/FuelDetailsScreen';
import { FuelSpendScreen } from './screens/generated/FuelSpendScreen';
import { HelpScreen } from './screens/generated/HelpScreen';
import { HistoryScreen } from './screens/generated/HistoryScreen';
import { LogServiceScreen } from './screens/generated/LogServiceScreen';
import { MaintenanceScheduleScreen } from './screens/generated/MaintenanceScheduleScreen';
import { ModelYearScreen } from './screens/generated/ModelYearScreen';
import { NotificationSettingsScreen } from './screens/generated/NotificationSettingsScreen';
import { OdometerScanScreen } from './screens/generated/OdometerScanScreen';
import { FindPartScreen } from './screens/FindPartScreen';
import { PartScreen } from './screens/PartScreen';
import { PartsListScreen } from './screens/PartsListScreen';
import { RemoveVehicleScreen } from './screens/generated/RemoveVehicleScreen';
import { SaveErrorScreen } from './screens/generated/SaveErrorScreen';
import { PrivacyDataScreen } from './screens/generated/PrivacyDataScreen';
import { SavedOfflineScreen } from './screens/generated/SavedOfflineScreen';
import { ServiceItemScreen } from './screens/generated/ServiceItemScreen';
import { PendingPlaceScreen } from './screens/generated/PendingPlaceScreen';
import { WithdrawScreen } from './screens/generated/WithdrawScreen';
import { SettingsScreen } from './screens/generated/SettingsScreen';
import { StartingOdometerScreen } from './screens/generated/StartingOdometerScreen';
import { VehicleAddedScreen } from './screens/generated/VehicleAddedScreen';
import { VehicleNotFoundScreen } from './screens/generated/VehicleNotFoundScreen';
import { VehicleOverviewScreen } from './screens/generated/VehicleOverviewScreen';

/** Being sent now. The pages can load again, or the signal return, before an earlier send is done. */
const sending = new Set<string>();

function SyncOffline() {
  useEffect(() => {
    const flush = () => {
      if (!navigator.onLine) return;
      for (const job of readQueue()) {
        if (sending.has(job.id)) continue;
        sending.add(job.id);
        void plugSend(job.path, 'POST', job.body).then(() => removeJob(job.id)).catch(() => undefined).finally(() => sending.delete(job.id));
      }
    };
    window.addEventListener('online', flush);
    flush();
    return () => window.removeEventListener('online', flush);
  }, []);
  return null;
}

begin();

/** Links people already have still open the right page. */
function OldStation() {
  return <Navigate to={`/places/${encodeURIComponent(useParams().id || '')}`} replace />;
}
const OLD: [string, string][] = [
  ...['/explore/*', '/filters', '/gps', '/offline', '/parish', '/admin', '/search/empty', '/places/mechanic', '/places/facility'].map((path): [string, string] => [path, '/nearby']),
  ...['/signup', '/login', '/otp', '/consent', '/profile', '/how', '/permissions'].map((path): [string, string] => [path, '/signin']),
  ['/tolls', '/nearby?show=tolls&go=driving'], ['/account', '/me'], ['/map/*', '/add'],
];

export default function App() {
  return (
    <AuthProvider>
      <TestCopyBar />
      <HashRouter>
        <SyncOffline />
        <PlugDeleteAccount />
        <AfterSignIn />
        <KeepsAgreement />
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/" element={<Door />} />
            <Route path="/welcome" element={<WelcomeScreen />} />
            <Route path="/signin" element={<SignInScreen />} />
            <Route path="/reset" element={<ResetScreen />} />
            <Route path="/country" element={<CountryScreen />} />
            <Route path="/town" element={<TownScreen />} />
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
            <Route path="/sos" element={<SosScreen />} />
            <Route path="/sos/:kind" element={<HelpNearScreen />} />
            <Route path="/me" element={<MeScreen />} />
            <Route path="/saved" element={<SavedPlacesScreen />} />
            <Route path="/paused" element={<PausedScreen />} />
            <Route path="*" element={<Navigate to="/nearby" replace />} />
          </Route>
          {/* Not redone yet: Vehicle, fuel, parts, and the pages under Me. */}
          <Route element={<PlugShell><Outlet /></PlugShell>}>
            <Route path="/fuel" element={<OdometerScanScreen />} />
            <Route path="/fuel/confirm" element={<ConfirmOdometerScreen />} />
            <Route path="/fuel/details" element={<FuelDetailsScreen />} />
            <Route path="/fuel/saved" element={<SavedGate />} />
            <Route path="/fuel/first" element={<Navigate to="/fuel/saved" replace />} />
            <Route path="/fuel/error" element={<SaveErrorScreen />} />
            <Route path="/fuel/offline" element={<SavedOfflineScreen />} />
            <Route path="/garage/empty" element={<Navigate to="/garage" replace />} />
            <Route path="/garage/:id/remove" element={<RemoveVehicleScreen />} />
            <Route path="/garage" element={<GarageGate />} />
            <Route path="/garage/add" element={<AddVehicleMakeScreen />} />
            <Route path="/garage/add/model" element={<ModelYearScreen />} />
            <Route path="/garage/add/missing" element={<VehicleNotFoundScreen />} />
            <Route path="/garage/add/odometer" element={<StartingOdometerScreen />} />
            <Route path="/garage/added" element={<VehicleAddedScreen />} />
            <Route path="/garage/:id" element={<VehicleOverviewScreen />} />
            <Route path="/garage/:id/schedule" element={<MaintenanceScheduleScreen />} />
            <Route path="/garage/:id/service" element={<ServiceItemScreen />} />
            <Route path="/garage/:id/log-service" element={<LogServiceScreen />} />
            <Route path="/garage/:id/history" element={<HistoryScreen />} />
            <Route path="/garage/:id/spend" element={<FuelSpendScreen />} />
            <Route path="/garage/:id/documents" element={<DocumentsScreen />} />
            <Route path="/garage/:id/documents/edit" element={<DocumentReminderScreen />} />
            <Route path="/parts" element={<PartsGate />} />
            <Route path="/parts/results" element={<PartsListScreen />} />
            <Route path="/parts/find" element={<FindPartScreen />} />
            <Route path="/parts/soon" element={<Navigate to="/parts" replace />} />
            <Route path="/parts/:partId" element={<PartScreen />} />
            <Route path="/contributions/approved" element={<ApprovedScreen />} />
            <Route path="/pending" element={<PendingPlaceScreen />} />
            <Route path="/map/withdraw" element={<WithdrawScreen />} />
            <Route path="/contributions" element={<ContributionsScreen />} />
            <Route path="/inbox/empty" element={<Navigate to="/inbox" replace />} />
            <Route path="/inbox" element={<InboxGate />} />
            <Route path="/account/notifications" element={<NotificationSettingsScreen />} />
            <Route path="/account/privacy" element={<PrivacyDataScreen />} />
            <Route path="/settings" element={<SettingsScreen />} />
            <Route path="/help" element={<HelpScreen />} />
          </Route>
        </Routes>
      </HashRouter>
    </AuthProvider>
  );
}
