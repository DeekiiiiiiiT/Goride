/** Roam Fleet Admin, Packages: the five tabs (screens 1, 4 and the page frame). */
import React, { useEffect, useRef, useState } from 'react';
import { Button, CompanyAvatar, cx, EmptyState, ErrorState, Icon, useViewOnly, ViewOnlyProvider } from '../revamp/ui';
import { useIsPhone, useNarrower, usePhoneBar } from '../revamp/phoneBar';
import type { AdminRoute, PackagesTab } from '../revamp/adminRoute';
import { companies, FEATURE_ORDER, jmd, packName, perVehicle, shortName } from '../../plan/planLook';
import { usePlans, type FeaturesAnswer, type PackageRow, type PackagesAnswer, type Read } from './packagesApi';
import { BoxesLoading, FeatureIcon, MiniLid, PhoneFoot, StateChip, Toolbox } from './packagesUi';
import { PackageEditor } from './PackageEditor';
import { newCustom } from './CustomPackage';
import { FeaturesTab } from './FeaturesTab';
import { CompaniesTab } from './CompaniesTab';
import { RequestsTab } from './RequestsTab';
import { BillsTab, OneBill } from './BillsTab';
import { SaleCard } from './SaleCard';

export type Go = (r: AdminRoute, o?: { replace?: boolean }) => void;
const TABS: { id: PackagesTab; label: string }[] = [
  { id: 'packages', label: 'Packages' },
  { id: 'features', label: 'Features' },
  { id: 'companies', label: 'Companies' },
  { id: 'bills', label: 'Bills' },
  { id: 'requests', label: 'Requests' },
];

export function PackagesPage({ token, tab, item, go }: { token: string; tab: PackagesTab; item?: string; go: Go }) {
  const packages = usePlans<PackagesAnswer>(token, 'packages');
  const features = usePlans<FeaturesAnswer>(token, 'features');
  const viewOnly = useViewOnly();
  const reload = () => {
    packages.reload();
    features.reload();
  };
  const open = tab === 'packages' && item;
  return (
    <ViewOnlyProvider value={viewOnly || packages.data?.canChange === false}>
      {open ? (
        <PackageEditor key={item} token={token} id={item} packages={packages} features={features} go={go} reload={reload} />
      ) : tab === 'bills' && item ? (
        <OneBill key={item} token={token} id={item} go={go} />
      ) : (
        <Tabs token={token} tab={tab} item={item} go={go} packages={packages} features={features} reload={reload} />
      )}
    </ViewOnlyProvider>
  );
}

