/** The owner asks Roam to call about a package of their own. No price here: Roam agrees it with them. */
import React, { useId, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { MoneyPopup, btn, inputCls, labelCls } from '../components/money/moneyLook';
import { useAuth } from '../components/auth/AuthContext';
import { askPlan, type Mine } from './planClient';
import { Sym, Tile } from './AskPlan';
import { MINE_KEY } from './PlanContext';

type Form = { contactName: string; phone: string; vehicles: string; note: string };
const phoneRight = (v: string) => /^[0-9+() .-]+$/.test(v.trim()) && /^\d{7,15}$/.test(v.replace(/\D/g, ''));

export function ContactSales({ mine, onClose }: { mine: Mine; onClose: () => void }) {
  const { user } = useAuth();
  const meta = (user?.user_metadata ?? {}) as { name?: string; full_name?: string };
  const qc = useQueryClient();
  const id = useId();
  const [form, setForm] = useState<Form>({ contactName: (meta.name || meta.full_name || '').slice(0, 80), phone: mine.contactPhone ?? '', vehicles: mine.total?.cars ? String(mine.total.cars) : '', note: '' });
  const [bad, setBad] = useState<Partial<Record<keyof Form, string>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const key = useRef(crypto.randomUUID()); // pressed again after the signal dropped: the same ask, once. Typed something else: a new one
  const put = (k: keyof Form, v: string) => { setForm({ ...form, [k]: v }); setBad({ ...bad, [k]: undefined }); setError(null); key.current = crypto.randomUUID(); };
  const send = async () => {
    const cars = Number(form.vehicles);
    const wrong: typeof bad = {
      ...(form.contactName.trim() ? {} : { contactName: 'Who should we ask for?' }),
      ...(phoneRight(form.phone) ? {} : { phone: 'Type a phone number we can call.' }),
      ...(cars >= 1 && cars <= 100_000 ? {} : { vehicles: 'How many vehicles do you have?' }),
    };
    setBad(wrong);
    const first = (['contactName', 'phone', 'vehicles'] as const).find((k) => wrong[k]);
    if (first) return void document.getElementById(`${id}-${first}`)?.focus();
    setBusy(true);
    setError(null);
    try {
      await askPlan(key.current, 'contact_sales', { contactName: form.contactName.trim(), phone: form.phone.trim(), vehicles: cars, ...(form.note.trim() ? { note: form.note.trim() } : {}) });
      setSent(true);
      void qc.invalidateQueries({ queryKey: MINE_KEY });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  if (sent) {
    return (
      <MoneyPopup open onOpenChange={onClose} title="We have your request" footer={<button type="button" className={btn.primary} onClick={onClose}>Done</button>}>
        <div className="flex flex-col items-center gap-4 text-center">
          <span className="relative">
            <Tile feature="custom" size={88} className="!rounded-[24px] [&>span]:!text-[44px]" />
            <span aria-hidden className="absolute -right-3 -top-2 inline-flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-[#059669] text-white dark:border-slate-900"><Sym name="check" className="!text-[18px]" /></span>
          </span>
          <p className="text-[16px] text-[#475569] dark:text-slate-300">Roam will call you.</p>
        </div>
      </MoneyPopup>
    );
  }
  const field = (k: Exclude<keyof Form, 'note'>, label: string, more: React.InputHTMLAttributes<HTMLInputElement>) => (
    <div>
      <label htmlFor={`${id}-${k}`} className={labelCls}>{label}</label>
      <input {...more} id={`${id}-${k}`} className={inputCls} value={form[k]} aria-invalid={!!bad[k] || undefined} aria-describedby={bad[k] ? `${id}-${k}-bad` : undefined} onChange={(e) => put(k, k === 'vehicles' ? e.target.value.replace(/\D/g, '') : e.target.value)} />
      {bad[k] ? <p id={`${id}-${k}-bad`} role="alert" className="mt-1.5 flex items-center gap-1.5 text-[14px] font-semibold text-[#be123c]"><Sym name="error" className="!text-[18px]" />{bad[k]}</p> : null}
    </div>
  );
  return (
    <MoneyPopup
      open
      onOpenChange={(o) => (!o && !busy ? onClose() : undefined)}
      title={mine.custom ? 'Contact Roam' : 'Contact sales'}
      footer={
        <>
          <button type="button" className={btn.secondary} onClick={onClose} disabled={busy}>Not now</button>
          <button type="button" className={btn.primary} onClick={() => void send()} disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}{busy ? 'Sending…' : 'Send'}</button>
        </>
      }
    >
      <div className="space-y-5">
        {field('contactName', 'Your name', { autoComplete: 'name', maxLength: 80 })}
        {field('phone', 'Phone', { type: 'tel', inputMode: 'tel', autoComplete: 'tel', maxLength: 30 })}
        {field('vehicles', 'Number of vehicles', { inputMode: 'numeric', maxLength: 6 })}
        <div>
          <label htmlFor={`${id}-note`} className={labelCls}>What do you need?</label>
          <textarea id={`${id}-note`} rows={3} className={`${inputCls} !h-auto min-h-[96px] py-3`} value={form.note} maxLength={500} onChange={(e) => put('note', e.target.value)} placeholder="You can leave this empty" />
        </div>
        {error ? <p role="alert" className="rounded-2xl bg-[#fff1f2] px-4 py-3 text-[15px] text-[#be123c]">{error}</p> : null}
      </div>
    </MoneyPopup>
  );
}
