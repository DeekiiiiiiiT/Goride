import { useState } from 'react';
import { messageOf } from '../lib/api';
import { usePhone } from '../lib/device';
import { accessName, addDays, dayHead, isoDay, KINDS as KIND_NAMES, time, weekOf } from '../lib/format';
import { askLog, pages, useLog, type LogFilter } from '../lib/queries';
import type { Access, Act } from '../lib/types';
import { useFilters, useSheet } from '../lib/url';
import { Page } from '../frame';
import { reasonName } from './people';
import { Button, RoundButton, SelectField, Thing, type ThingName } from '../ui/kit';
import { Menu, Pick, Sheet, useToast } from '../ui/overlay';
import { ListState, NoMatch, ShowMore, State } from '../ui/states';

/** What was done, in words, and what it was done to. */
const DONE: Record<string, [ThingName, string]> = {
  approve: ['business', 'approved a business'], suspend: ['stop', 'suspended a business'], reopen: ['business', 'reopened a business'], shop_ok: ['shop', 'approved a shop'], shop_no: ['shop', 'refused a shop'],
  section_ok: ['wrench', 'approved'], section_no: ['wrench', 'refused'],
  photo_ok: ['photo', 'approved a photo'], photo_no: ['photo', 'refused a photo'], link: ['link', 'linked a part'], staff_invite: ['staff', 'invited someone'], staff_cancel_invite: ['staff', 'cancelled an invite'], staff_join: ['staff', 'joined'], staff_change: ['staff', "changed someone's access"], staff_remove: ['staff', 'removed someone'], asks_on: ['hold', 'turned holds back on'], orders_on: ['order', 'turned orders on'], orders_off: ['stop', 'turned orders off'],
  order_open: ['order', 'opened an order with a complaint'], complaint_open: ['warning', 'opened a complaint'], complaint_note: ['warning', 'wrote a note on a complaint'], complaint_closed: ['good', 'closed a complaint'], order_closed: ['stop', 'closed an order'],
  person_search: ['search', 'searched for a person'], person_open: ['people', 'opened a person'], person_suspend: ['stop', 'suspended a person'], person_reopen: ['people', 'reopened a person'], person_email: ['message', 'sent a password email'], person_sign_out: ['lock', 'signed someone out everywhere'],
  message_write: ['message', 'wrote a message'], message_change: ['message', 'changed a message'], message_delete: ['message', 'deleted a draft'], message_test: ['message', 'tested a message'], message_send: ['message', 'sent a message'], message_stop: ['message', 'stopped a message'],
  section_off: ['settings', 'turned off a section'], section_on: ['settings', 'turned on a section'], contact_change: ['speech', 'changed the support contacts'], scans_change: ['paper', 'changed the scan limit'], app_change: ['laptop', 'changed the app update settings'],
};
export const actWords = (a: Act) => { const [thing, done] = DONE[a.action] ?? ['log', a.action.replace(/_/g, ' ')]; return { thing, title: `${a.who} ${done}${a.section ? ` ${KIND_NAMES.find((k) => k.id === a.section)?.name}` : ''}` }; };
export function actDetail(a: Act): string {
  const access = a.reason && a.reason in accessName ? accessName[a.reason as Access] : a.reason;
  if (a.action.startsWith('staff')) return [a.action === 'staff_join' ? null : a.target, access].filter(Boolean).join(' · ');
  if (a.action.startsWith('person')) return [a.target, reasonName(a.reason)].filter(Boolean).join(' · ');
  if (a.action === 'link') return [a.part ? `${a.item ?? 'An item'} to ${a.part}` : a.item, a.business].filter(Boolean).join(' · ');
  return [a.action.startsWith('photo') ? a.item ?? 'Shop front' : null, a.business, a.reason].filter(Boolean).join(' · ');
}
/** The yellow line with its stops, by day. */
export function Timeline({ rows }: { rows: Act[] }) {
  const days: { day: string; rows: Act[] }[] = []; for (const a of rows) { const d = dayHead(a.at); if (days[days.length - 1]?.day !== d) days.push({ day: d, rows: [] }); days[days.length - 1].rows.push(a); }
  return (
    <div className="card relative px-4 py-5 before:absolute before:bottom-8 before:left-[25px] before:top-8 before:w-1 before:rounded-full before:bg-signal before:content-[''] md:px-6 md:before:left-[33px]">
      {days.map((d) => <section key={d.day} aria-label={d.day} className="pl-9 [&:not(:first-child)]:pt-5"><h2 className="!text-[18px]">{d.day}</h2>
        <ul>{d.rows.map((a) => { const w = actWords(a); const detail = actDetail(a); return (
          <li key={a.id} data-testid="act" className="relative flex min-h-[72px] items-center gap-3 border-t border-line py-3 first:border-0 before:absolute before:-left-[37px] before:top-1/2 before:h-[18px] before:w-[18px] before:-translate-y-1/2 before:rounded-full before:border-4 before:border-surface before:bg-signal before:shadow-[0_0_0_2px_#ffd21f] before:content-['']">
            <span className="w-[76px] shrink-0 text-[14px] text-muted max-md:hidden">{time(a.at)}</span><Thing name={w.thing} /><span className="min-w-0"><span className="block text-[13px] text-muted md:hidden">{time(a.at)}</span><span className="block font-semibold">{w.title}</span>{detail ? <span className="block text-[14px] text-muted">{detail}</span> : null}</span>
          </li>); })}</ul></section>)}
    </div>
  );
}
const KINDS = [{ value: 'person', label: 'People' }, { value: 'business', label: 'Businesses' }, { value: 'shop', label: 'Shops' }, { value: 'photo', label: 'Photos' }, { value: 'order', label: 'Orders' }, { value: 'part', label: 'Parts' }, { value: 'staff', label: 'Staff' }, { value: 'message', label: 'Messages' }, { value: 'settings', label: 'Settings' }];
const RANGES = [{ value: 'last', label: 'Last week' }, { value: 'month', label: 'Last 30 days' }, { value: 'all', label: 'All dates' }];
function dates(key: string | null): { from?: string; to?: string } { const week = weekOf(); const today = isoDay(); return key === 'all' ? {} : key === 'last' ? weekOf(addDays(week.from, -1)) : key === 'month' ? { from: addDays(today, -29), to: today } : week; }
/** A cell a spreadsheet can't run as a sum. */
const cell = (v: string) => { const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v; return `"${s.replace(/"/g, '""')}"`; };
const MOST = 5000;

