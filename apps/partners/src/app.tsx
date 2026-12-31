import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { PhoneSignedIn } from './lib/alerts';
import { onAuthReturn, rememberNext, takeNext, wantsNewPassword } from './lib/auth';
import { onOpenPage } from './lib/phone';
import { BusinessProvider, useBusiness, useMe, useSession } from './lib/session';
import type { Me } from './lib/types';
import { AcceptInvite, AuthBusy, Closed, CreateAccount, NewPassword, ResetPassword, SignIn, UpdateApp } from './screens/auth';
import { Join, Joined } from './screens/join';
import { Home } from './screens/home';
import { StockList } from './screens/stock';
import { ItemPage } from './screens/item';
import { AddItem, EditItem } from './screens/itemForm';
import { Moves } from './screens/moves';
import { AccountPage, BusinessPage, ClosedAccount, More, SectionsPage, ShopPage, ShopsPage, StaffPage } from './screens/business';
import { RoamPlug } from './screens/plug';
import { Services } from './screens/services';
import { JobPrices } from './screens/jobPrices';
import { JobPage, Jobs } from './screens/jobs';
import { NotSelling, Sales } from './screens/sales';
import { Reorder, Suppliers } from './screens/reorder';
import { CheckCount, CountShelf, ShelfCount } from './screens/counts';
import { Labels } from './screens/labels';
import { Asks } from './screens/asks';
import { Holds } from './screens/holds';
import { ChangePrices, OnePriceChange, PriceChanges } from './screens/prices';
import { CountSender } from './lib/counting';
import { KeptSync, SaleSender } from './lib/offline';
import { OfflineSales } from './screens/offlineSales';
import { Uploads } from './screens/uploads';
import { ActionHost } from './sheets/host';
import { useActions } from './lib/actions';
import { AskBar } from './shell/askBar';
import { JobBar } from './shell/jobBar';
import { Page } from './shell/frame';
import { Button } from './ui/kit';
import { useDropToastAction } from './ui/overlay';
import { NoAccess, StateCard } from './ui/states';

const LoadList = lazy(() => import('./screens/loadList').then((m) => ({ default: m.LoadList })));
const PLUG_ADMIN = import.meta.env.VITE_PLUG_ADMIN_URL || 'https://roamplug.app/admin';

/** New page: top. Back: where it was. */
function KeepScroll() {
  const loc = useLocation(); const type = useNavigationType(); const seen = useRef<Record<string, number>>({}); const path = useRef(loc.pathname);
  useEffect(() => { window.history.scrollRestoration = 'manual'; const on = () => { seen.current[loc.key] = window.scrollY; }; window.addEventListener('scroll', on, { passive: true }); return () => window.removeEventListener('scroll', on); }, [loc.key]);
  useLayoutEffect(() => { const moved = path.current !== loc.pathname; path.current = loc.pathname; if (!moved) { seen.current[loc.key] = window.scrollY; return; } window.scrollTo(0, type === 'POP' ? seen.current[loc.key] ?? 0 : 0); }, [loc.key, loc.pathname, type]);
  return null;
}

