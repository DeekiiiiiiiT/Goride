/** One package: fill the toolbox, set its words and price (screens 2 to 6, 21 and their phone versions). */
import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Button, CompanyAvatar, cx, EmptyState, ErrorState, Icon, inputCls, useViewOnly } from '../revamp/ui';
import { useIsPhone, usePhoneBar } from '../revamp/phoneBar';
import { setLeaveGuard } from '../revamp/adminRoute';
import { companies, dayWords, jmd, many, NO_PRICE, shortName } from '../../plan/planLook';
import { addFeature, listWords, mainOnly, removeFeature } from '../../plan/featureRules';
import { useChange, usePlans, waitsForWeeks, type CompaniesAnswer, type FeatureRow, type FeaturesAnswer, type Hit, type PackageRow, type PackagesAnswer, type Read } from './packagesApi';
import { BAD_MONEY, BoxesLoading, ConfirmPop, FeatureIcon, FeaturePill, Foot, fromMinor, IconBadge, InfoTip, Labelled, MiniLid, MoneyField, NumberField, PhoneFoot, Pop, Problem, SmallHead, StateChip, Switch, TextField, toCount, toMinor, Toolbox, useBusy } from './packagesUi';
import type { Go } from './PackagesPage';

type Form = { name: string; words: string; price: string; min: string; reads: string; features: string[] };
const formOf = (p: PackageRow | null): Form => ({ name: p?.name ?? '', words: p?.words ?? '', price: fromMinor(p?.priceMinor), min: fromMinor(p?.minChargeMinor), reads: p?.readsPerDriver == null ? '' : String(p.readsPerDriver), features: p?.features ?? ['base'] });
const same = (a: Form, b: Form) => JSON.stringify({ ...a, features: [...a.features].sort() }) === JSON.stringify({ ...b, features: [...b.features].sort() });
const sent = (f: Form) => ({ name: f.name.trim(), words: f.words.trim(), priceMinor: toMinor(f.price), minChargeMinor: toMinor(f.min), readsPerDriver: toCount(f.reads), features: f.features });

/** What is half typed, by package and version. Turning a phone swaps the page frame, which starts this screen again. */
let draft: { of: string; form: Form } | null = null;

export function PackageEditor({ token, id, packages, features, go, reload }: { token: string; id: string; packages: Read<PackagesAnswer>; features: Read<FeaturesAnswer>; go: Go; reload: () => void }) {
  const back = () => go({ page: 'packages', tab: 'packages' });
  const p = id === 'new' ? null : packages.data?.packages.find((x) => x.id === id);
  const waiting = !packages.data || !features.data;
  usePhoneBar(waiting || p === undefined ? { title: 'Package', onBack: back } : null, [waiting, p === undefined]);
  if (!packages.data || !features.data) {
    const say = packages.error ?? features.error;
    return say ? <ErrorState title={say} onRetry={reload} /> : <BoxesLoading n={2} tall={420} />;
  }
  if (p === undefined && packages.loading) return <BoxesLoading n={2} tall={420} />;
  if (p === undefined) return <EmptyState icon="home_repair_service" title="That package isn’t here any more" action={<Button onClick={back}>Back to Packages</Button>} />;
  return <Editor key={`${id}:${p?.version ?? 0}`} token={token} p={p} all={features.data.features} normalReads={packages.data.normalReads} go={go} reload={reload} />;
}

