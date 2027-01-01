/**
 * Roam Fleet Admin revamp — picks the page from the web address and puts it in the new frame.
 * Every page is in the new look (docs/fleet-admin-revamp-plan.md).
 */
import React, { useMemo } from 'react';
import { Toaster } from 'sonner';
import { PackagesPage } from '../packages/PackagesPage';
import { TollPlatformsPage } from '../TollPlatformsPage';
import { TrackersPage } from '../trackers/TrackersPage';
import { GasCardsPage } from '../gascards/GasCardsPage';
import { PhoneBarProvider } from './phoneBar';
import { PlatformSessionProvider } from '@roam/platform-ops-ui';
import { useAdminRoute, type AdminRoute } from './adminRoute';
import { AdminShell } from './AdminShell';
import { AdminDataProvider, useAdminData } from './adminData';
import { companyStatus } from './adminApi';
import { OverviewPage } from './OverviewPage';
import { AuditLogPage } from './AuditLogPage';
import { StaffPage } from './StaffPage';
import { CompaniesPage } from './CompaniesPage';
import { CompanyPage } from './CompanyPage';
import { SignUpsPage } from './SignUpsPage';
import { PeoplePage } from './PeoplePage';
import { HealthPage } from './HealthPage';
import { StoragePage } from './StoragePage';
import { SettingsPage } from './SettingsPage';
import { ViewOnlyProvider } from './ui';

export function FleetAdminApp({
  token,
  staffEmail,
  staffName,
  staffRole,
  userRole,
  viewOnly = false,
  onSignOut,
}: {
  token: string;
  staffEmail: string;
  staffName: string;
  staffRole: string;
  userRole: string | null;
  viewOnly?: boolean;
  onSignOut: () => void;
}) {
  return (
    <>
      <AdminDataProvider token={token} staffEmail={staffEmail}>
        <ViewOnlyProvider value={viewOnly}>
          <PhoneBarProvider>
            <Routed token={token} staffName={staffName} staffRole={staffRole} userRole={userRole} onSignOut={onSignOut} />
          </PhoneBarProvider>
        </ViewOnlyProvider>
      </AdminDataProvider>
      <Toaster position="top-right" richColors closeButton />
    </>
  );
}

function Routed({ token, staffName, staffRole, userRole, onSignOut }: { token: string; staffName: string; staffRole: string; userRole: string | null; onSignOut: () => void }) {
  const [route, go] = useAdminRoute();
  const { customers } = useAdminData();
  const waiting = useMemo(() => customers.data.filter((c) => companyStatus(c) === 'waiting').length, [customers.data]);

  return (
    <AdminShell route={route} go={go} staffName={staffName} staffRole={staffRole} waitingCount={waiting} onSignOut={onSignOut}>
      <Page route={route} go={go} token={token} staffName={staffName} />
    </AdminShell>
  );
}

function Page({ route, go, token, staffName }: { route: AdminRoute; go: (r: AdminRoute, o?: { replace?: boolean }) => void; token: string; staffName: string }) {
  switch (route.page) {
    case 'overview':
      return <OverviewPage token={token} staffName={staffName} go={go} />;
    case 'companies':
      return <CompaniesPage go={go} />;
    case 'company':
      return <CompanyPage orgId={route.orgId} tab={route.tab} go={go} />;
    case 'sign-ups':
      return <SignUpsPage filter={route.filter ?? 'waiting'} go={go} />;
    case 'people':
      return <PeoplePage go={go} />;
    case 'packages':
      return <PackagesPage token={token} tab={route.tab} item={route.item} go={go} />;
    case 'toll-platforms':
      return <TollPlatformsPage accessToken={token} />;
    case 'trackers':
      return <TrackersPage accessToken={token} />;
    case 'gas-cards':
      // The statement matcher and statement saves read the sign-in from the platform session.
      return (
        <PlatformSessionProvider accessToken={token}>
          <GasCardsPage token={token} view={route.view} go={go} />
        </PlatformSessionProvider>
      );
    case 'health':
      return <HealthPage token={token} go={go} />;
    case 'storage':
      return <StoragePage token={token} go={go} />;
    case 'audit-log':
      return <AuditLogPage token={token} go={go} />;
    case 'staff':
      return <StaffPage token={token} />;
    case 'settings':
      return <SettingsPage token={token} tab={route.tab} go={go} />;
  }
}