export function App() {
  const { session, ready } = useSession();
  return <><PhoneSignedIn ready={ready} user={session?.user.id} /><Pages /></>;
}
function Pages() {
  const { session, ready, signOut } = useSession(); const me = useMe(); const loc = useLocation(); const nav = useNavigate();
  const [recovering, setRecovering] = useState(wantsNewPassword);
  useEffect(() => onAuthReturn(() => setRecovering(wantsNewPassword())), []);
  // A link or an alert, with the app open. An invite over another invite starts again, so it's the new one.
  useEffect(() => onOpenPage((path) => { if (path.startsWith('/invite') && window.location.pathname === '/invite') window.location.replace(path.replace('#', '?new#')); else nav(path); }), [nav]);
  // Reloaded with the camera open: it stays off, and its step in the history goes.
  const cleaned = useRef(false);
  useEffect(() => { if (!cleaned.current && (window.history.state?.usr as { camera?: string } | null)?.camera) nav(-1); cleaned.current = true; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const user = session?.user.id;
  useEffect(() => { if (!user) return; const next = takeNext(); if (next) nav(next, { replace: true }); }, [user, nav]);
  if (!ready) return <AuthBusy retry={() => undefined} signOut={() => undefined} />;
  if (!session) return (
    <Routes>
      <Route path="/sign-in" element={<SignIn />} /><Route path="/create-account" element={<CreateAccount />} /><Route path="/reset" element={<ResetPassword />} />
      <Route path="/admin/*" element={<AdminMoved />} />
      <Route path="/invite" element={<AcceptInvite me={null} onAccepted={() => undefined} />} /><Route path="*" element={<ToSignIn />} />
    </Routes>
  );
  if (recovering) return <NewPassword onDone={() => setRecovering(false)} />;
  if (!me.data) return <AuthBusy error={me.isError ? me.error : null} retry={() => void me.refetch()} signOut={() => void signOut()} />;
  if (me.data.update) return <UpdateApp user={me.data.id} />;
  if (['/sign-in', '/create-account', '/reset'].includes(loc.pathname)) return <Navigate to="/" replace />;
  return <><KeepScroll /><SignedIn me={me.data} /></>;
}
/** Roam's own pages are in Roam Plug Admin now. An old address still opens it. */
function AdminMoved() {
  useEffect(() => { window.location.replace(PLUG_ADMIN); }, []);
  return <AuthBusy retry={() => undefined} signOut={() => undefined} />;
}
function ToSignIn() {
  const { pathname, search } = useLocation(); const { left } = useSession();
  useEffect(() => { if (pathname !== '/' && !left) rememberNext(pathname + search); }, [pathname, search, left]);
  return <Navigate to="/sign-in" replace />;
}

function SignedIn({ me }: { me: Me }) {
  return (
    <BusinessProvider me={me}>
      <KeptSync /><SaleSender me={me} />
      <Suspense fallback={<AuthBusy retry={() => undefined} signOut={() => undefined} />}>
        <Routes>
          <Route path="/admin/*" element={me.roamRole || !me.businesses.length ? <AdminMoved /> : <Navigate to="/" replace />} />
          <Route path="/invite" element={<InviteRoute me={me} />} />
          <Route path="/join" element={<JoinRoute me={me} />} />
          <Route path="*" element={me.businesses.length ? <BusinessApp /> : <Navigate to="/join" replace />} />
        </Routes>
      </Suspense>
    </BusinessProvider>
  );
}
/** Put the new business in front, once the server lists it. */
function useOpenBusiness(me: Me) {
  const qc = useQueryClient(); const nav = useNavigate();
  return async (id: string, to: string) => { localStorage.setItem(`partners-business:${me.id}`, id); await qc.refetchQueries({ queryKey: ['me'] }); window.dispatchEvent(new CustomEvent('partners-open', { detail: id })); nav(to, { replace: true }); };
}
function InviteRoute({ me }: { me: Me }) { const open = useOpenBusiness(me); return <AcceptInvite me={me} onAccepted={(id) => void open(id, '/')} />; }
function JoinRoute({ me }: { me: Me }) {
  const open = useOpenBusiness(me); const nav = useNavigate(); const { signOut } = useSession();
  // First time: closing means signing out. Adding another business: back to the one that's open.
  return <Join me={me} onJoined={(id) => void open(id, '/join/done')} onClose={() => { if (me.businesses.length) nav('/', { replace: true }); else void signOut(); }} />;
}

function BusinessApp() {
  const { business, sells, fixes } = useBusiness(); const dropAction = useDropToastAction(); useEffect(() => dropAction, [business.id, dropAction]); const nav = useNavigate(); const { open } = useActions(); const { signOut } = useSession();
  // An email's link names its business, for people with more than one.
  const { search, pathname } = useLocation(); const { me, pickBusiness } = useBusiness();
  useEffect(() => { const p = new URLSearchParams(search); const id = p.get('business'); if (!id) return; p.delete('business'); if (id !== business.id && me.businesses.some((b) => b.id === id)) pickBusiness(id); nav(`${pathname}${p.size ? `?${p}` : ''}`, { replace: true }); }, [search]); // eslint-disable-line react-hooks/exhaustive-deps
  if (business.status === 'closed') return (
    <>
      <Routes>
        <Route path="/account" element={<ClosedAccount me={me} onBack={() => nav('/', { replace: true })} />} />
        <Route path="*" element={
          <Closed name={business.name} email={me.email}>
            {me.businesses.length > 1 ? <Button look="primary" onClick={() => open({ do: 'businesses' })}>Your businesses</Button> : <Button look="primary" onClick={() => nav('/join')}>Add a business</Button>}
            <Button onClick={() => nav('/account')}>My account</Button><Button icon="logout" onClick={() => void signOut()}>Sign out</Button>
          </Closed>} />
      </Routes>
      <ActionHost />
    </>
  );
  return (
    <div key={business.id}>
      <Routes>
        <Route path="/" element={<Home />} /><Route path="/join/done" element={<Joined />} />
        <Route path="/stock" element={<Parts><StockList /></Parts>} /><Route path="/stock/new" element={<Parts><Managers><AddItem /></Managers></Parts>} /><Route path="/stock/:id" element={<Parts><ItemPage /></Parts>} /><Route path="/stock/:id/edit" element={<Parts><Managers><EditItem /></Managers></Parts>} />
        <Route path="/moves" element={<Parts><Moves /></Parts>} />
        <Route path="/offline-sales" element={<OfflineSales />} />
        <Route path="/holds" element={<Parts><Holds /></Parts>} />
        <Route path="/asked" element={<Parts><Managers><Asks /></Managers></Parts>} />
        <Route path="/labels" element={<Parts><Labels /></Parts>} />
        <Route path="/prices" element={<Parts><Managers><ChangePrices /></Managers></Parts>} /><Route path="/prices/changes" element={<Parts><Managers><PriceChanges /></Managers></Parts>} /><Route path="/prices/changes/:id" element={<Parts><Managers><OnePriceChange /></Managers></Parts>} />
        <Route path="/counts" element={<Parts><ShelfCount /></Parts>} /><Route path="/counts/:id/shelf" element={<Parts><CountShelf /></Parts>} /><Route path="/counts/:id/check" element={<Parts><Managers><CheckCount /></Managers></Parts>} />
        <Route path="/sales" element={<Parts><Managers><Sales /></Managers></Parts>} /><Route path="/sales/not-selling" element={<Parts><Managers><NotSelling /></Managers></Parts>} />
        <Route path="/jobs" element={<Garage><Jobs /></Garage>} /><Route path="/jobs/:id" element={<Garage><JobPage /></Garage>} /><Route path="/jobs/:id/prices" element={<Garage><JobPrices /></Garage>} />
        <Route path="/services" element={<Garage><Services /></Garage>} />
        <Route path="/roam-plug" element={<Managers><RoamPlug /></Managers>} /><Route path="/reorder" element={<Parts><Managers><Reorder /></Managers></Parts>} /><Route path="/suppliers" element={<Parts><Managers><Suppliers /></Managers></Parts>} />
        <Route path="/uploads" element={<Parts><Managers><Uploads /></Managers></Parts>} /><Route path="/uploads/new" element={<Parts><Managers><LoadList /></Managers></Parts>} />
        <Route path="/more" element={<More />} /><Route path="/business" element={<BusinessPage />} /><Route path="/shops" element={<ShopsPage />} /><Route path="/shops/:id" element={<ShopPage />} />
        <Route path="/staff" element={<StaffPage />} /><Route path="/sections" element={<SectionsPage />} /><Route path="/account" element={<AccountPage />} />
        <Route path="*" element={<Page title="Not found" hideTitle><StateCard icon="search" title="We couldn't find that page"><Button look="primary" onClick={() => nav('/')}>Go to Home</Button></StateCard></Page>} />
      </Routes>
      <ActionHost /><CountSender /><div aria-live="polite" className="pointer-events-none fixed inset-x-0 top-[max(8px,var(--safe-t))] z-[85] flex flex-col items-center gap-2 px-3">{fixes ? <JobBar /> : null}{sells ? <AskBar /> : null}</div>
    </div>
  );
}
/** Auto parts is off: an old link goes Home. */
const Parts = ({ children }: { children: React.ReactNode }) => (useBusiness().sells ? <>{children}</> : <Navigate to="/" replace />);
/** Mechanics is off: the same. */
const Garage = ({ children }: { children: React.ReactNode }) => (useBusiness().fixes ? <>{children}</> : <Navigate to="/" replace />);
function Managers({ children }: { children: React.ReactNode }) {
  const { isManager } = useBusiness(); const nav = useNavigate();
  return isManager ? <>{children}</> : <Page title="No access" hideTitle><NoAccess title="This page is for owners and managers" onBack={() => nav('/')} /></Page>;
}
