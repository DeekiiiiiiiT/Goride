/** Every feature: which packages hold it, its price as an extra, pause, take away (screens 5 to 8). Also Settings, Features. */
import React, { useState } from 'react';
import { toast } from 'sonner';
import { Button, CompanyAvatar, cx, EmptyState, ErrorState, FilterPills, Icon, SearchBox, useViewOnly, ViewOnlyProvider } from '../revamp/ui';
import { useIsPhone, usePhoneBar } from '../revamp/phoneBar';
import { CHARGED_BY, companies, dayWords, lidColours, shortName } from '../../plan/planLook';
import { listWords, namesOf } from '../../plan/featureRules';
import { useChange, usePlans, type Change, type ChargedBy, type CompaniesAnswer, type FeatureRow, type FeaturesAnswer, type Hit, type PackagesAnswer, type Read } from './packagesApi';
import { AMBER_BTN, BAD_MONEY, BoxesLoading, Choices, ConfirmPop, FeatureIcon, FeaturePills, Foot, fromMinor, IconBadge, MiniLid, MoneyField, PhoneFoot, Pop, Problem, SafeLine, SmallHead, StateChip, Switch, TextField, toMinor, useBusy } from './packagesUi';
import { whenWords } from './PackageEditor';

type Show = 'all' | 'paused' | 'taken';
export function FeaturesTab({ token, features, packages, open, onOpen, reload }: { token: string; features: Read<FeaturesAnswer>; packages: Read<PackagesAnswer>; open?: string; onOpen: (k: string | undefined) => void; reload: () => void }) {
  const phone = useIsPhone();
  const [q, setQ] = useState('');
  const [show, setShow] = useState<Show>('all');
  const all = features.data?.features;
  if (!all) return features.error ? <ErrorState title={features.error} onRetry={reload} /> : <BoxesLoading n={6} tall={150} />;
  const main = all.filter((f) => f.partOf === null);
  const some = (key: string, is: (f: FeatureRow) => boolean) => all.some((f) => (f.key === key || f.partOf === key) && is(f));
  const paused = main.filter((f) => some(f.key, (x) => x.paused)), taken = main.filter((f) => some(f.key, (x) => x.takenAway));
  const list = (show === 'paused' ? paused : show === 'taken' ? taken : main).filter((f) => all.some((x) => (x.key === f.key || x.partOf === f.key) && x.name.toLowerCase().includes(q.trim().toLowerCase())));
  const chosen = all.find((f) => f.key === open && f.partOf === null);
  const staff = (name: string) => packages.data?.packages.find((p) => p.name === name)?.staffOnly;
  const panel = chosen ? <FeaturePanel key={chosen.key} token={token} f={chosen} all={all} reading={features.loading} staff={(n) => !!staff(n)} onClose={() => onOpen(undefined)} reload={reload} /> : null;
  if (phone && panel) return panel;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <SearchBox value={q} onChange={setQ} placeholder="Search features" className="md:max-w-[320px]" />
        <FilterPills<Show> value={show} onChange={setShow} options={[{ id: 'all', label: 'All' }, { id: 'paused', label: 'Paused', count: paused.length }, { id: 'taken', label: 'Taken away', count: taken.length }]} />
      </div>
      {list.length === 0 ? <EmptyState icon="search" title="Nothing matches" action={<Button onClick={() => { setQ(''); setShow('all'); }}>Show all</Button>} /> : (
        <ul className="grid grid-cols-2 gap-3 md:gap-5 xl:grid-cols-3" aria-label="Features">
          {list.map((f) => {
            const needs = f.needs.filter((n) => n !== 'base');
            const chip = f.takenAway ? <StateChip is="taken" /> : f.paused ? <StateChip is="paused" /> : some(f.key, (x) => x.paused) ? <StateChip is="paused" word="Part paused" /> : null;
            return (
              <li key={f.key}>
                <button type="button" onClick={() => onOpen(f.key)} className="fa-card flex h-full min-h-[132px] w-full flex-col gap-2.5 p-3.5 text-left transition-transform duration-200 hover:-translate-y-0.5 md:min-h-[150px] md:p-5">
                  <span className="flex w-full items-start justify-between gap-2">
                    <FeatureIcon feature={f.key} size={44} />
                    {f.key === 'base' ? <Icon name="lock" className="text-[20px] text-[#64748b]" /> : phone ? null : chip ?? <Icon name="chevron_right" />}
                  </span>
                  <span className="fa-head text-[16px] font-bold leading-5 text-[#0f172a] md:text-[18px]">{shortName(f.key, f.name)}</span>
                  {phone ? chip : needs.length ? <span className="flex items-center gap-1.5 text-[13px] text-[#64748b]"><Icon name="link" className="text-[16px]" />{`Needs ${listWords(namesOf(all, needs))}`}</span> : null}
                  <span className="mt-auto flex flex-wrap items-center gap-2 text-[13px] font-semibold text-[#475569]">
                    <span className="flex gap-1" role="img" aria-label={f.packages.length ? `In ${listWords(f.packages)}` : 'In no package'}>
                      {f.packages.map((n) => <span key={n} title={n} className="h-3 w-3 rounded-full" style={{ background: lidColours(n, staff(n))[0] }} />)}
                    </span>
                    {companies(f.companies)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {panel}
    </div>
  );
}

/** What each feature stops while it is paused. Everything else about it keeps working. */
const WAITS: Record<string, { icon: string; words: string }[]> = {
  fuel: [{ icon: 'photo_camera', words: 'Photo reading' }, { icon: 'credit_card', words: 'Gas card updates' }, { icon: 'smartphone', words: 'New fills from drivers' }],
  tolls: [{ icon: 'photo_camera', words: 'Photo reading' }, { icon: 'toll', words: 'Automatic tag pull' }, { icon: 'smartphone', words: 'New receipts from drivers' }],
  maintenance: [{ icon: 'photo_camera', words: 'Reading service papers' }, { icon: 'smartphone', words: 'New requests from drivers' }],
  inventory: [{ icon: 'smartphone', words: 'Car kit checks from drivers' }],
  expenses: [{ icon: 'photo_camera', words: 'Photo reading' }, { icon: 'smartphone', words: 'New receipts from drivers' }],
  emailed_reports: [{ icon: 'mail', words: 'Reports by email' }],
  gas_card_updates: [{ icon: 'credit_card', words: 'Daily card updates' }],
  tracking: [{ icon: 'location_on', words: 'New tracker days' }],
  rental: [{ icon: 'photo_camera', words: 'Reading licences' }],
  bank_cards: [{ icon: 'photo_camera', words: 'Photo reading' }],
};
const KEEPS: Record<string, string[]> = { fuel: ['Staff typing in fills', 'Closing weeks', 'Paying drivers'], tolls: ['Staff typing in tolls', 'Closing weeks', 'Paying drivers'] };

function FeaturePanel({ token, f, all, reading, staff, onClose, reload }: { token: string; f: FeatureRow; all: FeatureRow[]; /** The list is being read again: what is on screen may be old, so nothing can be changed yet. */ reading: boolean; staff: (n: string) => boolean; onClose: () => void; reload: () => void }) {
  const phone = useIsPhone();
  const viewOnly = useViewOnly();
  const change = useChange(token);
  const who = usePlans<CompaniesAnswer>(token, f.companies ? 'companies' : null, { feature: f.key, limit: 12 });
  const { busy, error, fieldError, run } = useBusy();
  const [price, setPrice] = useState(fromMinor(f.priceMinor));
  const [by, setBy] = useState<ChargedBy>(f.chargedBy);
  const [bad, setBad] = useState<string | null>(null);
  const [pop, setPop] = useState<null | { kind: 'pause' | 'resume' | 'take' | 'back' | 'more'; f: FeatureRow }>(null);
  // Fresh figures arrive while the panel is open: what someone is typing, and any open pop-up, stays.
  const was = React.useRef(f);
  React.useEffect(() => {
    const old = was.current;
    was.current = f;
    if (old === f) return;
    setPrice((v) => (toMinor(v) === old.priceMinor ? fromMinor(f.priceMinor) : v));
    setBy((v) => (v === old.chargedBy ? f.chargedBy : v));
  }, [f]);
  const parts = all.filter((x) => x.partOf === f.key);
  const priced = f.key !== 'base';
  const dirty = priced && (toMinor(price) !== f.priceMinor || by !== f.chargedBy);
  const save = () => {
    const m = toMinor(price);
    if (m === undefined) return setBad(BAD_MONEY);
    void run(async () => {
      await change('feature_price', { feature: f.key, version: f.version, priceMinor: m, chargedBy: by });
      toast.success(`${f.name} is saved`);
      reload();
    });
  };
  const state = <StateChip is={f.takenAway ? 'taken' : f.paused ? 'paused' : 'on'} />;
  const why = f.takenAway ? { by: f.takenAwayBy, at: f.takenAwayAt, why: f.takenAwayWhy } : f.paused ? { by: f.pausedBy, at: f.pausedAt, why: f.pausedWhy } : null;
  const saveBtn = priced ? <Button change kind="primary" disabled={busy || reading || !dirty} onClick={save}>{busy ? 'Saving…' : 'Save'}</Button> : null;
  const act = f.key === 'base' ? null : (
    <>
      {f.takenAway ? <Button change icon="undo" disabled={reading} onClick={() => setPop({ kind: 'back', f })}>Bring back</Button> : (
        <>
          {f.paused ? <Button change icon="play_arrow" disabled={reading} onClick={() => setPop({ kind: 'resume', f })}>Resume</Button> : <Button change icon="pause" disabled={reading} onClick={() => setPop({ kind: 'pause', f })}>Pause</Button>}
          <Button change kind="danger" disabled={reading} onClick={() => setPop({ kind: 'take', f })}>Take away from everyone</Button>
        </>
      )}
    </>
  );
  usePhoneBar(phone ? { title: f.name, onBack: onClose } : null, [phone, f.name]);

  const body = (
    <div className="space-y-6">
      {why ? (
        <div className={cx('rounded-[16px] px-4 py-3 text-[15px]', f.takenAway ? 'bg-[#fff1f2] text-[#9f1239]' : 'bg-[#fffbeb] text-[#92400e]')}>
          <p className="font-bold">{why.why}</p>
          <p className="text-[13px]">{`${why.by}${why.at ? `, ${dayWords(why.at)}` : ''}`}</p>
          {f.takenAway && f.stillHave ? <p className="mt-1 text-[14px]">{`${companies(f.stillHave)} still ${f.stillHave === 1 ? 'has' : 'have'} it until their Monday.`}</p> : null}
        </div>
      ) : null}
      <section className={phone ? 'fa-card space-y-4 p-4' : 'space-y-4'}>
        {phone ? <div className="flex items-center gap-3"><FeatureIcon feature={f.key} size={56} />{state}</div> : null}
        <div><SmallHead>{f.packages.length ? 'In these packages' : 'In no package yet'}</SmallHead><div className="mt-2 flex flex-wrap gap-2">{f.packages.map((n) => <MiniLid key={n} name={n} staffOnly={staff(n)} className="!min-h-[36px] !px-3.5" />)}</div></div>
        <div>
          <SmallHead>{f.companies ? `${companies(f.companies)} ${f.companies === 1 ? 'uses' : 'use'} it` : 'No company uses it'}</SmallHead>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {who.data?.companies.map((c) => <span key={c.id} role="img" aria-label={c.name} title={c.name}><CompanyAvatar id={c.id} name={c.name} size={40} /></span>)}
            {who.data && who.data.count > who.data.companies.length ? <span className="text-[14px] font-semibold text-[#475569]">{`+${who.data.count - who.data.companies.length}`}</span> : null}
          </div>
        </div>
      </section>
      {priced ? (
        <fieldset disabled={viewOnly} className={cx('space-y-4', phone && 'fa-card p-4')}>
          <MoneyField label="Price as an extra, a month" value={price} onChange={(v) => { setPrice(v); setBad(null); }} error={bad ?? fieldError('priceMinor')} />
          <div>
            <p className="mb-2 text-[14px] font-semibold text-[#0f172a]">Charge by</p>
            <Choices<ChargedBy> label="Charge by" columns={phone ? 2 : 4} value={by} onChange={setBy} options={(Object.keys(CHARGED_BY) as ChargedBy[]).map((id) => ({ id, label: CHARGED_BY[id].label }))} />
          </div>
        </fieldset>
      ) : <p className="text-[15px]">Every package has Base, so it has no price of its own.</p>}
      {parts.length ? (
        <section className={phone ? 'fa-card p-4' : ''}>
          <SmallHead>{`Inside ${f.name}`}</SmallHead>
          <div className="mt-1 divide-y divide-[#e2e8f0]">
            {parts.map((x) => (
              <div key={x.key} className="flex items-center justify-between gap-3 py-1.5">
                <div><p className="text-[15px] font-semibold text-[#0f172a]">{x.name}</p>{x.takenAway ? <p className="text-[13px] font-semibold text-[#be123c]">Taken away from everyone</p> : <p className="text-[13px] text-[#64748b]">{x.words}</p>}</div>
                <Switch label={x.name} on={!x.takenAway} disabled={viewOnly || reading} onChange={(v) => setPop({ kind: v ? 'back' : 'take', f: x })} />
              </div>
            ))}
          </div>
        </section>
      ) : null}
      {f.cost ? <div className={phone ? 'fa-card p-4' : ''}><SmallHead>What it costs us</SmallHead><p className="mt-1 text-[15px]">{f.cost}</p></div> : null}
      <Problem say={error} />
      {phone && act ? <div className="flex flex-col gap-3 [&>button]:h-[52px]">{act}</div> : null}
    </div>
  );
  const pops = pop ? <FeaturePop pop={{ ...pop, f: all.find((x) => x.key === pop.f.key) ?? pop.f }} all={all} change={change} onClose={() => setPop(null)} onDone={(w) => { toast.success(w); setPop(null); reload(); }} /> : null;
  if (phone) return <div>{body}{!viewOnly && saveBtn ? <PhoneFoot>{saveBtn}</PhoneFoot> : null}{pops}</div>;
  return (
    <>
      <Pop side title={f.name} lead={<><FeatureIcon feature={f.key} size={56} />{null}</>} width={600} onClose={onClose} busy={busy} footer={viewOnly ? <Foot main={<Button onClick={onClose}>Close</Button>} /> : <Foot left={act} main={saveBtn} />}>
        <div>{state}</div>
        {body}
      </Pop>
      {pops}
    </>
  );
}

function FeaturePop({ pop, all, change, onClose, onDone }: { pop: { kind: 'pause' | 'resume' | 'take' | 'back' | 'more'; f: FeatureRow }; all: FeatureRow[]; change: Change; onClose: () => void; onDone: (w: string) => void }) {
  const { f, kind } = pop;
  const base = { feature: f.key, version: f.version };
  if (kind === 'pause') return <PausePop f={f} onClose={onClose} onYes={async (why) => { await change('feature_pause', { ...base, why }); onDone(`${f.name} is paused`); }} />;
  if (kind === 'take') return <TakePop f={f} all={all} change={change} onClose={onClose} onDone={() => onDone(`${f.name} is being taken away`)} />;
  return (
    <ConfirmPop title={kind === 'resume' ? `Resume ${f.name}?` : `Bring ${f.name} back?`} lead={<IconBadge icon={kind === 'resume' ? 'play_arrow' : 'undo'} tone="teal" />} yes={kind === 'resume' ? 'Resume' : 'Bring back'} no="Cancel" onClose={onClose}
      body={<p>{kind === 'resume' ? 'Everything that waited starts again, and what drivers sent is added.' : `It works again for every company whose plan has it.`}</p>}
      onYes={async () => { await change(kind === 'resume' ? 'feature_resume' : 'feature_bring_back', base); onDone(`${f.name} is ${kind === 'resume' ? 'on again' : 'back'}`); }} />
  );
}

function PausePop({ f, onClose, onYes }: { f: FeatureRow; onClose: () => void; onYes: (why: string) => Promise<void> }) {
  const { busy, error, run } = useBusy();
  const [why, setWhy] = useState('');
  const [bad, setBad] = useState<string | null>(null);
  const waits = WAITS[f.key] ?? [], keeps = KEEPS[f.key] ?? ['Everything staff do', 'Closing weeks', 'Paying drivers'];
  return (
    <Pop title={`Pause ${f.name}?`} lead={<IconBadge icon="pause" tone="amber" />} onClose={onClose} busy={busy}
      footer={<Foot other={<Button disabled={busy} onClick={onClose}>Cancel</Button>} main={<Button className={AMBER_BTN} disabled={busy} onClick={() => (why.trim() ? void run(() => onYes(why.trim())) : setBad('Say why, so the team knows.'))}>{busy ? 'Pausing…' : 'Pause now'}</Button>} />}>
      <div className="grid gap-4 sm:grid-cols-2">
        {waits.length ? <div className="rounded-[18px] bg-[#fffbeb] p-4"><SmallHead>Waits</SmallHead><ul className="mt-2 space-y-2">{waits.map((w) => <li key={w.words} className="flex items-center gap-2.5 text-[#0f172a]"><Icon name={w.icon} className="text-[20px] text-[#b45309]" />{w.words}</li>)}</ul></div> : null}
        <div className="rounded-[18px] bg-[#ecfdf5] p-4"><SmallHead>Keeps working</SmallHead><ul className="mt-2 space-y-2">{keeps.map((w) => <li key={w} className="flex items-center gap-2.5 text-[#0f172a]"><Icon name="check_circle" className="text-[20px] text-[#059669]" />{w}</li>)}</ul></div>
      </div>
      <p className="font-semibold text-[#0f172a]">{companies(f.companies)}</p>
      <TextField label="Why?" value={why} onChange={(v) => { setWhy(v); setBad(null); }} error={bad} />
      <Problem say={error} />
    </Pop>
  );
}

function TakePop({ f, all, change, onClose, onDone }: { f: FeatureRow; all: FeatureRow[]; change: Change; onClose: () => void; onDone: () => void }) {
  const look = useLook<{ companies: Hit[] }>(() => change('feature_take_away', { feature: f.key, version: f.version, why: 'Checking', preview: true }));
  const { busy, error, run } = useBusy();
  const [why, setWhy] = useState('');
  const [typed, setTyped] = useState('');
  const [bad, setBad] = useState<string | null>(null);
  const word = f.name.toUpperCase();
  const hits = look.data?.companies ?? [];
  const goes = new Map(hits.flatMap((h) => h.losses).filter((l) => l.key !== f.key && all.find((x) => x.key === l.key)?.partOf === null).map((l) => [l.key, l]));
  const ready = typed.trim().toUpperCase() === word;
  return (
    <Pop title={`Take ${f.name} away from everyone?`} phone="page" lead={<IconBadge icon="warning" tone="rose" />} onClose={onClose} busy={busy}
      footer={<Foot other={<Button disabled={busy} onClick={onClose}>{`Keep ${f.name}`}</Button>} main={<Button kind="dangerSolid" disabled={busy || !ready || !look.data} onClick={() => (why.trim() ? void run(async () => { await change('feature_take_away', { feature: f.key, version: f.version, why: why.trim() }); onDone(); }) : setBad('Say why.'))}>{busy ? 'Taking away…' : 'Take away'}</Button>} />}>
      {goes.size ? <div className="space-y-2"><SmallHead>{goes.size === 1 ? 'This goes with it' : 'These go with it'}</SmallHead><FeaturePills list={[...goes.values()]} /></div> : null}
      {look.error ? <Problem say={look.error} /> : !look.data ? <div className="fa-shimmer h-24 rounded-[18px]" aria-busy="true" aria-label="Loading" /> : hits.length === 0 ? <p className="font-semibold text-[#0f172a]">No company has it now.</p> : (
        <div>
          <SmallHead>{hits.length === 1 ? '1 company, when it is ready' : `${companies(hits.length)}, each when it is ready`}</SmallHead>
          <ul className="mt-2 max-h-[280px] divide-y divide-[#e2e8f0] overflow-y-auto rounded-[18px] border border-[#e2e8f0] bg-white">
            {hits.map((h) => <li key={h.organizationId} className="flex items-center gap-3 px-4 py-3"><CompanyAvatar id={h.organizationId} name={h.name} size={40} /><span className="min-w-0 flex-1 font-semibold text-[#0f172a]">{h.name}</span><span className="shrink-0 text-[14px] font-semibold text-[#0f172a]">{whenWords(h)}</span></li>)}
          </ul>
        </div>
      )}
      <SafeLine />
      <TextField label="Why?" value={why} onChange={(v) => { setWhy(v); setBad(null); }} error={bad} />
      <TextField label={`Type ${word} to confirm`} value={typed} onChange={setTyped} />
      <Problem say={error} />
    </Pop>
  );
}

/** Ask the server what a change would do, before anyone presses yes. */
export function useLook<T>(ask: () => Promise<T>, again = ''): { data: T | null; error: string | null } {
  const [s, set] = useState<{ data: T | null; error: string | null }>({ data: null, error: null });
  const fn = React.useRef(ask);
  fn.current = ask;
  React.useEffect(() => {
    let here = true;
    set({ data: null, error: null });
    fn.current().then((data) => here && set({ data, error: null }), (e: Error) => here && set({ data: null, error: e.message }));
    return () => { here = false; };
  }, [again]);
  return s;
}

/** Settings, Features: the same list, opened in place. */
export function SettingsFeatures({ token }: { token: string }) {
  const features = usePlans<FeaturesAnswer>(token, 'features'), packages = usePlans<PackagesAnswer>(token, 'packages');
  const [open, setOpen] = useState<string>();
  const viewOnly = useViewOnly();
  return (
    <ViewOnlyProvider value={viewOnly || features.data?.canChange === false}>
      <FeaturesTab token={token} features={features} packages={packages} open={open} onOpen={setOpen} reload={() => { features.reload(); packages.reload(); }} />
    </ViewOnlyProvider>
  );
}
