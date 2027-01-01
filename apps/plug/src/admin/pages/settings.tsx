import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useOnline, usePhone } from '../lib/device';
import { count, date } from '../lib/format';
import { useSettings, type AppRules, type Contact, type Section, type Settings as Data } from '../lib/queries';
import { useMe, useSave } from '../lib/session';
import { useSheet } from '../lib/url';
import { Page } from '../frame';
import { Button, cx, Icon, Problem, RoundButton, Segments, Switch, Tag, TextField, Thing, Tip, type ThingName } from '../ui/kit';
import { Sheet, useToast } from '../ui/overlay';
import { LoadFailed, Loading } from '../ui/states';

const TABS = [{ value: 'sections', label: 'Sections' }, { value: 'support', label: 'Support' }, { value: 'limits', label: 'Limits' }, { value: 'app', label: 'App' }] as const;
type Tab = (typeof TABS)[number]['value'];
const SECTION: Record<Section['name'], [ThingName, string, string]> = {
  add: ['shop', 'Add a place', "People can't add a place."], fuel: ['pump', 'Fuel', "People can't log fuel. Fills already waiting on a phone send when it's back on."], vehicle: ['car', 'Vehicle', "People can't open or change their vehicle, or log a service."],
  papers: ['paper', 'Papers', "People can't open or save their papers. Reminders already set still come."], parts: ['part', 'Parts', "People can't look for a part or ask a shop to hold one."], go: ['taxi', 'Go', "People can't see taxi routes and fares, or send one."], mechanics: ['wrench', 'Mechanics', "People can't look for a mechanic or send an order. Orders already sent go on to the end."],
};
export function Settings() {
  const phone = usePhone(); const nav = useNavigate(); const { tab: at } = useParams(); const tab: Tab = TABS.find((t) => t.value === at)?.value ?? 'sections'; const q = useSettings(); const { isOwner } = useMe(); const one = q.data?.contacts.length === 1;
  const foot = phone && isOwner && q.data && ((tab === 'support' && one) || tab === 'limits' || tab === 'app') ? <Button look="primary" type="submit" form={`form-${tab}`}>Save</Button> : null;
  return (
    <Page title="Settings" back={phone ? '/more' : undefined} foot={foot}>
      <Segments label="Settings" className="w-full md:w-fit" value={tab} options={[...TABS]} onChange={(v) => nav(v === 'sections' ? '/settings' : `/settings/${v}`, { replace: true })} />
      {q.isPending ? <Loading rows={6} /> : !q.data ? <LoadFailed what="the settings" error={q.error} retry={() => void q.refetch()} /> : tab === 'support' ? <div className="flex max-w-[640px] flex-col gap-6">{q.data.contacts.map((c) => <Support key={`${c.country}${c.whatsapp}${c.email}`} c={c} id={one ? 'form-support' : undefined} foot={!!foot} />)}</div> : tab === 'app' ? <AppVersion key={JSON.stringify(q.data.app)} a={q.data.app} foot={!!foot} /> : tab === 'limits' ? <Limits key={q.data.scans.most} s={q.data.scans} foot={!!foot} /> : <Sections rows={q.data.sections} />}
    </Page>
  );
}

