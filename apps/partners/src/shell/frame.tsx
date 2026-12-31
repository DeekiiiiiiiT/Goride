import type { ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useActions } from '../lib/actions';
import { useOnline, usePhone, useTitle } from '../lib/device';
import { initials } from '../lib/format';
import { useCanSell } from '../lib/offline';
import { useNewOrders } from '../lib/queries';
import { useBusiness } from '../lib/session';
import { Button, cx, Icon, Notice, RoundButton } from '../ui/kit';
import { Menu } from '../ui/overlay';
import { StockSearch } from '../ui/search';

export function RailLink({ to, icon, label, end, also }: { to: string; icon: string; label: string; end?: boolean; /** Pages without their own button that belong to this one. */ also?: string | string[] }) {
  const { pathname } = useLocation(); const under = !!also && [also].flat().some((p) => pathname.startsWith(p));
  return (
    <NavLink to={to} end={end} className={({ isActive }) => cx('flex min-h-[52px] w-full flex-col items-center justify-center gap-1 rounded-lg border-l-2 text-[11px] transition-colors', isActive || under ? 'border-primary bg-raised font-semibold text-primary' : 'border-transparent text-muted hover:bg-raised hover:text-primary')}>
      <Icon name={icon} size={22} />{label}
    </NavLink>
  );
}
export const BoltTile = ({ size = 40 }: { size?: number }) => <span className="accent-fill grid shrink-0 place-items-center rounded-xl shadow-[var(--app-shadow-glow)]" style={{ width: size, height: size }}><Icon name="bolt" size={size * 0.55} fill /></span>;

export function ShopPicker() {
  const { shop, openShops, pickShop } = useBusiness();
  if (!shop) return null;
  const face = <><Icon name="location_on" size={18} className="text-primary" /><span className="truncate">{shop.name}</span></>;
  if (openShops.length < 2) return <span className="chip min-w-0 md:!min-h-11 md:!rounded-xl md:!text-[14px]">{face}</span>;
  return <Menu label="Choose a shop" items={openShops.map((s) => ({ label: s.name, icon: s.id === shop.id ? 'check_circle' : 'location_on', onPick: () => pickShop(s.id) }))} trigger={<button type="button" aria-label={`Shop: ${shop.name}`} className="chip min-w-0 md:!min-h-11 md:!rounded-xl md:!text-[14px]">{face}<Icon name="expand_more" size={18} /></button>} />;
}
function BusinessButton({ phone }: { phone?: boolean }) {
  const { business } = useBusiness(); const { open } = useActions();
  return phone
    ? <button type="button" onClick={() => open({ do: 'businesses' })} aria-label={`Business: ${business.name}`} className="flex min-h-12 min-w-0 flex-1 items-center gap-2.5 text-left"><span className="tile grid h-9 w-9 shrink-0 place-items-center text-primary"><Icon name="storefront" /></span><span className="num truncate text-[17px] font-bold">{business.name}</span><Icon name="expand_more" size={18} className="text-muted" /></button>
    : <button type="button" onClick={() => open({ do: 'businesses' })} aria-label={`Business: ${business.name}`} className="chip min-w-0 !min-h-11 !rounded-xl !text-[14px] !text-ink"><span className="truncate">{business.name}</span><Icon name="expand_more" size={18} /></button>;
}

/** One banner at a time: offline, then the business's status. */
export function Banners() {
  const { business, isOwner, readOnly, sells } = useBusiness(); const online = useOnline(); const canSell = useCanSell();
  if (!online) return <Notice icon="wifi_off">You're offline.{canSell ? ' You can still sell.' : readOnly || !sells ? '' : ' Connect to sell.'}</Notice>;
  if (business.status === 'waiting') return <Notice look="cyan" icon="hourglass_top">Roam is checking your business. You can keep setting up.</Notice>;
  if (business.status === 'suspended') return <Notice look="out" icon="pause_circle"><p>Paused by Roam{business.statusReason ? `: ${business.statusReason.replace(/\.$/, '')}` : ''}. You can {sells ? 'view your stock' : 'look'}, but not change {sells ? 'it' : 'anything'}.</p>{isOwner ? <p className="mt-1 text-[13px] text-muted">You can still remove staff and change roles.</p> : null}</Notice>;
  return null;
}

