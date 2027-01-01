import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { draftKey, useDraft } from '../lib/drafts';
import { useSave } from '../lib/session';
import { useErrors } from '../lib/useErrors';
import type { Me } from '../lib/types';
import { Steps } from '../shell/frame';
import { does, plugLine, SECTIONS, SOON, type SectionKey } from '../lib/sections';
import { useBusiness } from '../lib/session';
import { Badge, Button, cx, Icon, IconTile, Notice, StepBar, StepPills, TextField } from '../ui/kit';
import { errorsFor, newShop, ParishField, ShopFields, shopErrors, showError, type ShopValues } from '../ui/shopForm';

type Draft = { step: number; /** Missing in a form left half filled in an older version. */ sections?: SectionKey[]; business: { name: string; phone: string; email: string; parish: string }; shop: ShopValues | null };

export function Join({ me, onJoined, onClose }: { me: Me; onJoined: (businessId: string) => void; onClose?: () => void }) {
  const [d, set, clear] = useDraft<Draft>(draftKey(me.id, null, 'join'), () => ({ step: 1, sections: [], business: { name: '', phone: '', email: me.email, parish: '' }, shop: null }));
  const picked = d.sections ?? []; const step = !picked.length ? 1 : d.step === 3 && !d.shop ? 2 : d.step;
  const [errors, setErrors] = useErrors(step === 3 && d.shop ? d.shop : step === 1 ? picked : d.business);
  const join = useSave<void, { businessId: string }>((_a, key) => api('/join', { method: 'POST', key, body: { business: d.business, shop: d.shop, sections: picked } }), (r) => { clear(); onJoined(r.businessId); }, { me: true });
  useEffect(() => { window.scrollTo(0, 0); }, [step]);
  useEffect(() => { // The server said which box is wrong: go back to its step.
    const f = join.error?.fieldErrors ?? {}; if (!Object.keys(f).length) return;
    const b = errorsFor(f, 'business'); setErrors(Object.keys(b).length ? b : errorsFor(f, 'shop')); set((v) => ({ ...v, step: f.sections ? 1 : Object.keys(b).length ? 2 : 3 }));
  }, [join.error, set]);
  const go = (to: number) => { setErrors({}); set({ ...d, step: to }); };
  const pick = (k: SectionKey) => { setErrors({}); set({ ...d, step: 1, sections: picked.includes(k) ? picked.filter((x) => x !== k) : [...picked, k] }); };
  const b = d.business; const putB = (p: Partial<Draft['business']>) => set({ ...d, business: { ...b, ...p } });
  const next = () => {
    const e: Record<string, string> = step === 3 ? shopErrors(d.shop!) : {};
    if (step === 1 && !picked.length) e.sections = 'Pick what you do.';
    if (step === 2) { if (b.name.trim().length < 2) e.name = 'Enter your business name.'; if (b.phone.replace(/\D/g, '').length < 7) e.phone = 'Enter a phone number.'; if (!/^\S+@\S+\.\S+$/.test(b.email.trim())) e.email = 'Enter an email.'; if (!b.parish) e.parish = 'Choose a parish.'; }
    setErrors(e); if (Object.keys(e).length) { showError(); return; }
    if (step === 3) { void join.run(); return; }
    set({ ...d, step: step + 1, shop: d.shop ?? (step === 2 ? newShop('Main shop', b.parish, b.phone) : null) });
  };
  const at = { steps: ['What you do', 'Business', 'Shop'], at: step }; const bar = <StepBar {...at} />; const pills = <StepPills {...at} />;
  const back = <Button disabled={join.busy} onClick={() => go(step - 1)}>Back</Button>;
  if (step === 1) return (
    <Steps title="What do you do?" bar={bar} pills={pills} onClose={onClose} bottom={<Button look="primary" onClick={next}>Next</Button>}>
      <div role="group" aria-label="What do you do?" className="grid gap-4 md:grid-cols-2 md:gap-6">{SECTIONS.map((s) => { const on = picked.includes(s.key); return (
        <label key={s.key} className={cx('card flex min-h-[132px] cursor-pointer items-center gap-4 p-4 has-focus-visible:outline-2 has-focus-visible:outline-primary md:min-h-[220px] md:flex-wrap md:content-between md:p-6', on ? 'card-hero !border-primary' : 'hover:border-control')}>
          <input type="checkbox" checked={on} onChange={() => pick(s.key)} className="sr-only" /><IconTile name={s.icon} size={34} className="!h-[72px] !w-[72px] md:!h-24 md:!w-24" />
          <span className="num min-w-0 flex-1 text-[19px] font-bold md:order-3 md:basis-full md:text-[24px]">{s.pick}</span><Icon name={on ? 'check_circle' : 'circle'} size={32} fill={on} className={cx('md:ml-auto md:self-start', on ? 'text-primary' : 'text-control')} /></label>); })}</div>
      {errors.sections ? <Notice look="out">{errors.sections}</Notice> : null}<Soon />
    </Steps>
  );
  if (step === 2) return (
    <Steps title="Your business" bar={bar} pills={pills} onClose={onClose} bottom={<>{back}<Button look="primary" onClick={next}>Next</Button></>}>
      <form noValidate onSubmit={(e) => { e.preventDefault(); next(); }} className="card grid gap-4 p-4 md:grid-cols-2 md:p-6">
        <TextField label="Business name" maxLength={80} autoComplete="organization" value={b.name} error={errors.name} onChange={(e) => putB({ name: e.target.value })} />
        <TextField label="Phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={30} value={b.phone} error={errors.phone} onChange={(e) => putB({ phone: e.target.value })} />
        <TextField label="Email" type="email" inputMode="email" autoComplete="email" maxLength={200} value={b.email} error={errors.email} onChange={(e) => putB({ email: e.target.value })} />
        <ParishField value={b.parish} error={errors.parish} onChange={(parish) => putB({ parish })} /><button type="submit" hidden />
      </form>
    </Steps>
  );
  return (
    <Steps wide title="Your shop" bar={bar} pills={pills} onClose={onClose} bottom={<>{back}<Button look="primary" busy={join.busy} onClick={next}>Finish</Button></>}>
      <ShopFields value={d.shop!} set={(shop) => set({ ...d, shop })} errors={errors} plug={<Notice look="cyan" icon="visibility">{plugLine(picked.includes('auto_parts'), picked.includes('mechanics'))}</Notice>} />{join.error && !Object.keys(join.error.fieldErrors).length ? <Notice look="out">{join.error.message}</Notice> : null}
    </Steps>
  );
}
export const Soon = () => <ul className="grid grid-cols-2 gap-3 md:gap-6">{SOON.map((s) => <li key={s.name} className="card flex flex-wrap items-center gap-3 p-4 opacity-70 md:flex-nowrap md:px-6"><Icon name={s.icon} size={24} className="text-muted" /><span className="num min-w-0 font-bold text-muted max-md:order-3 max-md:basis-full md:flex-1 md:text-[17px]">{s.name}</span><Badge>Coming soon</Badge></li>)}</ul>;
export function Joined() {
  const nav = useNavigate(); const { business, shop } = useBusiness(); const parts = does(business, 'auto_parts'); const garage = does(business, 'mechanics');
  const card = (icon: string, label: string, to: string, hero?: boolean) => <button type="button" onClick={() => nav(to)} className={`card flex min-h-[72px] items-center gap-3 p-4 text-left hover:border-primary md:flex-col md:items-start md:p-6 ${hero ? 'card-hero' : ''}`}><IconTile name={icon} /><span className="flex w-full flex-1 items-center justify-between gap-3 font-semibold">{label}<Icon name="arrow_forward" className="text-primary" /></span></button>;
  return (
    <div className="glow flex min-h-dvh flex-col items-center justify-center gap-6 px-4 py-10">
      <span className="grid h-24 w-24 place-items-center rounded-full border-2 border-primary text-primary shadow-[var(--app-shadow-glow)]"><Icon name="lock_open" size={40} /></span>
      <div className="text-center"><h1>You're in</h1><p className="mt-2 max-w-[340px] text-muted">Roam is checking your business. {parts ? 'You can set up your stock now.' : 'You can finish your shop now.'}</p></div>
      <div className="grid w-full max-w-[640px] gap-3 md:grid-cols-2 md:gap-4">{garage && shop ? card('storefront', 'Finish your shop', `/shops/${shop.id}`, true) : null}{parts ? <>{card('upload_file', 'Load a stock list', '/uploads/new', !garage)}{card('add', 'Add your first item', '/stock/new')}</> : null}</div>
      <Button onClick={() => nav('/')}>Go to Home</Button>
    </div>
  );
}