function Sections({ rows }: { rows: Section[] }) {
  const phone = usePhone(); const { isOwner } = useMe(); const { sheet, open, close } = useSheet(); const toast = useToast(); const online = useOnline(); const off = rows.find((s) => `off:${s.name}` === sheet);
  const on = useSave<Section>((s, key) => api(`/explorer/plug-admin/settings/sections/${s.name}`, { method: 'PUT', key, body: { on: true } }), (_r, s) => toast(`${SECTION[s.name][1]} is on`));
  return <>
    <ul className={phone ? 'card px-4 py-1' : 'grid grid-cols-2 gap-4'}>{rows.map((s) => { const [thing, name] = SECTION[s.name]; return (
      <li key={s.name} data-testid={`section-${s.name}`} className={cx('flex min-h-[72px] items-center gap-4', phone ? 'border-t border-line py-2 first:border-0' : 'card p-5')}><Thing name={thing} /><span className="min-w-0 flex-1"><span className="block font-semibold">{name}</span>{s.on ? <span className="block text-[14px] text-muted">On</span> : <span className="mt-1 block"><Tag look="out">{s.since ? `Off since ${date(s.since)}` : 'Off'}</Tag></span>}</span>
        {isOwner ? <Switch label={name} on={s.on} onChange={(v) => { if (!online) toast("You're offline. Connect and try again.", true); else if (v) { if (!on.busy) void on.run(s); } else open(`off:${s.name}`); }} /> : null}</li>); })}</ul>
    {on.error ? <Problem>{on.error.message}</Problem> : null}{off && isOwner ? <TurnOff s={off} onClose={close} /> : null}</>;
}
function TurnOff({ s, onClose }: { s: Section; onClose: () => void }) {
  const [thing, name, stops] = SECTION[s.name]; const [why, setWhy] = useState(''); const [tried, setTried] = useState(false); const toast = useToast(); const online = useOnline(); const short = why.trim().length < 3;
  const save = useSave<void>((_a, key) => api(`/explorer/plug-admin/settings/sections/${s.name}`, { method: 'PUT', key, body: { on: false, reason: why.trim() } }), () => { onClose(); toast(`${name} is off`); });
  return <Sheet title={`Turn off ${name}?`} thing={thing} onClose={onClose} onSubmit={() => { setTried(true); if (!short && online) void save.run(); }} footer={<><Button onClick={onClose}>Keep it on</Button><Button look="stop" type="submit" busy={save.busy} disabled={!online}>Turn off</Button></>}>
    <p>{stops} They see “Paused for now”.</p><TextField label="Why?" value={why} maxLength={200} onChange={(e) => setWhy(e.target.value)} error={tried && short ? 'Type why' : null} autoComplete="off" />{save.error ? <Problem>{save.error.message}</Problem> : null}</Sheet>;
}

const digits = (s: string) => s.replace(/\D/g, '');
/** 8765550199, spaced the way that country's example is. */
function spaced(c: Contact): string { const d = c.whatsapp ?? ''; let i = 0; return d.length === digits(c.example).length ? c.example.replace(/\d/g, () => d[i++]) : d; }
/** The number as WhatsApp wants it, once it is a whole one. */
function waLink(c: Contact, v: string): string | null { const d = digits(v); const n = digits(c.example).length; return d.length === n ? `https://wa.me/${c.dialCode}${d}` : d.length === n + c.dialCode.length && d.startsWith(c.dialCode) ? `https://wa.me/${d}` : null; }
const Try = ({ href, label }: { href: string | null; label: string }) => (href ? <a href={href} target="_blank" rel="noopener noreferrer" aria-label={label} className="btn btn-secondary h-12 shrink-0">Try it</a> : <button type="button" disabled aria-label={label} className="btn btn-secondary h-12 shrink-0">Try it</button>);
function Support({ c, id, foot }: { c: Contact; id?: string; foot: boolean }) {
  const { isOwner } = useMe(); const [wa, setWa] = useState(spaced(c)); const [mail, setMail] = useState(c.email ?? ''); const toast = useToast(); const online = useOnline();
  const save = useSave<void>((_a, key) => api(`/explorer/plug-admin/settings/contacts/${c.country}`, { method: 'PUT', key, body: { whatsapp: wa.trim(), email: mail.trim() } }), () => toast('Saved'));
  const at = save.error?.code === 'whatsapp' ? 'wa' : /email/i.test(save.error?.message ?? '') ? 'mail' : null;
  return (
    <form id={id} noValidate aria-label={c.name} className="ticket" onSubmit={(e) => { e.preventDefault(); if (isOwner && online) void save.run(); }}>
      <header className="ticket-strip flex items-center gap-3 px-5 py-4 md:px-6"><Thing name="speech" size={40} /><h2 className="text-white">{c.name}</h2></header>
      <div className="flex flex-col gap-5 px-5 py-6 md:px-6">
        <div className="flex items-start gap-3"><TextField wrapClass="flex-1" label="WhatsApp" type="tel" inputMode="tel" autoComplete="off" readOnly={!isOwner} placeholder={isOwner ? c.example : 'None'} value={wa} onChange={(e) => { setWa(e.target.value); save.setError(null); }} error={at === 'wa' ? save.error!.message : null} /><span className="pt-[27px]"><Try label="Try WhatsApp" href={waLink(c, wa)} /></span></div>
        <div className="flex items-start gap-3"><TextField wrapClass="flex-1" label="Email" type="email" inputMode="email" autoCapitalize="none" autoComplete="off" readOnly={!isOwner} placeholder={isOwner ? '' : 'None'} value={mail} onChange={(e) => { setMail(e.target.value); save.setError(null); }} error={at === 'mail' ? save.error!.message : null} /><span className="pt-[27px]"><Try label="Try email" href={/^\S+@\S+\.\S+$/.test(mail.trim()) ? `mailto:${mail.trim()}` : null} /></span></div>
        {save.error && !at ? <Problem>{save.error.message}</Problem> : null}
        {isOwner ? <div className="flex items-center gap-3"><span className="flex items-center gap-1 text-[14px] text-muted">Empty hides the button<Tip label="About support">People see these under Support in Roam Plug. A change shows within 5 minutes.</Tip></span>{foot ? null : <Button look="primary" type="submit" className="ml-auto" busy={save.busy} disabled={!online}>Save</Button>}</div> : null}
      </div>
    </form>
  );
}

