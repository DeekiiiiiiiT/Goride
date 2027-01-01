/** One renter (S10). */
import React, { useState } from 'react';
import { Ban, CheckCircle2, ChevronRight, Eye, IdCard, Loader2, Mail, MoreHorizontal, Pencil, Plus, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { showLicence } from '../../services/rentalsService';
import { usePermissions } from '../../hooks/usePermissions';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { useIsMobile } from '../ui/use-mobile';
import { cn } from '../ui/utils';
import { BarIcon, NotOnPhone, PhoneActions, PhoneFooter, PhoneTitle } from '../phone/PhoneFrame';
import { StateError, StateLoading } from '../vehicles/maintenance-logging/maintLook';
import { RenterForm } from './RenterForm';
import { btn, Busy, CallButton, Card, cardCls, dangerBtn, headingFont, Initials, Note, Plate, Problem, ReasonField, roundBtn, Row, RSheet, rowStatus, StatusChip, Tag } from './rentalLook';
import { dateText, initials, money, rangeText, rNumber, today, whenText } from './rentalTime';
import { useRental, useRentalRoute, useSave } from './rentalUse';

const WHAT: Record<string, string> = { renter_added: 'Added', renter_changed: 'Details changed', blocked: 'Do not rent', allowed_again: 'Allowed again', licence_seen: 'Licence looked at', licence_removed: 'Licence photos removed', details_removed: 'Details removed' };

export function RenterPage({ id }: { id: string }) {
  const { at, go, back } = useRentalRoute();
  const { can } = usePermissions();
  const phone = useIsMobile();
  const read = useRental('renter', { id }), r = read.data;
  const [sheet, setSheet] = useState<'edit' | 'block' | 'allow' | 'remove' | 'licence' | null>(null);
  const home = () => back({ tab: 'renters' });
  if (read.isPending) return <><PhoneTitle title="Renter" onBack={home} /><StateLoading label="Loading the renter" /></>;
  if (!r) return <><PhoneTitle title="Renter" onBack={home} /><StateError title="This renter didn't open" message={read.error?.message} onRetry={() => void read.refetch()} /></>;
  const gone = Boolean(r.removedAt), manage = can('rentals.manage') && !gone, close = () => setSheet(null);
  const has = r.rentals.find((x) => x.status === 'out');
  const tab = (['rentals', 'licence', 'contact'] as const).find((t) => t === at.get('part')) ?? 'rentals';
  const items = [
    ...(manage ? [{ name: 'Change details', icon: Pencil, on: 'edit' as const }] : []),
    ...(manage && !r.blockedAt ? [{ name: 'Do not rent', icon: Ban, on: 'block' as const, bad: true }] : []),
    ...(can('rentals.override') && r.blockedAt ? [{ name: 'Allow again', icon: CheckCircle2, on: 'allow' as const }] : []),
    ...(manage ? [{ name: 'Remove personal details', icon: Trash2, on: 'remove' as const, bad: true }] : []),
  ];
  const more = items.length ? <DropdownMenu><DropdownMenuTrigger asChild>{phone ? <BarIcon label="More" icon={MoreHorizontal} /> : <button type="button" className={btn.secondary}><MoreHorizontal className="h-5 w-5" aria-hidden />More</button>}</DropdownMenuTrigger><DropdownMenuContent align="end" className="min-w-[240px] rounded-2xl p-2">{items.map((i) => <DropdownMenuItem key={i.name} className={cn('min-h-12 gap-3 rounded-xl px-3 text-[15px] font-semibold', i.bad && '!text-[#be123c]')} onSelect={() => setSheet(i.on)}><i.icon className={cn('h-5 w-5', i.bad && '!text-[#be123c]')} aria-hidden />{i.name}</DropdownMenuItem>)}</DropdownMenuContent></DropdownMenu> : null;
  const book = manage && !r.blockedAt ? <button type="button" className={btn.primary} onClick={() => go({ new: '1', with: id })}><Plus className="h-5 w-5" aria-hidden />Book a car</button> : null;
  const rentals = <Card title="Rentals">{r.rentals.length ? <ul>{r.rentals.map((x) => <li key={x.id}><button type="button" onClick={() => go({ rental: x.id })} className="flex min-h-[64px] w-full items-center gap-3 border-b border-[#f1f3f9] py-2.5 text-left last:border-b-0 hover:bg-[#fafbff]"><span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-2"><strong className="text-[15px]">{rNumber(x.number)}</strong><Plate>{x.car.plate}</Plate></span><span className="mt-1 block text-[14px] text-[#475569]">{rangeText(x.outAt ?? x.startAt, x.backAt ?? x.dueAt)}{(x.owedMinor ?? 0) > 0 && ['out', 'returned'].includes(x.status) ? ` · owes ${money(x.owedMinor)}` : ''}</span></span><StatusChip status={rowStatus(x)} /><ChevronRight className="h-5 w-5 text-[#94a3b8]" aria-hidden /></button></li>)}</ul> : <p className="text-[15px] text-[#475569]">No rentals yet.</p>}</Card>;
  const expired = r.licenceExpiry && r.licenceExpiry < today();
  const licence = <Card title="Licence">{gone ? <p className="text-[15px] text-[#475569]">Removed {dateText(r.removedAt!)}.</p> : <div className="space-y-2.5"><Row label="From">{r.licenceCountry}</Row>{r.issuedBy ? <Row label="Issued by">{r.issuedBy}</Row> : null}<Row label="Number">Ends in {r.licenceLast3}</Row>{r.licenceClass ? <Row label="Class">{r.licenceClass}</Row> : null}<Row label={expired ? 'Ran out' : 'Good to'} tone={expired ? 'bad' : undefined}>{r.licenceExpiry ? dateText(r.licenceExpiry) : 'Not added'}</Row>{r.birthDate ? <Row label="Date of birth">{dateText(r.birthDate)}</Row> : null}{can('rentals.licence') ? <button type="button" className={cn(btn.secondary, '!mt-4 w-full')} onClick={() => setSheet('licence')}><Eye className="h-5 w-5" aria-hidden />Show licence</button> : null}</div>}</Card>;
  const contact = <Card title="Contact"><div className="space-y-2.5"><Row label="Phone">{r.phone ?? 'Not added'}</Row>{r.email ? <Row label="Email"><span className="break-all">{r.email}</span></Row> : null}{r.address ? <Row label="Address"><span className="whitespace-normal">{r.address}</span></Row> : null}{r.emergencyName || r.emergencyPhone ? <Row label="Emergency"><span className="whitespace-normal">{[r.emergencyName, r.emergencyPhone].filter(Boolean).join(', ')}</span></Row> : null}{r.notes ? <Row label="Notes"><span className="whitespace-pre-wrap">{r.notes}</span></Row> : null}</div>{r.events.length ? <details className="mt-4 border-t border-[#eef0f6] pt-1"><summary className="flex min-h-12 cursor-pointer items-center text-[15px] font-semibold">History ({r.events.length})</summary><ul className="space-y-2.5 pb-1">{r.events.map((e, i) => <li key={i} className="text-[14px]"><strong className="block">{WHAT[e.what] ?? e.what}</strong>{e.detail ? <span className="block text-[#475569]">{e.detail}</span> : null}<span className="text-[13px] text-[#64748b]">{whenText(e.at)}{e.by ? ` · ${r.people[e.by] ?? 'Someone who left'}` : ' · Roam'}</span></li>)}</ul></details> : null}</Card>;
  const tiles: Array<[string, React.ReactNode, string]> = [['Rentals', r.rentals.length, 'text-[#0b1026]'], ['Owes', money(r.owedMinor), r.owedMinor > 0 ? 'text-[#be123c]' : 'text-[#047857]'], ['Has now', has?.car.plate ?? 'No car', 'text-[#0b1026]']];
  return (
    <div className="space-y-5" data-testid="renter-page">
      <PhoneTitle title="Renter" onBack={home} nav={false} />{more ? <PhoneActions>{more}</PhoneActions> : null}
      <NotOnPhone><div className="flex flex-wrap items-center gap-3"><button type="button" aria-label="Back to Renters" className={roundBtn} onClick={home}><X className="h-5 w-5" aria-hidden /></button><h1 className="mr-auto text-[32px] font-extrabold leading-10" style={headingFont}>{r.name}</h1>{more}{book}</div></NotOnPhone>
      <section className={cn(cardCls, 'flex items-center gap-4')}><Initials className="h-14 w-14 text-[18px]">{initials(r.name)}</Initials><span className="min-w-0 flex-1"><span className="block text-[19px] font-bold leading-6" style={headingFont}>{r.name}</span><span className="block text-[15px] text-[#475569]">{r.phone}</span>{r.blockedAt ? <Tag tone="rose" icon={Ban} className="mt-1">Do not rent</Tag> : null}</span>{r.email && !phone ? <a href={`mailto:${r.email}`} aria-label={`Email ${r.name}`} className={roundBtn}><Mail className="h-5 w-5" aria-hidden /></a> : null}<CallButton phone={r.phone} name={r.name} /></section>
      {r.blockedAt ? <Note tone="rose" icon={Ban}>{r.blockedReason}<span className="block text-[13px] font-normal">Since {dateText(r.blockedAt)}. Only your company sees this.</span></Note> : null}
      <dl className="grid grid-cols-3 gap-2.5 md:gap-5">{tiles.map(([k, v, c]) => <div key={k} className={cn(cardCls, '!rounded-[18px] !p-3.5 md:!p-5')}><dt className="text-[13px] text-[#475569]">{k}</dt><dd className={cn('text-[17px] font-bold leading-6 tabular-nums md:text-[22px] md:leading-8', c)}>{v}</dd></div>)}</dl>
      {phone ? <><div role="tablist" aria-label="About this renter" className="flex gap-1 rounded-2xl bg-[#e9ecf8] p-1">{(['rentals', 'licence', 'contact'] as const).map((t) => <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => go({ part: t === 'rentals' ? null : t }, { keep: true, replace: true })} className={cn('min-h-12 flex-1 rounded-xl text-[14px] font-semibold capitalize', tab === t ? 'bg-white text-[#3730a3] shadow-sm' : 'text-[#475569]')}>{t}</button>)}</div>{tab === 'rentals' ? rentals : tab === 'licence' ? licence : contact}{book ? <PhoneFooter><div className="grid w-full">{book}</div></PhoneFooter> : null}</> : <div className="grid items-start gap-5 lg:grid-cols-[1.5fr_1fr]">{rentals}<div className="space-y-5">{licence}{contact}</div></div>}
      {sheet === 'edit' ? <RenterForm renter={r} onClose={close} onSaved={(x) => { close(); if (x.id !== id) go({ renter: x.id }, { replace: true }); }} /> : null}
      {sheet === 'block' ? <Block id={id} name={r.name} onClose={close} /> : sheet === 'allow' ? <Allow id={id} name={r.name} gone={gone} onClose={close} /> : sheet === 'remove' ? <Remove id={id} name={r.name} onClose={close} /> : sheet === 'licence' ? <Licence id={id} name={r.name} onClose={close} /> : null}
    </div>
  );
}
type S = { id: string; name: string; onClose: () => void };
function Block({ id, name, onClose }: S) {
  const [reason, setReason] = useState('');
  const { save, busy, error } = useSave('renter_block');
  const go = async () => { if (!(await save({ id, reason }))) return; toast.success(`${name} is marked do not rent.`); onClose(); };
  return <RSheet title="Do not rent" about={name} icon={Ban} tone="rose" busy={busy} onClose={onClose} footer={<><button type="button" className={btn.secondary} disabled={busy} onClick={onClose}>Cancel</button><button type="button" className={dangerBtn} disabled={busy || !reason.trim()} onClick={() => void go()}><Busy on={busy}>Do not rent</Busy></button></>}><ReasonField value={reason} onChange={setReason} picks={['Owes money', 'Damaged a car', 'Came back very late', 'False details']} /><p className="text-[14px] text-[#475569]">Only your company sees this.</p><Problem fail={error} onRetry={() => void go()} /></RSheet>;
}
function Allow({ id, name, gone, onClose }: S & { gone: boolean }) {
  const [reason, setReason] = useState('');
  const { save, busy, error } = useSave('renter_allow');
  const go = async () => { if (!(await save({ id, reason }))) return; toast.success(gone ? `${name} can rent again. Add them as a new renter.` : `${name} can rent again.`); onClose(); };
  return <RSheet title="Allow again" about={name} icon={CheckCircle2} tone="emerald" busy={busy} onClose={onClose} footer={<><button type="button" className={btn.secondary} disabled={busy} onClick={onClose}>Cancel</button><button type="button" className={btn.primary} disabled={busy || !reason.trim()} onClick={() => void go()}><Busy on={busy}>Allow again</Busy></button></>}><ReasonField value={reason} onChange={setReason} picks={['Paid what was owed', 'Marked by mistake']} /><Problem fail={error} onRetry={() => void go()} /></RSheet>;
}
function Remove({ id, name, onClose }: S) {
  const [sure, setSure] = useState(false);
  const { save, busy, error } = useSave('renter_remove');
  const go = async () => { if (!(await save({ id }))) return; toast.success('Personal details removed.'); onClose(); };
  return <RSheet title="Remove personal details" about={name} icon={Trash2} tone="rose" busy={busy} onClose={onClose} footer={<><button type="button" className={btn.secondary} disabled={busy} onClick={onClose}>Keep them</button><button type="button" className={dangerBtn} disabled={busy || !sure} onClick={() => void go()}><Busy on={busy}>Remove</Busy></button></>}><p className="text-[15px] leading-6 text-[#334155]">Phone, address, licence and its photos are deleted. The rentals, money and signed agreements stay.</p><label className="flex min-h-12 cursor-pointer items-center gap-3 text-[15px] font-semibold"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} className="h-5 w-5 accent-[#be123c]" />I know this can't be undone</label><Problem fail={error} onRetry={() => void go()} /></RSheet>;
}
function Licence({ id, name, onClose }: S) {
  const [d, setD] = useState<Awaited<ReturnType<typeof showLicence>> | null>(null), [busy, setBusy] = useState(false), [fail, setFail] = useState<string | null>(null);
  const show = async () => { setBusy(true); setFail(null); try { setD(await showLicence(id)); } catch (e) { setFail(e instanceof Error ? e.message : 'It did not open. Try again.'); } finally { setBusy(false); } };
  return (
    <RSheet wide={Boolean(d)} title="Licence" about={name} icon={IdCard} onClose={onClose} testId="licence" footer={d ? <button type="button" className={btn.primary} onClick={onClose}>Done</button> : <><button type="button" className={btn.secondary} onClick={onClose}>Cancel</button><button type="button" className={btn.primary} disabled={busy} onClick={() => void show()}>{busy ? <Loader2 className="h-5 w-5 animate-spin" aria-label="Opening" /> : 'Show licence'}</button></>}>
      {!d ? <p className="text-[15px] leading-6 text-[#334155]">Your name and the time are written in this renter's history.</p> : <><div className="space-y-2.5"><Row label="Licence number"><span className="select-all">{d.licenceNumber ?? 'Not on file'}</span></Row>{d.passportNumber ? <Row label="Passport number"><span className="select-all">{d.passportNumber}</span></Row> : null}</div><div className="grid gap-3 md:grid-cols-2">{([['Front', d.frontUrl], ['Back', d.backUrl], ['Passport', d.passportUrl]] as const).filter(([, u]) => u).map(([n, u]) => <figure key={n}><img src={u!} alt={`${n} of the licence`} className="w-full rounded-2xl border border-[#e2e6f0]" /><figcaption className="pt-1 text-center text-[14px] font-semibold">{n}</figcaption></figure>)}</div>{!d.frontUrl && !d.backUrl ? <p className="text-[15px] text-[#475569]">No photos on file.</p> : null}</>}
      {fail ? <Note role="alert" tone="rose">{fail}</Note> : null}
    </RSheet>
  );
}
