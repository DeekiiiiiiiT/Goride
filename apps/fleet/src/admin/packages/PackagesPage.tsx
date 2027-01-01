/** Roam Fleet Admin, Packages: the four tabs (screens 1, 4 and the page frame). */
import React, { useState } from 'react';
import { toast } from 'sonner';
import { Button, cx, EmptyState, ErrorState, Icon, useViewOnly, ViewOnlyProvider } from '../revamp/ui';
import { useIsPhone, usePhoneBar } from '../revamp/phoneBar';
import type { AdminRoute, PackagesTab } from '../revamp/adminRoute';
import { companies, FEATURE_ORDER, NO_PRICE, perCar } from '../../plan/planLook';
import { useChange, usePlans, type FeaturesAnswer, type PackageRow, type PackagesAnswer, type Read } from './packagesApi';
import { BoxesLoading, FeatureIcon, Foot, IconBadge, MiniLid, PhoneFoot, Pop, Problem, StateChip, Toolbox, useBusy } from './packagesUi';
import { PackageEditor } from './PackageEditor';
import { FeaturesTab } from './FeaturesTab';
import { CompaniesTab } from './CompaniesTab';
import { RequestsTab } from './RequestsTab';

export type Go = (r: AdminRoute, o?: { replace?: boolean }) => void;
const TABS: { id: PackagesTab; label: string }[] = [
  { id: 'packages', label: 'Packages' },
  { id: 'features', label: 'Features' },
  { id: 'companies', label: 'Companies' },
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
      ) : (
        <Tabs token={token} tab={tab} item={item} go={go} packages={packages} features={features} reload={reload} />
      )}
    </ViewOnlyProvider>
  );
}