/** Who must update, and what the update panel says is new. The store itself says when there's a newer version. */
function AppVersion({ a, foot }: { a: AppRules; foot: boolean }) {
  const { isOwner } = useMe(); const toast = useToast(); const online = useOnline(); const num = (n: number | null) => (n ? String(n) : ''); const code = (v: string) => v.replace(/\D/g, '').slice(0, 6);
  const [oldest, setOldest] = useState(num(a.minBuild)); const [lines, setLines] = useState([0, 1, 2].map((i) => a.whatsNew[i] ?? '')); const [since, setSince] = useState(num(a.whatsNewBuild)); const [tried, setTried] = useState(false);
  const save = useSave<void>((_a, key) => api('/explorer/plug-admin/settings/app', { method: 'PUT', key, body: { minBuild: Number(oldest) || null, whatsNew: lines, whatsNewBuild: Number(since) || null } }), () => toast('Saved'));
  const missing = lines.some((l) => l.trim()) && !Number(since); const type = (put: () => void) => { put(); save.setError(null); };
  return (
    <form id="form-app" noValidate aria-label="App version" className="flex max-w-[640px] flex-col gap-6" onSubmit={(e) => { e.preventDefault(); setTried(true); if (isOwner && online && !missing) void save.run(); }}>
      <section className="ticket"><header className="ticket-strip flex items-center gap-3 px-5 py-4 md:px-6"><Thing name="stop" size={40} /><h2 className="text-white">Must update</h2></header>
        <div className="flex items-start gap-1 px-5 py-6 md:px-6"><TextField wrapClass="w-[200px]" label="Oldest version allowed" inputMode="numeric" autoComplete="off" readOnly={!isOwner} placeholder="Any version" value={oldest} onChange={(e) => type(() => setOldest(code(e.target.value)))} /><span className="pt-[39px]"><Tip label="About the oldest version">The version code in Google Play, like 8. Phones below it can't go on until they update. Empty: any version.</Tip></span></div></section>
      <section className="ticket"><header className="ticket-strip flex items-center gap-3 px-5 py-4 md:px-6"><Thing name="message" size={40} /><h2 className="text-white">What's new</h2></header>
        <div className="flex flex-col gap-4 px-5 py-6 md:px-6">{lines.map((l, i) => <TextField key={i} label={`Line ${i + 1}`} maxLength={40} autoComplete="off" readOnly={!isOwner} placeholder={isOwner ? '' : 'None'} value={l} onChange={(e) => type(() => setLines(lines.map((x, n) => (n === i ? e.target.value : x))))} />)}
          <div className="flex items-start gap-1"><TextField wrapClass="w-[200px]" label="New in version" inputMode="numeric" autoComplete="off" readOnly={!isOwner} placeholder={isOwner ? '' : 'None'} value={since} onChange={(e) => type(() => setSince(code(e.target.value)))} error={tried && missing ? 'Type the version these are new in' : null} /><span className="pt-[39px]"><Tip label="About new in version">Only phones older than this version see the lines.</Tip></span></div></div></section>
      {save.error ? <Problem>{save.error.message}</Problem> : null}
      {isOwner && !foot ? <Button look="primary" type="submit" className="self-end" busy={save.busy} disabled={!online}>Save</Button> : null}
    </form>
  );
}