function Tabs({ token, tab, item, go, packages, features, reload }: { token: string; tab: PackagesTab; item?: string; go: Go; packages: Read<PackagesAnswer>; features: Read<FeaturesAnswer>; reload: () => void }) {
  const phone = useIsPhone();
  const [action, setAction] = useState<React.ReactNode>(null); // the tab's own button in the top bar
  usePhoneBar(tab === 'features' && item ? null : { title: tab === 'bills' ? 'Bills' : 'Packages', action }, [action, tab, item]);
  const asked = packages.data?.asked ?? 0;
  const bar = (
    <div role="tablist" aria-label="Packages" className={cx('flex items-center gap-1', phone ? 'overflow-x-auto px-4 py-2.5 [scrollbar-width:none]' : 'w-fit rounded-full border border-[#e2e8f0] bg-white p-1.5 shadow-sm')}>
      {TABS.map((t) => {
        const on = t.id === tab;
        return (
          <button key={t.id} type="button" role="tab" aria-selected={on} ref={(el) => { if (on && phone) el?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }} onClick={() => go({ page: 'packages', tab: t.id })}
            className={cx('inline-flex h-12 shrink-0 items-center gap-2 rounded-full px-3.5 text-[15px] font-semibold md:h-11 md:px-2 lg:px-5', on ? 'fa-harbour' : 'text-[#334155] hover:bg-[#f1f5f9]')}>
            {t.label}
            {t.id === 'requests' && asked > 0 ? <span aria-label={`${asked} waiting`} className="fa-nums rounded-full bg-[#fef3c7] px-2 text-[13px] font-bold text-[#b45309]">{asked}</span> : null}
          </button>
        );
      })}
    </div>
  );
  return (
    <div>
      {phone ? (
        <div className="sticky top-16 z-20 -mx-4 -mt-4 mb-4 border-b border-[#e2e8f0] bg-white">{bar}</div>
      ) : (
        <>
          <div className="mb-5 flex min-h-[48px] items-center justify-between gap-4">
            <h1 className="text-[36px] font-extrabold leading-[44px] tracking-[-0.02em] text-[#0f172a]">Packages</h1>
            {action}
          </div>
          <div className="mb-6">{bar}</div>
        </>
      )}
      {tab === 'packages' ? <div className="mb-5 md:mb-8"><SaleCard token={token} go={go} reload={reload} /></div> : null}
      {tab === 'packages' ? <PackagesTab read={packages} names={new Map(features.data?.features.map((f) => [f.key, f.name]))} go={go} setAction={setAction} /> : null}
      {tab === 'features' ? <FeaturesTab token={token} features={features} packages={packages} open={item} onOpen={(k) => go({ page: 'packages', tab: 'features', item: k })} reload={reload} /> : null}
      {tab === 'companies' ? <CompaniesTab token={token} packages={packages} features={features} go={go} setAction={setAction} /> : null}
      {tab === 'bills' ? <BillsTab token={token} go={go} setAction={setAction} /> : null}
      {tab === 'requests' ? <RequestsTab token={token} features={features} packages={packages} go={go} reload={reload} /> : null}
    </div>
  );
}

type Group = { title: string; icon: string; ink: string; tint: string; has: (p: PackageRow) => boolean };
const GROUPS: Group[] = [
  { title: 'Rideshare', icon: 'directions_car', ink: '#0f766e', tint: '#ccfbf1', has: (p) => p.serviceLine === 'rideshare' },
  { title: 'Rental', icon: 'car_rental', ink: '#a21caf', tint: '#fae8ff', has: (p) => p.serviceLine === 'rental' },
  { title: 'Custom', icon: 'star', ink: '#1d4ed8', tint: '#dbeafe', has: (p) => p.level === 'custom' },
  { title: 'Staff', icon: 'lock', ink: '#334155', tint: '#f1f5f9', has: (p) => p.level === 'staff' },
];
export const groupOf = (p: PackageRow): Group => GROUPS.find((g) => g.has(p)) ?? GROUPS[0];
/** The service they were looking at, so Back from a package comes back to it. */
let looking = GROUPS[0].title;
export const keepGroup = (g: Group) => { looking = g.title; };