function Avatar() {
  const { me } = useBusiness();
  return <Link to="/account" aria-label="My account" title="My account" className="num grid h-12 w-12 shrink-0 place-items-center md:h-11 md:w-11 rounded-full border border-control bg-raised text-[13px] font-bold text-primary hover:border-primary">{initials(me.name)}</Link>;
}
const Dot = ({ n }: { n: number }) => <span aria-label={`${n} new`} className="num absolute -right-3 -top-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-warning px-1 text-[11px] font-bold leading-none text-canvas">{n > 9 ? '9+' : n}</span>;
const Tab = ({ to, icon, label, end, n }: { to: string; icon: string; label: string; end?: boolean; /** Waiting there. */ n?: number }) => (
  <NavLink to={to} end={end} className={({ isActive }) => cx('flex min-h-14 flex-col items-center justify-center gap-0.5 border-t-2 text-[11px]', isActive ? 'border-primary font-semibold text-primary' : 'border-transparent text-muted')}>{({ isActive }) => <><span className="relative"><Icon name={icon} size={24} fill={isActive} />{n ? <Dot n={n} /> : null}</span>{label}</>}</NavLink>
);
export function BottomBar() {
  const { open } = useActions(); const canSell = useCanSell(); const { sells, fixes } = useBusiness(); const fresh = useNewOrders().data?.new;
  if (!sells) return <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 grid auto-cols-fr grid-flow-col border-t border-line bg-canvas/95 px-2 pb-[var(--safe-b)] backdrop-blur-md"><Tab to="/" end icon="home" label="Home" />{fixes ? <><Tab to="/jobs" icon="assignment" label="Jobs" n={fresh} /><Tab to="/services" icon="handyman" label="Services" /></> : null}<Tab to="/more" icon="more_horiz" label="More" /></nav>;
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-canvas/95 px-2 pb-[var(--safe-b)] backdrop-blur-md">
      <Tab to="/" end icon="home" label="Home" />{fixes ? <Tab to="/jobs" icon="assignment" label="Jobs" n={fresh} /> : <Tab to="/stock" icon="inventory_2" label="Stock" />}
      <button type="button" disabled={!canSell} onClick={() => open({ do: 'sell' })} className="group relative flex min-h-14 flex-col items-center justify-end pb-1.5 text-[11px] font-semibold text-primary disabled:text-[var(--app-disabled-text)]">
        <span className="absolute -top-5 grid h-14 w-14 place-items-center rounded-full bg-primary text-on-primary shadow-[var(--app-shadow-glow)] group-disabled:bg-line group-disabled:text-[var(--app-disabled-text)] group-disabled:shadow-none"><Icon name="shopping_cart" size={26} /></span>Sell
      </button>
      {fixes ? <Tab to="/stock" icon="inventory_2" label="Stock" /> : <Tab to="/moves" icon="swap_horiz" label="Moves" />}<Tab to="/more" icon="more_horiz" label="More" />
    </nav>
  );
}

type PageProps = {
  title: string; children: ReactNode;
  /** Next to the title. */
  note?: ReactNode; actions?: ReactNode;
  /** Like note, and on a phone it sits under the title in the back bar. */ sub?: ReactNode;
  /** Set = an inner page: phone gets a back bar instead of the business bar and the tabs. */
  back?: { to: string; label: string; /** A round ✕ that leaves what's being done. */ close?: boolean; /** Always go to `to`, wherever they came from. */ straight?: boolean }; menu?: ReactNode;
  /** Phone: stuck to the bottom. Desktop: at the end of the page. */
  bottom?: ReactNode; /** Desktop: `bottom` stays in view, as a bar. */ bar?: boolean; hideTitle?: boolean; narrow?: boolean; banners?: boolean;
};
/** Going back returns to the page and scroll it came from; opened from a link, it goes to its parent. */
export function useBack(to: string) { const nav = useNavigate(); return () => (window.history.state?.idx > 0 ? nav(-1) : nav(to, { replace: true })); }