const MOST = 100000;
function Limits({ s, foot }: { s: Data['scans']; foot: boolean }) {
  const { isOwner } = useMe(); const [text, setText] = useState(String(s.most)); const toast = useToast(); const online = useOnline(); const n = Number(text || 0); const part = s.most ? Math.min(1, s.used / s.most) : 1; const full = s.state === 'full'; const arc = Math.PI * 80;
  const save = useSave<void>((_a, key) => api('/explorer/plug-admin/settings/scans', { method: 'PUT', key, body: { most: n } }), () => toast('Saved')); const step = (by: number) => { setText(String(Math.min(MOST, Math.max(0, n + by)))); save.setError(null); };
  return (
    <form id="form-limits" noValidate aria-label="Paper scans a day" className="ticket max-w-[640px]" onSubmit={(e) => { e.preventDefault(); if (isOwner && online && text) void save.run(); }}>
      <header className="ticket-strip flex items-center gap-3 px-5 py-4 md:px-6"><Thing name="paper" size={40} /><h2 className="text-white">Paper scans a day</h2></header>
      <div className="flex flex-col items-center gap-6 px-5 py-6 md:px-6">
        <div className="relative w-full max-w-[280px]"><svg viewBox="0 0 200 112" aria-hidden="true" className="block w-full"><path d="M20 100 A80 80 0 0 1 180 100" fill="none" strokeWidth="18" strokeLinecap="round" className="stroke-line" />{part > 0 ? <path d="M20 100 A80 80 0 0 1 180 100" fill="none" strokeWidth="18" strokeLinecap="round" strokeDasharray={`${Math.max(1, arc * part)} ${arc * 2}`} className={full ? 'stroke-danger' : 'stroke-primary'} /> : null}</svg>
          <p className="absolute inset-x-0 bottom-0 text-center"><span className="num block text-[40px] font-extrabold leading-none">{count(s.used)}</span><span className="text-[14px] text-muted">of {count(s.most)} today</span></p></div>
        {isOwner ? <div className="flex items-center gap-3"><RoundButton icon="remove" label="50 fewer" disabled={n <= 0} onClick={() => step(-50)} /><input aria-label="Most scans a day" inputMode="numeric" autoComplete="off" value={text} onChange={(e) => { const v = e.target.value.replace(/\D/g, '').slice(0, 6); setText(Number(v) > MOST ? String(MOST) : v); save.setError(null); }} className="field num !w-[120px] text-center !text-[22px] font-extrabold" /><RoundButton icon="add" label="50 more" disabled={n >= MOST} onClick={() => step(50)} /></div> : null}
        <p className={cx('flex items-center gap-1 text-[14px]', n === 0 ? 'font-semibold text-danger' : 'text-muted')}>{n === 0 ? <><Icon name="error" size={18} />0 stops all scans</> : 'For everyone together'}<Tip label="About the limit">When it's used up, people type what's on the paper instead.</Tip></p>
        {save.error ? <Problem>{save.error.message}</Problem> : null}
        {isOwner && !foot ? <Button look="primary" type="submit" className="self-end" busy={save.busy} disabled={!online || !text}>Save</Button> : null}
      </div>
    </form>
  );
}