function PackagesTab({ read, names, go, setAction }: { read: Read<PackagesAnswer>; names: Map<string, string>; go: Go; setAction: (n: React.ReactNode) => void }) {
  const phone = useNarrower(1280); // beside the menu a tablet has a phone's width left, so it gets the same cards
  const small = useIsPhone();
  const [at, setAt] = useState(looking);
  const making = at === 'Custom' && !!read.data;
  const goNow = useRef(go); // go is made fresh on every draw
  useEffect(() => { goNow.current = go; });
  useEffect(() => {
    setAction(making && !small ? <Button change kind="primary" icon="add" onClick={() => goNow.current(newCustom())}>New custom package</Button> : null);
    return () => setAction(null);
  }, [making, small, setAction]);
  const d = read.data;
  if (!d) return read.error ? <ErrorState title={read.error} onRetry={read.reload} /> : <BoxesLoading n={3} />;
  const g = GROUPS.find((x) => x.title === at) ?? GROUPS[0];
  const list = d.packages.filter(g.has);
  const made = d.packages.filter((p) => p.level === 'custom' && p.state !== 'retired').length;
  return (
    <div className="space-y-5 md:space-y-8">
      <div role="tablist" aria-label="Service" className={phone ? 'grid grid-cols-4 gap-1 rounded-[16px] border border-[#e2e8f0] bg-white/80 p-1' : 'flex flex-wrap gap-4'}>
        {GROUPS.map((x) => {
          const on = x === g;
          return (
            <button key={x.title} type="button" role="tab" aria-selected={on} onClick={() => { keepGroup(x); setAt(x.title); }}
              className={cx('inline-flex items-center border-2 font-semibold', on ? 'border-[#0d9488] bg-white text-[#0f172a]' : 'text-[#334155]', phone ? 'h-12 justify-center rounded-[12px] text-[14px]' : 'h-[60px] gap-3 rounded-[18px] pl-3 pr-5 text-[16px] shadow-sm', !on && (phone ? 'border-transparent' : 'border-[#e2e8f0] bg-white/70 hover:bg-white'))}>
              {phone ? null : <span aria-hidden className="inline-flex h-10 w-10 items-center justify-center rounded-[12px]" style={{ background: x.tint, color: x.ink }}><Icon name={x.icon} className="text-[22px]" /></span>}
              {x.title}
              {x.title === 'Custom' && made && !phone ? <span className="fa-nums rounded-full bg-[#dbeafe] px-2.5 text-[13px] font-bold text-[#1d4ed8]">{made}</span> : null}
            </button>
          );
        })}
      </div>
      <section aria-label={g.title}>
        {list.length ? (
          <ul className={cx('grid gap-5 xl:gap-6', g.title === 'Custom' ? 'xl:grid-cols-2' : 'xl:grid-cols-3')}>
            {list.map((p) => {
              const open = () => go({ page: 'packages', tab: 'packages', item: p.id });
              return <li key={p.id} className={cx('min-w-0', p.level === 'standard' && 'xl:-mt-2 xl:pb-2')}>{p.level === 'custom' ? <CustomCard p={p} names={names} phone={phone} onOpen={open} /> : <PackageCard p={p} names={names} phone={phone} onOpen={open} />}</li>;
            })}
          </ul>
        ) : <EmptyState icon={g.icon} title={g.title === 'Custom' ? 'No custom packages yet' : 'No packages here'} />}
      </section>
      {making && small ? <><div className="h-20" /><PhoneFoot><Button change kind="primary" icon="add" onClick={() => go(newCustom())}>New custom package</Button></PhoneFoot></> : null}
    </div>
  );
}
const packPrice = (p: PackageRow) => (p.charged === 'flat' && p.priceMinor !== null ? `${jmd(p.priceMinor)} a month` : perVehicle(p.priceMinor));
const smallest = (p: PackageRow) => (p.minChargeMinor ? `Smallest bill ${jmd(p.minChargeMinor)}` : '');
const Price = ({ p, className }: { p: PackageRow; className: string }) => <p className={cx('fa-head fa-nums font-bold', className, p.priceMinor === null ? 'text-[#475569]' : 'text-[#0f172a]')}>{packPrice(p)}</p>;
function PackageCard({ p, names, phone, onOpen }: { p: PackageRow; names: Map<string, string>; phone: boolean; onOpen: () => void }) {
  const has = FEATURE_ORDER.filter((k) => p.features.includes(k));
  const name = packName(p), staff = p.level === 'staff', gone = p.state === 'retired';
  const chip = staff ? <StateChip is="staff" /> : <StateChip is={p.state} />;
  const best = p.level === 'standard' && !gone ? <StateChip is="best" /> : null;
  if (phone) {
    return (
      <button type="button" aria-label={`Open ${name}`} onClick={onOpen} className="block w-full text-left">
        <Toolbox name={name} words={p.name} staffOnly={staff} beside={best} chip={chip} className={gone ? 'saturate-50' : ''}>
          <div className="space-y-3 p-4">
            <div className="flex items-center gap-2">
              {has.slice(0, 5).map((k) => <FeatureIcon key={k} feature={k} size={40} />)}
              {Array.from({ length: Math.max(0, 5 - has.length) }, (_, i) => <span key={i} aria-hidden className="pk-slot h-10 w-10" />)}
              {has.length > 5 ? <span className="inline-flex h-10 items-center rounded-[12px] bg-[#f1f5f9] px-2.5 text-[15px] font-bold text-[#334155]">+{has.length - 5}</span> : null}
            </div>
            <div className="flex items-center gap-2">
              <Price p={p} className="text-[20px]" />
              <span className="ml-auto text-[14px] text-[#475569]">{companies(p.companies)}</span>
              <Icon name="chevron_right" />
            </div>
          </div>
        </Toolbox>
      </button>
    );
  }
  const slots = Math.max(10, Math.ceil(has.length / 5) * 5) - has.length;
  return (
    <Toolbox name={name} words={p.name} staffOnly={staff} chip={best} className={cx('flex h-full flex-col', best && 'xl:!border-[#5eead4] xl:!shadow-[0_24px_48px_-16px_rgba(13,148,136,0.35)]', gone && 'saturate-50')}>
      <div className="flex flex-1 flex-col gap-5 p-6">
        <div>{chip}</div>
        <div className="grid grid-cols-5 gap-2.5 rounded-[18px] border border-[#e2e8f0] bg-[#f8fafc] p-3.5">
          {has.map((k) => <span key={k} role="img" aria-label={names.get(k)} title={names.get(k)}><FeatureIcon feature={k} className="!h-11 !w-full" /></span>)}
          {Array.from({ length: slots }, (_, i) => <span key={i} aria-hidden className="pk-slot h-11" />)}
        </div>
        <div className="mt-auto">
          <Price p={p} className="text-[24px] leading-9 min-[1400px]:text-[28px]" />
          <p className="mt-1 flex justify-between gap-3 text-[14px] text-[#475569]"><span>{smallest(p)}</span><span>{companies(p.companies)}</span></p>
        </div>
        <Button aria-label={`Open ${name}`} onClick={onOpen} className="w-full">Open</Button>
      </div>
    </Toolbox>
  );
}
/** A package made for one company: who it is for comes first. */
function CustomCard({ p, names, phone, onOpen }: { p: PackageRow; names: Map<string, string>; phone: boolean; onOpen: () => void }) {
  const company = p.forCompany ?? p.name;
  const head = (
    <span className="flex items-center gap-3">
      <CompanyAvatar id={p.forOrg ?? p.id} name={company} size={phone ? 40 : 48} />
      <span className="min-w-0 flex-1 text-[17px] font-bold text-[#0f172a] md:text-[20px]">{company}</span>
      <StateChip is={p.state} />
    </span>
  );
  if (phone) {
    return (
      <button type="button" aria-label={`Open ${p.name}`} onClick={onOpen} className="fa-card block w-full space-y-3 p-4 text-left">
        {head}
        <MiniLid name={p.name} custom wide />
        <span className="flex items-center justify-between gap-3"><Price p={p} className="text-[20px]" /><Icon name="chevron_right" /></span>
      </button>
    );
  }
  return (
    <div className="fa-card flex h-full flex-col gap-5 !rounded-[24px] p-7">
      {head}
      <MiniLid name={p.name} custom wide />
      <div><Price p={p} className="text-[28px] leading-9" />{p.minChargeMinor ? <p className="text-[15px] text-[#475569]">{smallest(p)}</p> : null}</div>
      <ul className="grid grid-cols-4 gap-x-2 gap-y-4 lg:grid-cols-5">
        {FEATURE_ORDER.filter((k) => p.features.includes(k)).map((k) => <li key={k} className="flex flex-col items-center gap-1.5 text-center text-[13px] text-[#334155]"><FeatureIcon feature={k} size={48} />{shortName(k, names.get(k) ?? k)}</li>)}
      </ul>
      <Button aria-label={`Open ${p.name}`} onClick={onOpen} className="mt-auto w-full">Open</Button>
    </div>
  );
}