export function Page({ title, children, sub, note = sub, actions, back, menu, bottom, bar, hideTitle, narrow, banners = true }: PageProps) {
  const { sells, fixes } = useBusiness(); const phone = usePhone(); const nav = useNavigate(); const step = useBack(back?.to ?? '/'); const goBack = back?.straight ? () => nav(back.to, { replace: true }) : step;
  const leave = back?.close ? <RoundButton icon="close" label="Close" onClick={goBack} /> : null;
  useTitle(title);
  if (phone) {
    return (
      <div className={cx('min-h-dvh', !back && 'glow')}>
        <header className="sticky top-0 z-30 border-b border-line bg-canvas/95 pt-[var(--safe-t)] backdrop-blur-md">
          {back ? <div className="flex min-h-16 items-center gap-3 px-4 py-2">{leave ?? <RoundButton icon="arrow_back" label={`Back to ${back.label}`} onClick={goBack} />}<span className="min-w-0 flex-1"><h1 className="truncate !text-[18px]">{title}</h1>{sub ? <span className="block truncate text-[13px] leading-tight text-muted">{sub}</span> : null}</span>{menu}</div>
            : <><div className="flex items-center gap-3 px-4 pt-2"><BusinessButton phone /><Avatar /></div><div className="flex px-4 pb-2.5 pt-1"><ShopPicker /></div></>}
        </header>
        <main className={cx('flex flex-col gap-4 px-4 pt-4', bottom ? 'pb-32' : back ? 'pb-10' : 'pb-32')}>
          {banners ? <Banners /> : null}
          {!back && !hideTitle ? <div className="flex min-h-12 items-center gap-3"><h1>{title}</h1><span className="text-[13px] text-muted">{note}</span><span className="ml-auto flex gap-2">{actions}</span></div> : null}
          {children}
        </main>
        {bottom ? <div className="pb-safe fixed inset-x-0 bottom-0 z-30 flex gap-3 border-t border-line bg-canvas/95 px-4 pt-3 backdrop-blur-md *:flex-1">{bottom}</div> : back ? null : <BottomBar />}
      </div>
    );
  }
  return (
    <div className="glow min-h-dvh pl-[76px]">
      <aside className="fixed inset-y-0 left-0 z-40 flex w-[76px] flex-col items-center justify-between overflow-y-auto border-r border-line bg-canvas/95 px-2 pb-[max(16px,var(--safe-b))] pt-[max(16px,var(--safe-t))] no-bar">
        <div className="flex w-full flex-col items-center gap-4"><Link to="/" aria-label="Roam Plug Partners" className="grid h-11 w-11 place-items-center"><BoltTile /></Link><nav aria-label={sells ? 'Auto parts' : 'Mechanics'} className="flex w-full flex-col gap-2"><RailLink to="/" end icon="home" label="Home" also="/offline-sales" />{fixes ? <JobsLink /> : null}{fixes ? <RailLink to="/services" icon="handyman" label="Services" /> : null}{sells ? <><RailLink to="/stock" icon="deployed_code" label="Stock" also={['/labels', '/counts', '/prices', '/holds']} /><ReorderLink /><RailLink to="/moves" icon="swap_horiz" label="Moves" /><SalesLink /></> : null}<PlugLink />{sells ? <UploadsLink /> : null}</nav></div>
        <nav aria-label="Business" className="flex w-full flex-col gap-1 pt-4"><RailLink to="/business" icon="storefront" label="Business" also="/shops" /><StaffLink /><RailLink to="/sections" icon="grid_view" label="Sections" /><RailLink to="/account" icon="account_circle" label="Account" /></nav>
      </aside>
      <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-line bg-canvas/95 px-6 pb-3 pt-[max(12px,var(--safe-t))] backdrop-blur-md">
        <div className="flex min-w-0 max-w-[45%] items-center gap-3"><BusinessButton /><ShopPicker /></div>
        {sells ? <StockSearch className="mx-auto min-w-[200px] max-w-xl flex-1" /> : <span className="flex-1" />}<Avatar />
      </header>
      <main className={cx('mx-auto flex w-full flex-col gap-6 p-6', narrow ? 'max-w-[960px]' : 'max-w-[1368px]', bar && !!bottom && 'pb-28')}>
        {banners ? <Banners /> : null}
        {back && !leave ? <div><Button icon="arrow_back" onClick={goBack}>{back.label}</Button></div> : null}
        {hideTitle ? null : <div className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-2">{leave}<h1>{title}</h1><span className="text-[14px] text-muted">{note}</span><span className="ml-auto flex items-center gap-3">{actions}{menu}</span></div>}
        {children}
        {bottom ? <div className={bar ? 'fixed inset-x-0 bottom-0 left-[76px] z-30 flex items-center justify-between gap-3 border-t border-line bg-canvas/95 px-6 pb-[max(12px,var(--safe-b))] pt-3 backdrop-blur-md' : 'flex justify-end gap-3 border-t border-line pt-4'}>{bottom}</div> : null}
      </main>
    </div>
  );
}
function JobsLink() { const n = useNewOrders().data?.new; return <span className="relative"><RailLink to="/jobs" icon="assignment" label="Jobs" />{n ? <span className="pointer-events-none absolute right-5 top-2.5"><Dot n={n} /></span> : null}</span>; }
function ReorderLink() { return useBusiness().isManager ? <RailLink to="/reorder" icon="shopping_cart_checkout" label="Reorder" also="/suppliers" /> : null; }
function SalesLink() { return useBusiness().isManager ? <RailLink to="/sales" icon="bar_chart" label="Sales" /> : null; }
function PlugLink() { return useBusiness().isManager ? <RailLink to="/roam-plug" icon="travel_explore" label="Roam Plug" /> : null; }
function UploadsLink() { return useBusiness().isManager ? <RailLink to="/uploads" icon="upload" label="Uploads" /> : null; }
function StaffLink() { return useBusiness().isOwner ? <RailLink to="/staff" icon="group" label="Staff" /> : null; }

/** Full-screen steps (Join, Add item, Load a stock list). Phone: whole screen, sticky buttons. Desktop: a centred column. */
export function Steps({ title, onClose, bar, pills, wide, children, bottom, step, tip, framed }: { /** The steps for the top row on a computer; `bar` is for smaller screens. */ pills?: ReactNode; wide?: boolean; /** Desktop: keep the rail and top bar; this is the back button's name. */ framed?: string; title: string; onClose?: () => void; bar: ReactNode; children: ReactNode; bottom?: ReactNode; step?: string; tip?: ReactNode }) {
  useTitle(title); const phone = usePhone();
  if (framed && !phone) return (
    <Page title={title} hideTitle narrow>
      <div><Button icon="arrow_back" onClick={onClose}>{framed}</Button></div>{bar}
      <div className="flex items-center gap-2"><h1>{title}</h1>{tip}</div>{children}
      {bottom ? <div className="flex justify-end gap-3 border-t border-line pt-4">{bottom}</div> : null}
    </Page>
  );
  return (
    <div className="glow min-h-dvh">
      <div className="mx-auto flex min-h-dvh w-full max-w-[1440px] flex-col">
        <header className="flex items-center justify-between gap-6 px-4 pb-3 pt-[max(16px,var(--safe-t))] md:px-6">
          {phone && onClose ? <RoundButton icon="close" label="Close" onClick={onClose} /> : <span className="flex items-center gap-3 lg:w-[250px]"><BoltTile size={phone ? 36 : 40} /><span className="num text-[15px] font-bold md:text-[18px]">Roam Plug Partners</span></span>}
          {pills ? <div className="hidden lg:block">{pills}</div> : null}
          {step ? <span className="text-[13px] text-muted">{step}</span> : null}
          {phone ? null : <span className="flex justify-end lg:w-[250px]">{onClose ? <RoundButton icon="close" label="Close" onClick={onClose} /> : null}</span>}
        </header>
        <main className={cx('flex w-full flex-1 flex-col gap-5 px-4 pb-32 md:mx-auto md:flex-none md:gap-6 md:px-6 md:pb-6', !wide && 'md:max-w-[1040px]')}>{pills ? <div className="lg:hidden">{bar}</div> : bar}<div className="flex items-center gap-2 pt-1"><h1>{title}</h1>{tip}</div>{children}</main>
        {bottom ? <footer className={cx('flex gap-3 px-4', phone ? 'pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line bg-canvas/95 pt-3 backdrop-blur-md *:flex-1' : 'mx-auto w-full justify-end px-6 pb-8', !phone && !wide && 'max-w-[1040px]')}>{bottom}</footer> : null}
      </div>
    </div>
  );
}
