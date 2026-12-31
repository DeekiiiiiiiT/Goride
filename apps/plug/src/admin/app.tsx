import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { takeNext, wantsNewPassword } from './lib/auth';
import { MeProvider, useMeQuery, useSession } from './lib/session';
import { MoreTiles, Opening, Page, Wall } from './frame';
import { Button, Thing } from './ui/kit';
import { LoadFailed, State } from './ui/states';
import { Account } from './pages/account';
import { Invite, NewPassword, NoAccess, ResetPassword, SignIn } from './pages/auth';
import { Business } from './pages/business';
import { Businesses } from './pages/businesses';
import { CheckPhotos } from './pages/checkPhotos';
import { CheckShops } from './pages/checkShops';
import { Complaints } from './pages/complaints';
import { Health } from './pages/health';
import { Holds } from './pages/holds';
import { Log } from './pages/log';
import { Messages, OneMessage } from './pages/messages';
import { NotLinked } from './pages/notLinked';
import { Overview } from './pages/overview';
import { OneOrder, Orders } from './pages/orders';
import { OnePerson, People } from './pages/people';
import { SecondStep } from './pages/secondStep';
import { Settings } from './pages/settings';
import { Staff } from './pages/staff';
import { FindStock } from './pages/stock';
import { OneWanted, Wanted } from './pages/wanted';

/** New page: top. Back: where it was. */
function KeepScroll() {
  const loc = useLocation(); const type = useNavigationType(); const seen = useRef<Record<string, number>>({}); const path = useRef(loc.pathname);
  useEffect(() => { window.history.scrollRestoration = 'manual'; const on = () => { seen.current[loc.key] = window.scrollY; }; window.addEventListener('scroll', on, { passive: true }); return () => window.removeEventListener('scroll', on); }, [loc.key]);
  useLayoutEffect(() => { const moved = path.current !== loc.pathname; path.current = loc.pathname; if (!moved) { seen.current[loc.key] = window.scrollY; return; } window.scrollTo(0, type === 'POP' ? seen.current[loc.key] ?? 0 : 0); }, [loc.key, loc.pathname, type]);
  return null;
}
export function App() {
  const { session, ready, left, signOut } = useSession(); const q = useMeQuery(); const qc = useQueryClient(); const loc = useLocation(); const nav = useNavigate(); const [recovering, setRecovering] = useState(wantsNewPassword); const user = session?.user.id;
  useEffect(() => { if (!user) return; const next = takeNext(); if (next && next !== window.location.pathname.replace(/^\/admin/, '')) nav(next, { replace: true }); }, [user, nav]);
  useEffect(() => { const on = () => void qc.invalidateQueries({ queryKey: ['me'] }); window.addEventListener('plug-admin-joined', on); return () => window.removeEventListener('plug-admin-joined', on); }, [qc]);
  if (!ready) return <Opening />;
  if (!session) return (
    <Routes><Route path="/reset" element={<ResetPassword given={(loc.state as { email?: string } | null)?.email ?? ''} />} /><Route path="/invite" element={<Invite me={null} step={null} />} />
      {/* Signed out by choice: the next person starts at the first page. */}<Route path="*" element={left && loc.pathname !== '/' ? <Navigate to="/" replace /> : <SignIn next={loc.pathname + loc.search} />} /></Routes>
  );
  const me = q.data;
  if (!me) return q.isError ? <Wall title="Roam Plug Admin" picture={<Thing name="staff" />}><LoadFailed what="your account" error={q.error} retry={() => void q.refetch()} /><Button icon="logout" onClick={() => void signOut()}>Sign out</Button></Wall> : <Opening />;
  const step = <SecondStep me={me} />;
  // With a second step on the account, a new password needs it first.
  if (recovering) return !me.secondStep && session.user.factors?.some((f) => f.status === 'verified') ? step : <NewPassword onDone={() => setRecovering(false)} />;
  if (loc.pathname === '/invite') return <Invite me={me} step={step} />;
  if (!me.access) return <NoAccess email={me.email} />;
  if (!me.secondStep) return step;
  return (
    <MeProvider value={{ ...me, access: me.access }}><KeepScroll />
      <Routes>
        <Route path="/" element={<Overview />} /><Route path="/people" element={<People />} /><Route path="/people/:id" element={<OnePerson />} /><Route path="/messages" element={<Messages />} /><Route path="/messages/:id" element={<OneMessage />} /><Route path="/settings" element={<Settings />} /><Route path="/settings/:tab" element={<Settings />} /><Route path="/holds" element={<Holds />} /><Route path="/wanted" element={<Wanted />} /><Route path="/wanted/one" element={<OneWanted />} /><Route path="/health" element={<Health />} /><Route path="/reset" element={<Navigate to="/" replace />} />
        <Route path="/businesses" element={<Businesses />} /><Route path="/businesses/:id" element={<Business />} /><Route path="/businesses/:id/:tab" element={<Business />} />
        <Route path="/orders" element={<Orders />} /><Route path="/orders/:id" element={<OneOrder />} /><Route path="/complaints" element={<Complaints />} /><Route path="/complaints/:id" element={<Complaints />} />
        <Route path="/check/shops" element={<CheckShops />} /><Route path="/check/photos" element={<CheckPhotos />} />
        <Route path="/stock" element={<FindStock />} /><Route path="/not-linked" element={<NotLinked />} /><Route path="/log" element={<Log />} /><Route path="/staff" element={<Staff />} /><Route path="/account" element={<Account />} /><Route path="/more" element={<MoreTiles />} />
        <Route path="*" element={<Page title="Not found" back="/"><State thing="search" title="We couldn't find that page"><Button look="primary" onClick={() => nav('/')}>Go to the first page</Button></State></Page>} />
      </Routes>
    </MeProvider>
  );
}