function Editor({ token, p, all, normalReads, go, reload }: { token: string; p: PackageRow | null; all: FeatureRow[]; normalReads: number; go: Go; reload: () => void }) {
  const phone = useIsPhone();
  const viewOnly = useViewOnly() || p?.state === 'retired';
  const change = useChange(token);
  const first = useMemo(() => formOf(p), [p]);
  const of = `${p?.id ?? 'new'}:${p?.version ?? 0}`;
  const [form, setForm] = useState(() => (draft?.of === of ? draft.form : first));
  const [opened, setOpened] = useState<string | null>(null);
  const [side, setSide] = useState<'tools' | 'price'>('tools');
  const [pop, setPop] = useState<null | 'more' | 'retire' | 'delete' | { hits: Hit[] } | { leave: () => void }>(null);
  const [said, setSaid] = useState<Record<string, string>>({});
  const [news, setNews] = useState('');
  const { busy, error, fieldError, code, run, clear } = useBusy();
  const dirty = !same(form, first);
  const title = form.name.trim() || (p ? p.name : 'New package');
  const back = () => go({ page: 'packages', tab: 'packages' });
  const put = (x: Partial<Form>) => { setForm((f) => ({ ...f, ...x })); setSaid({}); clear(); };
  const live = p?.state === 'live';
  const isNew = p === null;

  useEffect(() => {
    draft = dirty && !viewOnly ? { of, form } : null;
  }, [of, form, dirty, viewOnly]);
  useEffect(() => {
    if (!dirty || viewOnly) return;
    setLeaveGuard((leave) => setPop({ leave: () => { draft = null; leave(); } }));
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => {
      setLeaveGuard(null);
      window.removeEventListener('beforeunload', warn);
    };
  }, [dirty, viewOnly]);

  const main = all.filter((f) => f.partOf === null);
  const inside = main.filter((f) => form.features.includes(f.key));
  const outside = main.filter((f) => !form.features.includes(f.key));
  const say = (verb: string, before: string[], after: string[], key: string) => {
    const moved = mainOnly(all, verb === 'Added' ? after.filter((k) => !before.includes(k)) : before.filter((k) => !after.includes(k)));
    const other = moved.filter((k) => k !== key).map((k) => all.find((f) => f.key === k)?.name ?? k);
    const name = all.find((f) => f.key === key)?.name;
    setNews(other.length ? `${name} ${verb === 'Added' ? 'comes with' : 'takes out'} ${listWords(other)}` : '');
  };
  const add = (key: string) => { const next = addFeature(all, form.features, key); say('Added', form.features, next, key); put({ features: next }); };
  const take = (key: string) => { const next = removeFeature(all, form.features, key); say('Removed', form.features, next, key); put({ features: next }); if (!next.includes(opened ?? '')) setOpened(null); };

  const check = (): boolean => {
    const s = sent(form);
    const bad: Record<string, string> = {};
    if (!s.name) bad.name = 'Give it a name.';
    if (s.priceMinor === undefined) bad.priceMinor = BAD_MONEY;
    if (s.minChargeMinor === undefined) bad.minChargeMinor = BAD_MONEY;
    setSaid(bad);
    if (Object.keys(bad).length) setSide('price');
    return !Object.keys(bad).length;
  };
  const base = () => ({ ...sent(form), ...(p ? { packageId: p.id, version: p.version } : {}) });
  const done = (word: string) => { toast.success(word); setLeaveGuard(null); reload(); };

  /** A live package is looked at first: who gains, who loses, and what the price does. */
  const save = () => {
    if (!check()) return;
    void run(async () => {
      if (live) {
        const look = await change<{ companies: Hit[] }>('package_save', { ...base(), preview: true });
        if (look.companies.length || sent(form).priceMinor !== p.priceMinor || sent(form).minChargeMinor !== p.minChargeMinor || moved(all, p.features, form.features).added.length || moved(all, p.features, form.features).removed.length) return setPop({ hits: look.companies });
      }
      const out = await change<{ packageId: string }>('package_save', base());
      done(`${title} is saved`);
      if (isNew) go({ page: 'packages', tab: 'packages', item: out.packageId }, { replace: true });
    });
  };
  const makeLive = () => {
    if (!check()) return;
    void run(async () => {
      let pack = p ? { packageId: p.id, version: p.version } : null;
      if (isNew || dirty) {
        const out = await change<{ packageId: string }>('package_save', base());
        pack = { packageId: out.packageId, version: (p?.version ?? 0) + 1 };
      }
      if (!pack) return;
      await change('package_live', isNew ? { packageId: pack.packageId } : pack);
      done(`${title} is live`);
      go({ page: 'packages', tab: 'packages', item: pack.packageId }, { replace: true });
    });
  };
  const copy = () => void run(async () => {
    const out = await change<{ packageId: string; name: string }>('package_copy', { packageId: p?.id });
    setPop(null);
    done(`${out.name} is ready to change`);
    go({ page: 'packages', tab: 'packages', item: out.packageId });
  });
  const canDelete = p?.state === 'draft' && !p.everUsed && !p.wasLive && !p.isStart && !p.staffOnly;
  const canRetire = live && !p?.staffOnly;
  const more = p && !viewOnlyAll(viewOnly, p) ? (
    <button type="button" aria-label="More" aria-haspopup="menu" aria-expanded={pop === 'more'} disabled={busy} onClick={() => setPop(pop === 'more' ? null : 'more')} className="inline-flex h-12 w-12 items-center justify-center rounded-[14px] border-[1.5px] border-[#cbd5e1] bg-white text-[#0f172a] hover:bg-[#f8fafc]">
      <Icon name="more_horiz" className="text-[24px]" />
    </button>
  ) : null;
  usePhoneBar({ title, onBack: back, action: more }, [title, busy, pop === 'more', viewOnly]);

  const chip = p ? p.staffOnly ? <StateChip is="staff" /> : <StateChip is={p.state} /> : <StateChip is="draft" word="New" />;
  const saveBtn = <Button change kind={live || viewOnly ? 'primary' : 'secondary'} disabled={busy || (!dirty && !isNew) || p?.state === 'retired'} onClick={save}>{busy ? 'One moment…' : 'Save'}</Button>;
  const liveBtn = !live && p?.state !== 'retired' ? <Button change kind="primary" icon="bolt" disabled={busy} onClick={makeLive}>Make live</Button> : null;

  const fuelDriver = ['fuel', 'tolls', 'driver_pay'].every((k) => form.features.includes(k));
  const openedFeature = all.find((f) => f.key === opened) ?? null;
  const insidePanel = openedFeature ? (
    <Inside feature={openedFeature} parts={all.filter((f) => f.partOf === openedFeature.key)} chosen={form.features} pack={title} readOnly={viewOnly} sheet={phone}
      onPart={(k, on) => put({ features: on ? [...form.features, k] : form.features.filter((x) => x !== k) })} onOut={() => take(openedFeature.key)} onClose={() => setOpened(null)} />
  ) : null;

  const tools = (
    <Toolbox name={title} staffOnly={p?.staffOnly} chip={<span className="hidden text-[14px] font-semibold text-white md:block">{many(inside.length, 'feature')}</span>}>
      <div className="p-4 md:p-6">
        <div className="grid grid-cols-3 gap-2.5 md:grid-cols-4 md:gap-4" aria-label="In this package" role="group">
          {inside.map((f) => (
            <button key={f.key} type="button" aria-expanded={opened === f.key} onClick={() => setOpened(opened === f.key ? null : f.key)}
              className={cx('pk-in flex min-h-[104px] flex-col justify-between gap-2 rounded-[18px] border-2 bg-white p-2.5 text-left transition-shadow hover:shadow-md md:min-h-[120px] md:p-3.5', opened === f.key ? 'border-[#0d9488] shadow-md' : 'border-[#e2e8f0]')}>
              <span className="flex w-full items-start justify-between">
                <FeatureIcon feature={f.key} size={40} />
                <Icon name={f.key === 'base' ? 'lock' : 'check_circle'} fill={f.key !== 'base'} className={cx('text-[20px]', f.key === 'base' ? 'text-[#64748b]' : 'text-[#059669]')} />
              </span>
              <span>
                <span className="block text-[14px] font-bold leading-[18px] text-[#0f172a] md:text-[15px]">{shortName(f.key, f.name)}</span>
                {f.key === 'base' ? <span className="text-[12px] text-[#64748b]">Always in</span> : null}
              </span>
            </button>
          ))}
        </div>
        {fuelDriver ? (
          <div className="mt-4 flex items-center gap-3">
            <span aria-hidden className="h-px flex-1 bg-[#cbd5e1]" />
            <span className="inline-flex min-h-[32px] items-center gap-2 rounded-full border border-[#cbd5e1] bg-[#f8fafc] px-3.5 text-[13px] font-semibold text-[#334155]"><Icon name="link" className="text-[18px]" />Fuel, Tolls and Driver pay go together</span>
            <span aria-hidden className="h-px flex-1 bg-[#cbd5e1]" />
          </div>
        ) : null}
        <p role="status" className={cx('flex items-center gap-2 text-[14px] font-semibold text-[#0f766e]', news && 'mt-4')}>{news ? <><Icon name="link" className="text-[18px]" />{news}</> : null}</p>
        {phone ? insidePanel : null}
        {outside.length ? (
          <div className="mt-5">
            <SmallHead>Not in this package</SmallHead>
            <div className="mt-3 grid grid-cols-3 gap-2.5 md:grid-cols-2 md:gap-3 lg:grid-cols-3">
              {outside.map((f) => (
                <button key={f.key} type="button" disabled={viewOnly || f.takenAway} aria-label={`Add ${f.name}`} onClick={() => add(f.key)}
                  className="flex min-h-[92px] flex-col items-center justify-center gap-1.5 rounded-[14px] border-[1.5px] border-dashed border-[#cbd5e1] bg-[#f8fafc] px-1.5 text-center text-[13px] font-semibold text-[#334155] transition-colors hover:border-[#0d9488] hover:bg-white disabled:opacity-60 md:min-h-[56px] md:flex-row md:justify-start md:gap-2.5 md:px-3 md:text-left md:text-[14px]">
                  <FeatureIcon feature={f.key} size={32} />
                  <span className="leading-[18px] md:flex-1">{shortName(f.key, f.name)}</span>
                  {f.takenAway ? <span className="text-[12px] text-[#be123c]">Taken away</span> : viewOnly ? null : <Icon name="add" className="text-[20px] text-[#0f766e]" />}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </Toolbox>
  );

  const fields = (
    <section className="fa-card space-y-5 p-5 md:p-6">
      <fieldset disabled={viewOnly} className="space-y-5">
        <TextField label="Name" max={40} value={form.name} onChange={(v) => put({ name: v })} error={said.name ?? fieldError('name')} />
        <Labelled label="What customers read">
          {(a) => <textarea {...a} rows={2} maxLength={160} value={form.words} onChange={(e) => put({ words: e.target.value })} className={inputCls} />}
        </Labelled>
        <MoneyField label="Price for each car, a month" value={form.price} onChange={(v) => put({ price: v })} error={said.priceMinor ?? fieldError('priceMinor')} />
        <MoneyField label="Smallest monthly charge" value={form.min} onChange={(v) => put({ min: v })} error={said.minChargeMinor ?? fieldError('minChargeMinor')} />
        <NumberField label="Photo reads for each driver, a month" value={form.reads} placeholder={`${normalReads.toLocaleString('en-US')}, the usual`} onChange={(v) => put({ reads: v })} />
      </fieldset>
      {p ? <OnIt token={token} p={p} go={go} /> : null}
    </section>
  );

  return (
    <div>
      {phone ? (
        <div className="mb-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            {chip}
            {liveBtn && dirty && !isNew ? saveBtn : null}
          </div>
          <div role="tablist" aria-label="Package" className="grid grid-cols-2 gap-1 rounded-full border border-[#e2e8f0] bg-white p-1">
            {(['tools', 'price'] as const).map((s) => (
              <button key={s} type="button" role="tab" aria-selected={side === s} onClick={() => setSide(s)} className={cx('h-12 rounded-full text-[15px] font-semibold', side === s ? 'fa-harbour' : 'text-[#334155]')}>{s === 'tools' ? 'Tools' : 'Price'}</button>
            ))}
          </div>
        </div>
      ) : (
        <header className="mb-6 flex flex-wrap items-center gap-4">
          <button type="button" aria-label="Back to Packages" onClick={back} className="inline-flex h-12 w-12 items-center justify-center rounded-full border border-[#cbd5e1] bg-white text-[#0f172a] hover:bg-[#f8fafc]"><Icon name="arrow_back" className="text-[22px]" /></button>
          <h1 className="min-w-0 truncate text-[36px] font-extrabold leading-[44px] tracking-[-0.02em] text-[#0f172a]">{title}</h1>
          {chip}
          <div className="relative ml-auto flex items-center gap-3">
            {more}
            {saveBtn}
            {liveBtn}
            {pop === 'more' ? (
              <MoreMenu onClose={() => setPop(null)}>
                <MoreRow icon="content_copy" onClick={copy}>Copy this package</MoreRow>
                {canRetire ? <MoreRow icon="inventory" danger onClick={() => setPop('retire')}>Retire this package</MoreRow> : null}
                {canDelete ? <MoreRow icon="delete" danger onClick={() => setPop('delete')}>Delete this draft</MoreRow> : null}
              </MoreMenu>
            ) : null}
          </div>
        </header>
      )}
      {error && pop === null ? (
        <div className="mb-5 space-y-3">
          <Problem say={error} />
          {code === 'changed' ? <Button icon="refresh" onClick={() => { setLeaveGuard(null); reload(); }}>See the newest version</Button> : null}
        </div>
      ) : null}
      {phone ? (side === 'tools' ? tools : fields) : (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(280px,1fr)]">
          <div className="space-y-6">{tools}{insidePanel}</div>
          {fields}
        </div>
      )}
      {phone && !viewOnly ? <PhoneFoot>{liveBtn ?? saveBtn}</PhoneFoot> : null}

      {phone && pop === 'more' ? (
        <Pop title={title} onClose={() => setPop(null)} busy={busy} footer={<Foot main={<Button onClick={() => setPop(null)}>Close</Button>} />}>
          <div className="space-y-2">
            <MoreRow icon="content_copy" onClick={copy}>Copy this package</MoreRow>
            {canRetire ? <MoreRow icon="inventory" danger onClick={() => setPop('retire')}>Retire this package</MoreRow> : null}
            {canDelete ? <MoreRow icon="delete" danger onClick={() => setPop('delete')}>Delete this draft</MoreRow> : null}
          </div>
          <Problem say={error} />
        </Pop>
      ) : null}
      {pop === 'retire' && p ? (
        <ConfirmPop title={`Retire ${p.name}?`} lead={<MiniLid name={p.name} />} danger yes="Retire" no="Keep it" onClose={() => setPop(null)}
          body={<p>{`No new company can join. ${p.companies ? `${companies(p.companies)} ${p.companies === 1 ? 'stays' : 'stay'} on it.` : 'No company is on it now.'}`}</p>}
          onYes={async () => { await change('package_retire', { packageId: p.id, version: p.version }); setPop(null); done(`${p.name} is retired`); back(); }} />
      ) : null}
      {pop === 'delete' && p ? (
        <ConfirmPop title={`Delete ${p.name}?`} lead={<IconBadge icon="delete" tone="rose" />} danger yes="Delete" no="Keep it" onClose={() => setPop(null)} body={<p>No company has used it. This can’t be undone.</p>}
          onYes={async () => { await change('package_delete', { packageId: p.id, version: p.version }); setPop(null); done(`${p.name} is deleted`); back(); }} />
      ) : null}
      {pop && typeof pop === 'object' && 'leave' in pop ? (
        <ConfirmPop title="Leave without saving?" lead={<IconBadge icon="edit_off" tone="amber" />} danger yes="Leave" no="Keep editing" onClose={() => setPop(null)} body={<p>{`What you changed on ${title} will be lost.`}</p>} onYes={() => { setLeaveGuard(null); pop.leave(); }} />
      ) : null}
      {pop && typeof pop === 'object' && 'hits' in pop && p ? (
        <CheckFirst p={p} all={all} form={form} hits={pop.hits} onClose={() => setPop(null)}
          onSave={async (more2) => { await change('package_save', { ...base(), ...more2 }); setPop(null); done(`${title} is saved`); }} />
      ) : null}
    </div>
  );
}
const viewOnlyAll = (viewOnly: boolean, p: PackageRow) => viewOnly && p.state !== 'retired';
const moved = (all: FeatureRow[], before: string[], after: string[]) => ({ added: after.filter((k) => !before.includes(k)).map((k) => all.find((f) => f.key === k)!).filter(Boolean), removed: before.filter((k) => !after.includes(k)).map((k) => all.find((f) => f.key === k)!).filter(Boolean) });

export function MoreMenu({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  return (
    <>
      <div className="fixed inset-0 z-30" onClick={onClose} />
      <div role="menu" className="pk-pop absolute right-0 top-14 z-40 w-72 rounded-[18px] border border-[#e2e8f0] bg-white p-2 shadow-xl">{children}</div>
    </>
  );
}
export function MoreRow({ icon, danger, onClick, children }: { icon: string; danger?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" role="menuitem" onClick={onClick} className={cx('flex min-h-[52px] w-full items-center gap-3 rounded-[14px] px-4 text-left text-[15px] font-semibold', danger ? 'text-[#be123c] hover:bg-[#fff1f2]' : 'text-[#0f172a] hover:bg-[#f1f5f9]')}>
      <Icon name={icon} className="text-[22px]" />
      {children}
    </button>
  );
}

/** The opened tile: its smaller parts, what it costs Roam, and the way out of the package. */
function Inside({ feature, parts, chosen, pack, readOnly, sheet, onPart, onOut, onClose }: { feature: FeatureRow; parts: FeatureRow[]; chosen: string[]; pack: string; readOnly: boolean; sheet: boolean; onPart: (k: string, on: boolean) => void; onOut: () => void; onClose: () => void }) {
  const rows = (
    <>
      {parts.map((x) => (
        <div key={x.key} className="flex items-center justify-between gap-4 border-t border-[#e2e8f0] py-1.5">
          <div>
            <p className="text-[15px] font-semibold text-[#0f172a]">{x.name}</p>
            <p className="text-[13px] text-[#64748b]">{x.words}</p>
          </div>
          <Switch label={x.name} on={chosen.includes(x.key)} disabled={readOnly || x.takenAway} onChange={(v) => onPart(x.key, v)} />
        </div>
      ))}
    </>
  );
  const cost = feature.cost ? <p className="flex items-center gap-2 text-[14px] text-[#475569]"><Icon name="paid" />{`Costs us: ${feature.cost}`}</p> : null;
  if (sheet) {
    return (
      <Pop title={feature.name} lead={<FeatureIcon feature={feature.key} size={52} />} onClose={onClose} footer={<Foot main={<Button kind="primary" onClick={onClose}>Done</Button>} />}>
        {feature.key === 'base' ? <p>Every package has Base.</p> : (
          <div className="flex items-center justify-between gap-4 rounded-[16px] bg-[#f8fafc] px-4 py-2">
            <span className="text-[15px] font-bold text-[#0f172a]">{`In ${pack}`}</span>
            <Switch label={`${feature.name} in ${pack}`} on disabled={readOnly} onChange={onOut} />
          </div>
        )}
        {parts.length ? <div><SmallHead>{`Inside ${feature.name}`}</SmallHead><div className="mt-2">{rows}</div></div> : null}
        {cost}
      </Pop>
    );
  }
  return (
    <section className="fa-card pk-in p-6" aria-label={`Inside ${feature.name}`}>
      <div className="mb-2 flex min-h-[48px] flex-wrap items-center gap-3">
        <FeatureIcon feature={feature.key} size={44} />
        <h2 className="text-[20px] font-bold text-[#0f172a]">{parts.length ? `Inside ${feature.name}` : feature.name}</h2>
        <InfoTip about={feature.name}>{feature.words}</InfoTip>
        {feature.key !== 'base' && !readOnly ? <Button kind="danger" size="sm" icon="remove" className="ml-auto" onClick={onOut}>Take out of package</Button> : null}
      </div>
      {cost}
      <div className="mt-3">{rows}</div>
    </section>
  );
}

function OnIt({ token, p, go }: { token: string; p: PackageRow; go: Go }) {
  const list = usePlans<CompaniesAnswer>(token, p.companies ? 'companies' : null, { packageId: p.id, limit: 6 });
  return (
    <div className="space-y-3 border-t border-[#e2e8f0] pt-5">
      <SmallHead>{p.companies === 0 ? 'No company is on this package' : `${companies(p.companies)} ${p.companies === 1 ? 'is' : 'are'} on this package`}</SmallHead>
      {list.data?.companies.slice(0, 5).map((c) => (
        <button key={c.id} type="button" onClick={() => go({ page: 'company', orgId: c.id, tab: 'plan' })} className="flex min-h-[56px] w-full items-center gap-3 rounded-[16px] border border-[#e2e8f0] bg-white px-3 text-left text-[15px] font-semibold text-[#0f172a] hover:bg-[#f8fafc]">
          <CompanyAvatar id={c.id} name={c.name} size={40} />
          <span className="min-w-0 flex-1 truncate">{c.name}</span>
          <Icon name="chevron_right" />
        </button>
      ))}
      {list.data && list.data.count > 5 ? <Button className="w-full" onClick={() => go({ page: 'packages', tab: 'companies' })}>See all {list.data.count}</Button> : null}
    </div>
  );
}

/** Screen 3: what saving a live package does to the companies on it. */
function CheckFirst({ p, all, form, hits, onSave, onClose }: { p: PackageRow; all: FeatureRow[]; form: Form; hits: Hit[]; onSave: (more: Record<string, unknown>) => Promise<void>; onClose: () => void }) {
  const phone = useIsPhone();
  const { busy, error, fieldError, run } = useBusy();
  const { added, removed } = moved(all, p.features, form.features);
  const s = sent(form);
  const newPrice = s.priceMinor ?? null, newMin = s.minChargeMinor ?? null;
  const priced = newPrice !== p.priceMinor || newMin !== p.minChargeMinor;
  const [also, setAlso] = useState(false);
  const months = useMemo(() => {
    const d = new Date();
    return [1, 2, 3, 4, 5, 6].map((i) => { const x = new Date(d.getFullYear(), d.getMonth() + i, 1); return { id: `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`, label: x.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) }; });
  }, []);
  const [month, setMonth] = useState(months[0].id);
  const swap = (what: string, was: number | null, now: number | null) => was === now ? null : (
    <p className="flex flex-wrap items-baseline gap-3"><span className="font-semibold text-[#0f172a]">{what}</span><s className="fa-nums text-[#64748b]">{was === null ? NO_PRICE : jmd(was)}</s><b className="fa-nums text-[20px] text-[#0f172a]">{now === null ? NO_PRICE : jmd(now)}</b></p>
  );
  const change = (h: Hit) => [h.gains?.length ? `Gains ${listWords(mainFirst(all, h.gains))}` : '', h.losses.length ? `${h.gains?.length ? 'loses' : 'Loses'} ${listWords(mainFirst(all, h.losses))}` : ''].filter(Boolean).join(', ') || 'Nothing changes for them';
  return (
    <Pop title="Check before saving" phone="page" lead={<IconBadge icon="balance" tone="teal" />} onClose={onClose} busy={busy} width={640}
      footer={<Foot other={<Button onClick={onClose} disabled={busy}>Go back</Button>} main={<Button kind="primary" disabled={busy} onClick={() => void run(() => onSave(also ? { alsoExisting: true, fromMonth: month } : {}))}>{busy ? 'Saving…' : 'Save changes'}</Button>} />}>
      {added.length || removed.length ? (
        <div className="grid gap-4 md:grid-cols-2">
          {added.length ? <div className="space-y-2.5 rounded-[18px] bg-[#ecfdf5] p-4"><div className="flex flex-wrap items-center gap-2"><SmallHead>Added</SmallHead><StateChip is="now" /></div><div className="flex flex-wrap gap-2">{added.map((f) => <FeaturePill key={f.key} feature={f.partOf ?? f.key} name={f.name} />)}</div></div> : null}
          {removed.length ? <div className="space-y-2.5 rounded-[18px] bg-[#fff1f2] p-4"><div className="flex flex-wrap items-center gap-2"><SmallHead>Removed</SmallHead><StateChip is="waiting" word="When each is ready" /></div><div className="flex flex-wrap gap-2">{removed.map((f) => <FeaturePill key={f.key} feature={f.partOf ?? f.key} name={f.name} />)}</div></div> : null}
        </div>
      ) : null}
      {hits.length && (added.length || removed.length) ? (
        <div>
          <SmallHead>{`${companies(hits.length)} ${hits.length === 1 ? 'changes' : 'change'}`}</SmallHead>
          <ul className="mt-2 divide-y divide-[#e2e8f0] rounded-[18px] border border-[#e2e8f0] bg-white">
            {hits.map((h) => (
              <li key={h.organizationId} className="flex items-center gap-3 px-4 py-3">
                <CompanyAvatar id={h.organizationId} name={h.name} size={40} />
                <div className="min-w-0 flex-1"><p className="font-semibold text-[#0f172a]">{h.name}</p><p className="text-[14px]">{change(h)}</p></div>
                <span className="shrink-0 text-right text-[14px] font-semibold text-[#0f172a]">{whenWords(h)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {priced ? (
        <div className="space-y-3 rounded-[18px] border border-[#e2e8f0] bg-white p-4">
          {swap('Price for each car', p.priceMinor, newPrice)}
          {swap('Smallest monthly charge', p.minChargeMinor, newMin)}
          {hits.length ? (
            <div className={cx('grid gap-3', phone ? '' : 'grid-cols-[1fr_auto] items-center')}>
              <label className="flex min-h-[48px] cursor-pointer items-center gap-3 font-semibold text-[#0f172a]">
                <input type="checkbox" checked={also} onChange={(e) => setAlso(e.target.checked)} className="h-6 w-6 shrink-0 accent-[#0d9488]" />
                {hits.length === 1 ? `Also change ${hits[0].name}` : `Also change the ${hits.length} companies already on it`}
              </label>
              <select aria-label="From which month" disabled={!also} value={month} onChange={(e) => setMonth(e.target.value)} className="h-[52px] rounded-[14px] border border-[#cbd5e1] bg-white px-4 text-[15px] font-semibold text-[#0f172a] disabled:text-[#94a3b8] md:h-12">
                {months.map((m) => <option key={m.id} value={m.id}>{`From ${m.label}`}</option>)}
              </select>
            </div>
          ) : null}
          {fieldError('fromMonth') ? <Problem say={fieldError('fromMonth')} /> : null}
        </div>
      ) : null}
      <Problem say={error} />
    </Pop>
  );
}
const mainFirst = (all: FeatureRow[], list: { key: string; name: string }[]) => { const mains = list.filter((l) => all.find((f) => f.key === l.key)?.partOf === null); return (mains.length ? mains : list).map((l) => l.name); };
/** "Starts now", "Mon 18 Jan", or "After 2 open weeks". */
export function whenWords(h: Hit): string {
  if (!h.dueOn) return 'Now';
  const open = h.waitsFor && waitsForWeeks(h.losses) ? h.waitsFor.openWeeks : 0;
  return open ? `After ${many(open, 'open week')}` : dayWords(h.dueOn);
}
