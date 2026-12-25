import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { draftKey, useDraft } from '../lib/drafts';
import { useSave } from '../lib/session';
import { useErrors } from '../lib/useErrors';
import type { Me } from '../lib/types';
import { Steps } from '../shell/frame';
import { Badge, Button, Icon, IconTile, Notice, StepBar, StepPills, TextField } from '../ui/kit';
import { PLUG_LINE } from '../ui/plug';
import { errorsFor, newShop, ParishField, ShopFields, shopErrors, showError, type ShopValues } from '../ui/shopForm';

type Draft = { step: number; business: { name: string; phone: string; email: string; parish: string }; shop: ShopValues | null };
export const SECTIONS = [
  { key: 'auto_parts', name: 'Auto parts', icon: 'directions_car' }, { key: 'mechanics', name: 'Mechanics', icon: 'build' },
  { key: 'facilities', name: 'Facilities', icon: 'local_parking' }, { key: 'online_services', name: 'Online motor vehicle services', icon: 'laptop_mac' },
];

export function Join({ me, onJoined, onClose }: { me: Me; onJoined: (businessId: string) => void; onClose?: () => void }) {
  const [d, set, clear] = useDraft<Draft>(draftKey(me.id, null, 'join'), () => ({ step: 1, business: { name: '', phone: '', email: me.email, parish: '' }, shop: null }));
  const [errors, setErrors] = useErrors(d.step === 2 && d.shop ? d.shop : d.business);
  const join = useSave<void, { businessId: string }>((_a, key) => api('/join', { method: 'POST', key, body: { business: d.business, shop: d.shop } }), (r) => { clear(); onJoined(r.businessId); }, { me: true });
  useEffect(() => { window.scrollTo(0, 0); }, [d.step]);
  useEffect(() => { // The server said which box is wrong: go back to its step.
    const f = join.error?.fieldErrors ?? {}; if (!Object.keys(f).length) return;
    const b = errorsFor(f, 'business'); setErrors(Object.keys(b).length ? b : errorsFor(f, 'shop')); set((v) => ({ ...v, step: Object.keys(b).length ? 1 : 2 }));
  }, [join.error, set]);
  const go = (step: number) => { setErrors({}); set({ ...d, step }); };
  const b = d.business; const putB = (p: Partial<Draft['business']>) => set({ ...d, business: { ...b, ...p } });
  const next = () => {
    const e: Record<string, string> = d.step === 2 ? shopErrors(d.shop!) : {};
    if (d.step === 1) { if (b.name.trim().length < 2) e.name = 'Enter your business name.'; if (b.phone.replace(/\D/g, '').length < 7) e.phone = 'Enter a phone number.'; if (!/^\S+@\S+\.\S+$/.test(b.email.trim())) e.email = 'Enter an email.'; if (!b.parish) e.parish = 'Choose a parish.'; }
    setErrors(e); if (Object.keys(e).length) { showError(); return; }
    set({ ...d, step: d.step + 1, shop: d.shop ?? newShop('Main shop', b.parish, b.phone) });
  };
  const at = { steps: ['Business', 'Shop', 'Sections'], at: d.step }; const bar = <StepBar {...at} />; const pills = <StepPills {...at} />;
  const back = <Button onClick={() => go(d.step - 1)}>Back</Button>;
  if (d.step === 1) return (
    <Steps title="Your business" bar={bar} pills={pills} onClose={onClose} bottom={<Button look="primary" onClick={next}>Next</Button>}>
      <form noValidate onSubmit={(e) => { e.preventDefault(); next(); }} className="card grid gap-4 p-4 md:grid-cols-2 md:p-6">
        <TextField label="Business name" maxLength={80} autoComplete="organization" value={b.name} error={errors.name} onChange={(e) => putB({ name: e.target.value })} />
        <TextField label="Phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={30} value={b.phone} error={errors.phone} onChange={(e) => putB({ phone: e.target.value })} />
        <TextField label="Email" type="email" inputMode="email" autoComplete="email" maxLength={200} value={b.email} error={errors.email} onChange={(e) => putB({ email: e.target.value })} />
        <ParishField value={b.parish} error={errors.parish} onChange={(parish) => putB({ parish })} /><button type="submit" hidden />
      </form>
    </Steps>
  );
  if (d.step === 2 && d.shop) return <Steps wide title="Your shop" bar={bar} pills={pills} onClose={onClose} bottom={<>{back}<Button look="primary" onClick={next}>Next</Button></>}><ShopFields value={d.shop} set={(shop) => set({ ...d, shop })} errors={errors} plug={<Notice look="cyan" icon="visibility">{PLUG_LINE}</Notice>} /></Steps>;
  return (
    <Steps title="Your sections" bar={bar} pills={pills} onClose={onClose} bottom={<>{back}<Button look="primary" busy={join.busy} onClick={() => void join.run()}>Finish</Button></>}>
      <SectionCards />{join.error && !Object.keys(join.error.fieldErrors).length ? <Notice look="out">{join.error.message}</Notice> : null}
    </Steps>
  );
}
export function SectionCards({ note, onOpen }: { note?: string; onOpen?: () => void }) {
  return (
    <ul className="grid gap-3 md:grid-cols-2 md:gap-4">
      {SECTIONS.map((s, i) => i === 0
        ? <li key={s.key} className="card card-hero flex items-center gap-3 p-4 md:p-6"><IconTile name={s.icon} /><span className="min-w-0 flex-1"><span className="num block text-[17px] font-bold">{s.name}</span>{note ? <span className="text-[13px] text-muted">{note}</span> : null}</span><Badge look="cyan">On</Badge>{onOpen ? <Button onClick={onOpen}>Open stock</Button> : null}</li>
        : <li key={s.key} className="card flex items-center gap-3 p-4 md:p-6"><span className="tile grid h-11 w-11 shrink-0 place-items-center text-muted"><Icon name={s.icon} size={22} /></span><span className="num min-w-0 flex-1 text-[17px] font-bold text-muted">{s.name}</span><Badge>Coming soon</Badge></li>)}
    </ul>
  );
}
export function Joined() {
  const nav = useNavigate();
  const card = (icon: string, label: string, to: string, hero?: boolean) => <button type="button" onClick={() => nav(to)} className={`card flex min-h-[72px] items-center gap-3 p-4 text-left hover:border-primary md:flex-col md:items-start md:p-6 ${hero ? 'card-hero' : ''}`}><IconTile name={icon} /><span className="flex w-full flex-1 items-center justify-between gap-3 font-semibold">{label}<Icon name="arrow_forward" className="text-primary" /></span></button>;
  return (
    <div className="glow flex min-h-dvh flex-col items-center justify-center gap-6 px-4 py-10">
      <span className="grid h-24 w-24 place-items-center rounded-full border-2 border-primary text-primary shadow-[var(--app-shadow-glow)]"><Icon name="lock_open" size={40} /></span>
      <div className="text-center"><h1>You're in</h1><p className="mt-2 max-w-[340px] text-muted">Roam is checking your business. You can set up your stock now.</p></div>
      <div className="grid w-full max-w-[640px] gap-3 md:grid-cols-2 md:gap-4">{card('upload_file', 'Load a stock list', '/uploads/new', true)}{card('add', 'Add your first item', '/stock/new')}</div>
      <Button onClick={() => nav('/')}>Go to Home</Button>
    </div>
  );
}
