/** Rental settings and the agreement wording (S12). */
import React, { useRef, useState } from 'react';
import { ArrowLeft, Clock, FileText, Plus, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import type { RentalSettings as S } from '../../services/rentalsService';
import { usePermissions } from '../../hooks/usePermissions';
import { useIsMobile } from '../ui/use-mobile';
import { cn } from '../ui/utils';
import { InfoTip } from '../phone/InfoTip';
import { NotOnPhone, PhoneFooter, PhoneTitle } from '../phone/PhoneFrame';
import { StateEmpty, StateError, StateLoading } from '../vehicles/maintenance-logging/maintLook';
import { btn, Busy, Card, Choices, headingFont, MoneyField, Note, Problem, roundBtn, RSheet, smallBtn, Stepper, TextField } from './rentalLook';
import { minorOf, plural, typedOf } from './rentalTime';
import { useDraft, useRental, useSave } from './rentalUse';

export function RentalSettings({ onBack }: { onBack: () => void }) {
  const { can } = usePermissions();
  const read = useRental('settings');
  if (!can('rentals.settings')) return <><PhoneTitle title="Rental settings" onBack={onBack} /><StateEmpty icon="lock" title="You can't change these" message="Ask the owner." /></>;
  if (read.isPending) return <><PhoneTitle title="Rental settings" onBack={onBack} /><StateLoading label="Loading settings" /></>;
  if (!read.data) return <><PhoneTitle title="Rental settings" onBack={onBack} /><StateError title="The settings didn't load" message={read.error?.message} onRetry={() => void read.refetch()} /></>;
  return <Form key={read.data.version} s={read.data} onBack={onBack} />;
}

function Form({ s, onBack }: { s: S; onBack: () => void }) {
  const phone = useIsMobile();
  const [f, set, forget] = useDraft(`settings:${s.version}`, () => ({
    freeMinutes: s.freeMinutes, gapHours: s.gapHours, missedHours: s.missedHours, minAge: s.minAge, keepDepositDays: s.keepDepositDays, fuel: s.fuelLitreMinor == null ? '' : typedOf(s.fuelLitreMinor), cancel: typedOf(s.cancelFeeMinor), noShow: typedOf(s.noShowFeeMinor),
    agreementText: s.agreementText, companyName: s.companyName ?? '', companyPhone: s.companyPhone ?? '',
  }));
  const [gct, setGct] = useState<'yes' | 'no'>(s.gctRegistered ? 'yes' : 'no'), [writing, setWriting] = useState(false);
  const { save, busy, error } = useSave('settings_save');
  const err = (k: string) => (error?.field === k ? error.message : null);
  const go = async () => {
    const out = await save({ version: s.version, freeMinutes: f.freeMinutes, gapHours: f.gapHours, missedHours: f.missedHours, minAge: f.minAge, keepDepositDays: f.keepDepositDays, fuelLitreMinor: f.fuel.trim() ? minorOf(f.fuel) : null, cancelFeeMinor: minorOf(f.cancel || '0'), noShowFeeMinor: minorOf(f.noShow || '0'), agreementText: f.agreementText, companyName: f.companyName, companyPhone: f.companyPhone, gctRegistered: gct === 'yes' });
    if (!out) return;
    forget();
    toast.success('Settings saved.');
    setWriting(false);
  };
  const bad = [f.fuel, f.cancel, f.noShow].some((v) => v.trim() && minorOf(v) === null);
  const main = <button type="button" className={cn(btn.primary, phone && 'w-full')} disabled={busy || bad || gct === 'yes'} onClick={() => void go()}><Busy on={busy}>Save settings</Busy></button>;
  const step = 'min-h-[56px] border-b border-[#f1f3f9] py-1.5 last:border-b-0';
  return (
    <div className="mx-auto max-w-[1100px] space-y-5" data-testid="rental-settings">
      <PhoneTitle title="Rental settings" onBack={onBack} nav={false} />
      <NotOnPhone><div className="flex items-center gap-4"><button type="button" aria-label="Back" className={roundBtn} onClick={onBack}><ArrowLeft className="h-5 w-5" aria-hidden /></button><h1 className="flex-1 text-[32px] font-extrabold leading-10" style={headingFont}>Rental settings</h1>{main}</div></NotOnPhone>
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Card title={<span className="flex items-center gap-3"><span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#e0e7ff] text-[#4338ca]"><Clock className="h-5 w-5" /></span>Time</span>}>
          <Stepper className={step} label="Free time after the return time" value={f.freeMinutes} min={0} max={720} step={15} show={(n) => (n < 60 ? `${n} min` : n % 60 ? `${Math.floor(n / 60)} h ${n % 60} min` : plural(n / 60, 'hour'))} onChange={(freeMinutes) => set({ freeMinutes })} />
          <Stepper className={step} label="Kept free between rentals" value={f.gapHours} min={0} max={72} show={(n) => plural(n, 'hour')} onChange={(gapHours) => set({ gapHours })} />
          <Stepper className={step} label="Car let go after a missed pickup" value={f.missedHours} min={1} max={168} show={(n) => plural(n, 'hour')} onChange={(missedHours) => set({ missedHours })} />
        </Card>
        <Card title={<span className="flex items-center gap-3"><span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#e0f2fe] text-[#0369a1]"><Wallet className="h-5 w-5" /></span>Renters and money</span>}>
          <Stepper className={step} label="Youngest renter" value={f.minAge} min={17} max={99} show={(n) => plural(n, 'year')} onChange={(minAge) => set({ minAge })} />
          <Stepper className={step} label="Keep the deposit for late tolls" value={f.keepDepositDays} min={0} max={60} show={(n) => plural(n, 'day')} onChange={(keepDepositDays) => set({ keepDepositDays })} />
          <div className="mt-4 grid gap-4 sm:grid-cols-2"><MoneyField label="Fuel price a litre" value={f.fuel} onChange={(fuel) => set({ fuel })} error={err('fuelLitreMinor')} /><MoneyField label="Usual fee if cancelled" value={f.cancel} onChange={(cancel) => set({ cancel })} error={err('cancelFeeMinor')} /><MoneyField label="Usual fee if not picked up" value={f.noShow} onChange={(noShow) => set({ noShow })} error={err('noShowFeeMinor')} /></div>
        </Card>
        <Card title={<span className="flex items-center gap-3"><span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#ede9fe] text-[#6d28d9]"><FileText className="h-5 w-5" /></span>Agreement</span>}>
          <div className="space-y-4"><TextField label="Company name" value={f.companyName} onChange={(companyName) => set({ companyName })} maxLength={160} error={err('companyName')} /><TextField label="Company phone" type="tel" value={f.companyPhone} onChange={(companyPhone) => set({ companyPhone })} maxLength={40} error={err('companyPhone')} />
            <div className="flex items-center gap-3 rounded-2xl bg-[#f7f8fd] p-3.5"><FileText className="h-5 w-5 text-[#4338ca]" aria-hidden /><span className="min-w-0 flex-1 text-[15px] font-bold">Wording<span className={cn('block text-[13px] font-semibold', f.agreementText.trim() ? 'text-[#047857]' : 'text-[#be123c]')}>{f.agreementText.trim() ? (f.agreementText === s.agreementText ? `Version ${s.agreementVersion}` : 'Changed, not saved') : 'Needed before a car goes out'}</span></span><button type="button" className={smallBtn} onClick={() => setWriting(true)}>{f.agreementText.trim() ? 'Change' : 'Write it'}</button></div>
          </div>
        </Card>
        <Card title="Tax" right={<InfoTip label="About GCT">GCT on rentals isn't built yet. Ask before you register, so the bills are right from the first day.</InfoTip>}>
          <Choices label="Registered for GCT?" value={gct} onChange={setGct} items={[{ id: 'yes', name: 'Yes' }, { id: 'no', name: 'No' }]} />
          {gct === 'yes' ? <div className="mt-3"><Note role="alert" tone="amber">Bills with GCT aren't ready yet, so this can't be saved.</Note></div> : null}
        </Card>
      </div>
      <Problem fail={error && !error.field ? error : null} onRetry={() => void go()} />
      {phone ? <PhoneFooter>{main}</PhoneFooter> : null}
      {writing ? <Wording text={f.agreementText} busy={busy} onChange={(agreementText) => set({ agreementText })} onClose={() => setWriting(false)} onSave={() => void go()} fail={error} /> : null}
    </div>
  );
}

const GAPS: Record<string, string> = { '{Renter name}': 'Devon Pryce', '{Car}': 'Toyota Voxy 2017, 6218FY', '{Dates}': 'Sat 9 Jan 2027, 10:00 AM to Sat 16 Jan 2027, 10:00 AM', '{Price}': 'J$38,500 for 7 days', '{Deposit}': 'J$25,000' };
function Wording({ text, onChange, onClose, onSave, busy, fail }: { text: string; onChange: (v: string) => void; onClose: () => void; onSave: () => void; busy: boolean; fail: Parameters<typeof Problem>[0]['fail'] }) {
  const [view, setView] = useState<'write' | 'look'>('write'), box = useRef<HTMLDivElement>(null);
  const put = (gap: string) => {
    const t = box.current?.querySelector('textarea');
    const a = t?.selectionStart ?? text.length, b = t?.selectionEnd ?? a;
    onChange(text.slice(0, a) + gap + text.slice(b));
    requestAnimationFrame(() => { t?.focus(); t?.setSelectionRange(a + gap.length, a + gap.length); });
  };
  return (
    <RSheet full wide title="Agreement" icon={FileText} busy={busy} onClose={onClose} testId="agreement-wording" footer={<><button type="button" className={btn.secondary} disabled={busy} onClick={onClose}>Back</button><button type="button" className={btn.primary} disabled={busy || !text.trim()} onClick={onSave}><Busy on={busy}>Save wording</Busy></button></>}>
      <Choices hideLabel label="View" value={view} onChange={setView} items={[{ id: 'write', name: 'Write' }, { id: 'look', name: 'Preview' }]} />
      {view === 'write' ? <div ref={box} className="space-y-3"><div><div className="mb-2 flex items-center gap-1 text-[14px] font-semibold">Add a gap<InfoTip label="About gaps">A gap is filled in for each rental when the renter signs.</InfoTip></div><div className="flex flex-wrap gap-2">{Object.keys(GAPS).map((g) => <button key={g} type="button" className={cn(smallBtn, '!rounded-full')} onClick={() => put(g)}><Plus className="h-4 w-4" aria-hidden />{g.slice(1, -1)}</button>)}</div></div><TextField label="Wording" value={text} onChange={onChange} rows={14} maxLength={40000} /></div>
        : <div className="whitespace-pre-wrap rounded-2xl border border-[#e2e6f0] bg-white p-5 text-[15px] leading-7">{text.trim() ? text.split(/(\{[^{}]+\})/).map((x, i) => (GAPS[x] ? <mark key={i} className="rounded bg-[#e0e7ff] px-1 text-[#3730a3]">{GAPS[x]}</mark> : <React.Fragment key={i}>{x}</React.Fragment>)) : 'Nothing written yet.'}</div>}
      <Note tone="amber">Have a lawyer read this before your first real rental.</Note>
      <Problem fail={fail} onRetry={onSave} />
    </RSheet>
  );
}
