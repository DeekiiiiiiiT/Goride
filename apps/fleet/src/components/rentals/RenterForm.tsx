/** Adds or changes a renter (S9). A Jamaican licence is read from its photo; staff check every line. */
import React, { useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, IdCard, Loader2, ScanLine, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import { readLicence, sendRentalFile, type Done, type Renter } from '../../services/rentalsService';
import { usePermissions } from '../../hooks/usePermissions';
import { readDraft } from '../../utils/rentalDrafts';
import { cn } from '../ui/utils';
import { FileButton } from './FileButton';
import { btn, Busy, Choices, Field, inputCls, Note, Problem, RSheet, smallBtn, TextField } from './rentalLook';
import { dateText, today } from './rentalTime';
import { useDraft, useSave } from './rentalUse';

type F = { from: 'jm' | 'other'; name: string; birthDate: string; licenceClass: string; licenceExpiry: string; firstIssued: string; country: string; issuedBy: string; phone: string; email: string; address: string; emergencyName: string; emergencyPhone: string; notes: string };
type Shot = { file?: string; view?: string; busy?: boolean };
const blank: F = { from: 'jm', name: '', birthDate: '', licenceClass: '', licenceExpiry: '', firstIssued: '', country: '', issuedBy: '', phone: '', email: '', address: '', emergencyName: '', emergencyPhone: '', notes: '' };
const of = (r: Renter): F => ({ from: r.licenceCountry === 'Jamaica' ? 'jm' : 'other', name: r.name, birthDate: r.birthDate ?? '', licenceClass: r.licenceClass ?? '', licenceExpiry: r.licenceExpiry ?? '', firstIssued: r.firstIssued ?? '', country: r.licenceCountry === 'Jamaica' ? '' : r.licenceCountry, issuedBy: r.issuedBy ?? '', phone: r.phone ?? '', email: r.email ?? '', address: r.address ?? '', emergencyName: r.emergencyName ?? '', emergencyPhone: r.emergencyPhone ?? '', notes: r.notes ?? '' });

export function RenterForm({ renter, onClose, onSaved }: { renter?: Renter; onClose: () => void; onSaved: (r: { id: string; name: string }) => void }) {
  const { can } = usePermissions();
  // A new person always starts empty: the last one's phone must never end up on the next. What was left can be picked up again.
  const [left, setLeft] = useState(() => (renter ? null : readDraft<F>('renter:new')));
  const [f, set, forget] = useDraft<F>(renter ? `renter:${renter.id}:${renter.version}` : 'renter:new', () => (renter ? of(renter) : blank), !renter);
  // Numbers and licence photos are never kept on the device.
  const [number, setNumber] = useState('');
  const [passport, setPassport] = useState('');
  const [shots, setShots] = useState<{ front: Shot; back: Shot; passport: Shot }>({ front: {}, back: {}, passport: {} });
  const picked = useRef<{ front?: File; back?: File }>({});
  const [reading, setReading] = useState(false);
  const [wasRead, setWasRead] = useState(false);
  /** Lines a person typed: reading a photo never writes over them. */
  const typed = useRef(new Set<string>());
  const reads = useRef(0);
  const { save, busy, error, clearError } = useSave('renter_save');
  const [wrong, setWrong] = useState<Record<string, string>>({});
  const [found, setFound] = useState<Done | null>(null);
  const [different, setDifferent] = useState<string[]>([]);
  const views = useRef<string[]>([]);
  useEffect(() => () => views.current.forEach((v) => URL.revokeObjectURL(v)), []);
  const jm = f.from === 'jm';
  const err = (k: string) => wrong[k] ?? (error?.field === k ? error.message : null);
  const put = (k: keyof F) => (v: string) => { typed.current.add(k); setLeft(null); set({ [k]: v } as Partial<F>); setWrong(({ [k]: _, ...rest }) => rest); };

  const read = async () => {
    if (!picked.current.front) return;
    const turn = ++reads.current;
    setReading(true);
    try {
      const r = await readLicence(picked.current.front, picked.current.back ?? null);
      if (turn !== reads.current) return;
      const next: Partial<F> = {}, lines = ['name', 'birthDate', 'licenceClass', 'licenceExpiry', 'firstIssued', 'address'] as const;
      for (const k of lines) if (r[k] && !typed.current.has(k)) next[k] = r[k]!;
      if (Object.keys(next).length) { setLeft(null); set(next); }
      if (r.licenceNumber && !typed.current.has('licenceNumber')) setNumber(r.licenceNumber);
      const any = Boolean(r.licenceNumber) || lines.some((k) => r[k]);
      setWasRead(any);
      if (!any) toast.info("The photo wasn't clear enough to read. Type the details.");
    } catch (e) {
      if (turn === reads.current) toast.error(e instanceof Error ? e.message : 'The photo could not be read. Type the details.');
    } finally {
      if (turn === reads.current) setReading(false);
    }
  };
  const shoot = (side: 'front' | 'back' | 'passport') => async (file: File) => {
    const view = URL.createObjectURL(file);
    views.current.push(view);
    setShots((s) => ({ ...s, [side]: { view, busy: true } }));
    if (side !== 'passport') picked.current[side] = file;
    if (jm && side !== 'passport' && picked.current.front && !renter) void read();
    try {
      const out = await sendRentalFile(file, 'licence');
      setShots((s) => (s[side].view === view ? { ...s, [side]: { view, file: out.file } } : s));
    } catch (e) {
      setShots((s) => (s[side].view === view ? { ...s, [side]: {} } : s));
      toast.error(e instanceof Error ? e.message : 'The photo did not send. Take it again.');
    }
  };
  const go = async (differentFrom = different) => {
    const w: Record<string, string> = {};
    if (!f.name.trim()) w.name = 'Add the name on the licence.';
    if (!f.birthDate) w.birthDate = 'Add the date of birth.';
    if (!renter && !number.trim()) w.licenceNumber = 'Add the licence number.';
    if (!f.licenceExpiry) w.licenceExpiry = 'Add when it runs out.';
    if (!f.phone.trim()) w.phone = 'Add a phone number.';
    if (!jm && !f.country.trim()) w.licenceCountry = 'Add the country.';
    setWrong(w);
    if (Object.keys(w).length) {
      requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-testid="renter-form"] [aria-invalid="true"]')?.focus());
      return;
    }
    const { from: _from, country, ...rest } = f;
    const out = await save({
      ...(renter ? { id: renter.id, version: renter.version } : {}), ...rest, licenceCountry: jm ? 'Jamaica' : country.trim(), licenceNumber: number.trim() || undefined, passportNumber: jm ? undefined : passport.trim() || undefined,
      licenceFrontFile: shots.front.file, licenceBackFile: shots.back.file, passportFile: jm ? undefined : shots.passport.file, ...(differentFrom.length ? { differentFrom } : {}),
    });
    if (!out?.id) return;
    if (out.onFile) return setFound(out);
    forget();
    if (out.samePhone) toast.warning(`${String(out.samePhone)} has the same phone number.`);
    else toast.success(renter ? 'Renter saved.' : 'Renter added.');
    onSaved({ id: out.id, name: f.name.trim() });
  };

  if (found) {
    return (
      <RSheet title="Already on file" icon={IdCard} tone={found.blocked ? 'rose' : 'sky'} onClose={() => setFound(null)} footer={<><button type="button" className={btn.secondary} onClick={() => setFound(null)}>Back</button><button type="button" className={btn.primary} onClick={() => { forget(); onSaved({ id: found.id!, name: String(found.name) }); }}>Use {String(found.name).split(' ')[0]}</button></>}>
        <p className="text-[15px] leading-6 text-[#334155]">This licence belongs to <strong>{String(found.name)}</strong>.</p>
        {found.blocked ? <Note tone="rose" icon={TriangleAlert}>Marked do not rent.</Note> : null}
      </RSheet>
    );
  }
  if (error?.code === 'same_person') {
    const people = (error.more.people ?? []) as Array<{ id: string; name: string; last3: string | null; phone: string | null; blocked: boolean }>;
    const stuck = Boolean(error.more.needsManager) && !can('rentals.override');
    return (
      <RSheet title="Is this the same person?" icon={IdCard} tone="amber" busy={busy} onClose={clearError}
        footer={<button type="button" className={btn.secondary} disabled={busy || stuck} onClick={() => { const ids = people.map((p) => p.id); setDifferent(ids); void go(ids); }}><Busy on={busy}>No, someone else</Busy></button>}>
        <p className="text-[15px] text-[#334155]">Same name and birth date, another licence number.</p>
        <ul className="space-y-2">{people.map((p) => (
          <li key={p.id} className="flex items-center gap-3 rounded-2xl border border-[#e2e6f0] p-3">
            <span className="min-w-0 flex-1"><strong className="block text-[16px]">{p.name}</strong><span className="text-[14px] text-[#475569]">{p.phone} · Licence ends in {p.last3}</span>{p.blocked ? <span className="block text-[14px] font-semibold text-[#be123c]">Do not rent</span> : null}</span>
            <button type="button" className={btn.primary} onClick={() => { forget(); onSaved({ id: p.id, name: p.name }); }}>Yes, use</button>
          </li>
        ))}</ul>
        {stuck ? <Note tone="rose" icon={TriangleAlert}>A manager has to say they are different people.</Note> : null}
      </RSheet>
    );
  }

  const shot = (side: 'front' | 'back' | 'passport', name: string) => {
    const s = shots[side];
    return (
      <FileButton key={side} camera onPicked={(file) => void shoot(side)(file)} label={`${name}${s.file ? ', added. Take it again' : ', take a photo'}`} className={cn('relative flex h-28 w-full flex-col items-center justify-center gap-1.5 overflow-hidden rounded-2xl border-2 text-[14px] font-semibold', s.view ? 'border-[#c7cdf0]' : 'border-dashed border-[#a5b4fc] bg-[#f7f8ff] text-[#3730a3]')}>
        {s.view ? <img src={s.view} alt="" className="absolute inset-0 h-full w-full object-cover" /> : <Camera className="h-6 w-6" aria-hidden />}
        <span className={cn(s.view && 'absolute bottom-0 inset-x-0 flex items-center justify-center gap-1.5 bg-white/90 py-1.5 text-[#0b1026]')}>{s.busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : s.file ? <CheckCircle2 className="h-4 w-4 text-[#047857]" aria-hidden /> : null}{name}</span>
      </FileButton>
    );
  };
  const sending = shots.front.busy || shots.back.busy || shots.passport.busy;
  const date = (k: 'birthDate' | 'licenceExpiry' | 'firstIssued', label: string, max?: string) => <Field label={label} error={err(k)}>{(a) => <input {...a} type="date" min="1900-01-01" max={max} value={f[k]} onChange={(e) => put(k)(e.target.value)} className={cn(inputCls, '!text-[16px]', err(k) && 'border-[#e11d48]')} />}</Field>;
  return (
    <RSheet full wide title={renter ? 'Change renter' : 'New renter'} icon={IdCard} busy={busy} onClose={onClose} testId="renter-form"
      footer={<><button type="button" className={btn.secondary} disabled={busy} onClick={() => { forget(); onClose(); }}>Cancel</button><button type="button" className={btn.primary} disabled={busy || sending || reading} onClick={() => void go()}><Busy on={busy}>{sending ? 'Sending photo…' : 'Save renter'}</Busy></button></>}>
      {left ? (
        <Note tone="amber"><span className="flex flex-wrap items-center justify-between gap-3">{left.name.trim() || left.phone.trim() || 'Someone'} wasn't saved last time.<button type="button" className={smallBtn} onClick={() => { for (const [k, v] of Object.entries(left)) if (v) typed.current.add(k); set(left); setLeft(null); }}>Carry on</button></span></Note>
      ) : null}
      <Choices label="Licence from" value={f.from} onChange={(v) => set({ from: v })} items={[{ id: 'jm', name: 'Jamaica' }, { id: 'other', name: 'Another country' }]} />
      <div className={cn('grid gap-3', jm ? 'grid-cols-2' : 'grid-cols-2 md:grid-cols-3')}>{shot('front', 'Front')}{shot('back', 'Back')}{jm ? null : shot('passport', 'Passport')}</div>
      {renter?.hasLicencePhotos && !shots.front.file ? <p className="text-[13px] text-[#475569]">Licence photos are on file. New ones replace them.</p> : null}
      {reading ? <Note role="status" tone="indigo" icon={ScanLine}>Reading the licence…</Note> : wasRead ? <Note role="status" tone="amber" icon={ScanLine}>Read from the photo. Check each line.</Note> : null}
      <div className="grid gap-4 md:grid-cols-2">
        <TextField label="Name" value={f.name} onChange={put('name')} maxLength={120} autoComplete="off" error={err('name')} />
        {date('birthDate', 'Date of birth', today())}
        {jm ? null : <><TextField label="Country" value={f.country} onChange={put('country')} maxLength={60} error={err('licenceCountry')} /><TextField label="Issued by" value={f.issuedBy} onChange={put('issuedBy')} maxLength={120} placeholder="State or office" /></>}
        <TextField label="Licence number" value={number} onChange={(v) => { typed.current.add('licenceNumber'); setNumber(v); setWrong(({ licenceNumber: _, ...rest }) => rest); }} maxLength={40} autoComplete="off" spellCheck={false} placeholder={renter?.licenceLast3 ? `Ends in ${renter.licenceLast3}` : undefined} hint={renter ? 'Leave empty to keep the one on file' : undefined} error={err('licenceNumber')} />
        <TextField label="Class" value={f.licenceClass} onChange={put('licenceClass')} maxLength={40} />
        {date('licenceExpiry', 'Runs out')}
        {date('firstIssued', 'First issued (optional)', today())}
        {jm ? null : <TextField label="Passport number" value={passport} onChange={setPassport} maxLength={40} autoComplete="off" spellCheck={false} hint={renter?.hasPassport ? 'On file. Leave empty to keep it' : undefined} error={err('passportNumber')} />}
        <TextField label="Phone" type="tel" inputMode="tel" value={f.phone} onChange={put('phone')} maxLength={40} autoComplete="off" error={err('phone')} />
        <TextField label="Email (optional)" type="email" inputMode="email" value={f.email} onChange={put('email')} maxLength={160} autoComplete="off" />
        <TextField label="Address (optional)" value={f.address} onChange={put('address')} maxLength={300} autoComplete="off" className="md:col-span-2" />
        <TextField label="Emergency contact (optional)" value={f.emergencyName} onChange={put('emergencyName')} maxLength={120} autoComplete="off" />
        <TextField label="Their phone (optional)" type="tel" inputMode="tel" value={f.emergencyPhone} onChange={put('emergencyPhone')} maxLength={40} autoComplete="off" />
        <TextField label="Notes (optional)" value={f.notes} onChange={put('notes')} maxLength={1000} rows={2} className="md:col-span-2" />
      </div>
      {f.licenceExpiry && f.licenceExpiry < today() ? <Note tone="rose" icon={TriangleAlert}>This licence ran out {dateText(f.licenceExpiry)}.</Note> : null}
      <Problem fail={error && !error.field ? error : null} onRetry={() => void go()} />
    </RSheet>
  );
}