export function Log() {
  const [p, put] = useFilters(); const phone = usePhone(); const toast = useToast(); const { sheet, open, close } = useSheet(); const [busy, setBusy] = useState(false);
  const who = p.get('who'); const kind = KINDS.find((k) => k.value === p.get('kind'))?.value ?? null; const range = RANGES.find((r) => r.value === p.get('dates'))?.value ?? null; const f: LogFilter = { who, kind, ...dates(range) };
  const q = useLog(f); const rows = pages(q.data, (x) => x.actions); const people = (q.data?.pages[0].people ?? []).map((x) => ({ value: x.userId, label: x.name })); const clear = () => put({ who: null, kind: null, dates: 'all' });
  const download = async () => {
    setBusy(true);
    try {
      const all: Act[] = []; let next = null as Awaited<ReturnType<typeof askLog>>['next'];
      do { const part = await askLog(f, next, 200); all.push(...part.actions); next = part.next; } while (next && all.length < MOST);
      const csv = [['Date', 'Time', 'Who', 'What', 'Details'], ...all.map((a) => [isoDay(a.at), time(a.at), a.who, actWords(a).title.slice(a.who.length + 1), actDetail(a)])].map((r) => r.map(cell).join(',')).join('\r\n');
      const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' })); const a = document.createElement('a'); a.href = url; a.download = `roam-plug-admin-log-${isoDay()}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 10000);
      toast(next ? `Saved the newest ${MOST.toLocaleString('en-US')}. Pick fewer dates for the rest.` : 'Log saved');
    } catch (e) { toast(messageOf(e), true); } finally { setBusy(false); }
  };
  const save = <Button icon="download" busy={busy} disabled={!rows.length} onClick={() => void download()}>Download</Button>;
  return (
    <Page title="Log" back={phone ? '/more' : undefined} actions={save} phoneActions={<><RoundButton icon="tune" label="Filters" onClick={() => open('filters')} className="!border-transparent" /><Menu items={[{ label: busy ? 'Saving…' : 'Download', icon: 'download', disabled: busy || !rows.length, onPick: () => void download() }]} /></>}>
      {phone ? null : <div className="card flex flex-wrap gap-2 p-3 px-4"><Pick label="Who" any="Anyone" value={who} options={people} onPick={(v) => put({ who: v })} /><Pick label="What" any="Everything" value={kind} options={KINDS} onPick={(v) => put({ kind: v })} /><Pick label="When" any="This week" value={range} options={RANGES} onPick={(v) => put({ dates: v })} /></div>}
      <ListState q={q} what="the log" rows={rows.length} empty={who || kind ? <NoMatch title="Nothing found" onClear={clear} /> : <State thing="log" title={range === 'all' ? 'Nothing yet' : 'Nothing in these dates'}>{range === 'all' ? null : <Button onClick={() => put({ dates: 'all' })}>See all dates</Button>}</State>}><Timeline rows={rows} /><ShowMore q={q} /></ListState>
      {sheet === 'filters' && phone ? <LogFilters now={{ who, kind, range }} people={people} put={(v) => { put(v); }} onClose={close} /> : null}
    </Page>
  );
}
function LogFilters({ now, people, put, onClose }: { now: { who: string | null; kind: string | null; range: string | null }; people: { value: string; label: string }[]; put: (v: Record<string, string | null>) => void; onClose: () => void }) {
  const one = (label: string, any: string, value: string | null, options: { value: string; label: string }[], key: string) => <SelectField label={label} value={value ?? ''} onChange={(e) => put({ [key]: e.target.value || null })}><option value="">{any}</option>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</SelectField>;
  return <Sheet title="Filters" icon="tune" onClose={onClose} onSubmit={onClose} footer={<><Button onClick={() => put({ who: null, kind: null, dates: null })}>Clear</Button><Button look="primary" type="submit">Show</Button></>}>{one('Who', 'Anyone', now.who, people, 'who')}{one('What', 'Everything', now.kind, KINDS, 'kind')}{one('When', 'This week', now.range, RANGES, 'dates')}</Sheet>;
}