function Tabs({ token, tab, item, go, packages, features, reload }: { token: string; tab: PackagesTab; item?: string; go: Go; packages: Read<PackagesAnswer>; features: Read<FeaturesAnswer>; reload: () => void }) {
  const phone = useIsPhone();
  const [action, setAction] = useState<React.ReactNode>(null); // the tab's own button in the top bar
  usePhoneBar(tab === 'features' && item ? null : { title: 'Packages', action }, [action, tab, item]);
  const asked = packages.data?.asked ?? 0;
  const bar = (
    <div role="tablist" aria-label="Packages" className={cx('flex items-center gap-1', phone ? 'overflow-x-auto px-4 py-2.5 [scrollbar-width:none]' : 'w-fit rounded-full border border-[#e2e8f0] bg-white p-1.5 shadow-sm')}>
      {TABS.map((t) => {
        const on = t.id === tab;
        return (
          <button key={t.id} type="button" role="tab" aria-selected={on} ref={(el) => { if (on && phone) el?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }} onClick={() => go({ page: 'packages', tab: t.id })}
            className={cx('inline-flex h-12 shrink-0 items-center gap-2 rounded-full px-3.5 text-[15px] font-semibold md:h-11 md:px-3.5 lg:px-5', on ? 'fa-harbour' : 'text-[#334155] hover:bg-[#f1f5f9]')}>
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
            {tab === 'packages' ? <Button change kind="primary" icon="add" onClick={() => go({ page: 'packages', tab: 'packages', item: 'new' })}>New package</Button> : action}
          </div>
          <div className="mb-6">{bar}</div>
        </>
      )}
      {tab === 'packages' ? <PackagesTab read={packages} names={new Map(features.data?.features.map((f) => [f.key, f.name]))} token={token} go={go} reload={reload} /> : null}
      {tab === 'features' ? <FeaturesTab token={token} features={features} packages={packages} open={item} onOpen={(k) => go({ page: 'packages', tab: 'features', item: k })} reload={reload} /> : null}
      {tab === 'companies' ? <CompaniesTab token={token} packages={packages} features={features} go={go} setAction={setAction} /> : null}
      {tab === 'requests' ? <RequestsTab token={token} features={features} packages={packages} go={go} reload={reload} /> : null}
    </div>
  );
}

function PackagesTab({ read, names, token, go, reload }: { read: Read<PackagesAnswer>; names: Map<string, string>; token: string; go: Go; reload: () => void }) {
  const phone = useIsPhone();
  const viewOnly = useViewOnly();
  const [starting, setStarting] = useState(false);
  const d = read.data;
  if (!d) return read.error ? <ErrorState title={read.error} onRetry={read.reload} /> : <BoxesLoading n={phone ? 3 : 6} />;
  const start = d.packages.find((p) => p.isStart);
  const live = d.packages.filter((p) => p.state !== 'retired').sort((a, b) => order(a) - order(b));
  const retired = d.packages.filter((p) => p.state === 'retired');
  const open = (p: PackageRow) => go({ page: 'packages', tab: 'packages', item: p.id });
  const startWords = (
    <>
      <span aria-hidden className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[#e0f2fe] text-[#0369a1]"><Icon name="door_front" /></span>
      <span className="text-[15px] text-[#334155]">New companies start on</span>
    </>
  );
  return (
    <div className="space-y-5">
      {phone ? (
        <button type="button" disabled={viewOnly} onClick={() => setStarting(true)} className="fa-card flex min-h-[60px] w-full items-center gap-2.5 px-3 text-left">
          {startWords}
          <span className="ml-auto text-[15px] font-bold text-[#0f172a]">{start?.name}</span>
          {viewOnly ? null : <Icon name="chevron_right" />}
        </button>
      ) : (
        <div className="fa-card flex items-center gap-3 px-5 py-3.5">
          {startWords}
          <span className="rounded-full bg-[#f1f5f9] px-3.5 py-1.5 text-[14px] font-bold text-[#0f172a]">{start?.name}</span>
          <Button change className="ml-auto" onClick={() => setStarting(true)}>Change</Button>
        </div>
      )}
      <ul className="grid gap-5 md:grid-cols-2 xl:grid-cols-3" aria-label="Packages">
        {live.map((p) => <li key={p.id}><PackageCard p={p} names={names} phone={phone} onOpen={() => open(p)} /></li>)}
        {phone || viewOnly ? null : (
          <li>
            <button type="button" onClick={() => go({ page: 'packages', tab: 'packages', item: 'new' })} className="flex h-full min-h-[300px] w-full flex-col items-center justify-center gap-4 rounded-[24px] border-2 border-dashed border-[#cbd5e1] bg-white/60 text-[18px] font-bold text-[#0f172a] transition-colors hover:border-[#0d9488] hover:bg-white">
              <span aria-hidden className="inline-flex h-16 w-16 items-center justify-center rounded-[18px] bg-[#ccfbf1] text-[#0f766e]"><Icon name="add" className="text-[30px]" /></span>
              New package
            </button>
          </li>
        )}
      </ul>
      {retired.length ? (
        <section className="space-y-3">
          <h2 className="text-[18px] font-bold text-[#0f172a]">Retired</h2>
          <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {retired.map((p) => (
              <li key={p.id}>
                <button type="button" aria-label={`Open ${p.name}`} onClick={() => open(p)} className="fa-card flex min-h-[64px] w-full items-center gap-3 px-4 text-left">
                  <MiniLid name={p.name} /><span className="text-[14px] text-[#475569]">{companies(p.companies)}</span><Icon name="chevron_right" className="ml-auto text-[20px]" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {phone && !viewOnly ? <PhoneFoot><Button kind="primary" icon="add" onClick={() => go({ page: 'packages', tab: 'packages', item: 'new' })}>New package</Button></PhoneFoot> : null}
      {starting ? <StartOn token={token} d={d} onClose={() => setStarting(false)} onDone={reload} /> : null}
    </div>
  );
}
/** Live first, staff's own after, drafts last; the smallest package first. */
const order = (p: PackageRow) => (p.state === 'draft' ? 2 : p.staffOnly ? 1 : 0) * 1000 + p.features.length;

function PackageCard({ p, names, phone, onOpen }: { p: PackageRow; names: Map<string, string>; phone: boolean; onOpen: () => void }) {
  const has = FEATURE_ORDER.filter((k) => p.features.includes(k));
  const chip = p.staffOnly ? <StateChip is="staff" /> : <StateChip is={p.state} />;
  if (phone) {
    return (
      <button type="button" aria-label={`Open ${p.name}`} onClick={onOpen} className="block w-full text-left">
        <Toolbox name={p.name} staffOnly={p.staffOnly} chip={chip}>
          <div className="space-y-3 p-4">
            <div className="flex items-center gap-2">
              {has.slice(0, 5).map((k) => <FeatureIcon key={k} feature={k} size={44} />)}
              {has.length > 5 ? <span className="rounded-[12px] bg-[#f1f5f9] px-3 py-2 text-[15px] font-bold text-[#334155]">+{has.length - 5}</span> : null}
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <span className="fa-head fa-nums text-[18px] font-bold text-[#0f172a]">{perCar(p.priceMinor)}</span>
              <span className="text-[14px] text-[#475569]">{companies(p.companies)}</span>
            </div>
          </div>
        </Toolbox>
      </button>
    );
  }
  return (
    <Toolbox name={p.name} staffOnly={p.staffOnly} chip={chip} className="flex h-full flex-col">
      <div className="flex flex-1 flex-col p-5">
        <div className="mb-5 grid grid-cols-5 gap-2.5">
          {has.map((k) => <span key={k} role="img" aria-label={names.get(k)} title={names.get(k)}><FeatureIcon feature={k} className="!h-12 !w-full" /></span>)}
          {Array.from({ length: FEATURE_ORDER.length - has.length }, (_, i) => <span key={i} aria-hidden className="pk-slot h-12" />)}
        </div>
        <div className="mt-auto flex items-center justify-between gap-3 border-t border-[#e2e8f0] pt-4">
          <div>
            <p className={cx('fa-head fa-nums text-[20px] font-bold', p.priceMinor === null ? 'text-[#475569]' : 'text-[#0f172a]')}>{perCar(p.priceMinor)}</p>
            <p className="text-[13px] text-[#64748b]">{companies(p.companies)}</p>
          </div>
          <Button aria-label={`Open ${p.name}`} onClick={onOpen}>Open</Button>
        </div>
      </div>
    </Toolbox>
  );
}

function StartOn({ token, d, onClose, onDone }: { token: string; d: PackagesAnswer; onClose: () => void; onDone: () => void }) {
  const change = useChange(token);
  const { busy, error, run } = useBusy();
  const list = d.packages.filter((p) => p.state === 'live').sort((a, b) => order(a) - order(b));
  const [pick, setPick] = useState(list.find((p) => p.isStart)?.id ?? list[0].id);
  const chosen = list.find((p) => p.id === pick) ?? list[0];
  const save = () => run(async () => {
    if (!chosen.isStart) await change('package_start', { packageId: chosen.id, version: chosen.version });
    toast.success(`New companies start on ${chosen.name}`);
    onDone();
    onClose();
  });
  return (
    <Pop title="New companies start on" lead={<IconBadge icon="door_front" tone="teal" />} onClose={onClose} busy={busy}
      footer={<Foot other={<Button onClick={onClose} disabled={busy}>Cancel</Button>} main={<Button kind="primary" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : `Use ${chosen.name}`}</Button>} />}>
      <div role="radiogroup" aria-label="Package" className="space-y-3">
        {list.map((p) => {
          const on = p.id === pick;
          return (
            <button key={p.id} type="button" role="radio" aria-checked={on} onClick={() => setPick(p.id)} className={cx('flex min-h-[72px] w-full items-center gap-4 rounded-[18px] border-2 bg-white px-4 text-left', on ? 'border-[#0d9488] bg-[#f0fdfa]' : 'border-[#e2e8f0]')}>
              <MiniLid name={p.name} staffOnly={p.staffOnly} big className="w-32 shrink-0 justify-center" />
              <span className="min-w-0 flex-1 text-[15px] font-semibold text-[#0f172a]">{p.staffOnly && p.priceMinor === null ? NO_PRICE : perCar(p.priceMinor)}</span>
              {p.staffOnly ? <span className="hidden sm:inline-flex"><StateChip is="staff" /></span> : null}
              <Icon name={on ? 'check_circle' : 'radio_button_unchecked'} fill={on} className={cx('text-[24px]', on ? 'text-[#0d9488]' : 'text-[#94a3b8]')} />
            </button>
          );
        })}
      </div>
      <Problem say={error} />
    </Pop>
  );
}
