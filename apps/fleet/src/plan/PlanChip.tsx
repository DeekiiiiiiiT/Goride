/** In the title bar: "Look only" and why (screen F6), and on a computer the reminder that the free days end. */
import React, { useState } from 'react';
import { btn, MoneyPopup } from '../components/money/moneyLook';
import { Popover, PopoverContent, PopoverTrigger } from '../components/ui/popover';
import { OPEN_SETTINGS_TAB_EVENT } from '../components/settings/settingsEvents';
import type { PageAlert } from '../components/phone/PhoneFrame';
import { cn } from '../components/ui/utils';
import { usePermissions } from '../hooks/usePermissions';
import { Can, Sym } from './AskPlan';
import { jmd, plainDay } from './planLook';
import { inApp, useMine, usePlan } from './PlanContext';

type Go = ((page: string) => void) | undefined;
export function openChoose(onNavigate: Go) {
  onNavigate?.('settings');
  window.history.replaceState({ page: 'settings' }, '', '/settings?tab=choose');
  window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_TAB_EVENT, { detail: 'choose' }));
}
/** One bill, or all of them. */
export function openBills(onNavigate: Go, id?: string) {
  onNavigate?.('settings');
  window.history.replaceState({ page: 'settings' }, '', `/settings?tab=bills${id ? `&bill=${encodeURIComponent(id)}` : ''}`);
  window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_TAB_EVENT, { detail: 'bills' }));
}
type Told = PageAlert & { chip: string };
/** The owner is told 7 days before the free days end, on the last one, and 7 days after, until they choose. About a bill too, and a year that ends. */
export function usePlanReminder(onNavigate: Go): Told | null {
  const owner = usePermissions().role === 'fleet_owner', plan = usePlan();
  const { data: mine } = useMine(owner && (plan.free || (plan.tells && !inApp())) && !plan.lookOnly);
  const bills = mine?.bills, bill = bills?.oldest, ends = mine?.yearEnds;
  const month = (bills?.next?.minor ?? 0) - (bills?.waitingMinor ?? 0); // without what is only on the next one
  if (owner && !plan.lookOnly && !inApp() && bills && bill?.notice) {
    const late = bill.state === 'late', several = bills.late > 1;
    return { id: 'bill', chip: late ? 'Bill late' : 'Bill due', title: late ? `${jmd(bills.lateMinor)} is late. Pay by ${plainDay(bills.lateUntil ?? bill.until)} to keep adding to your fleet` : `${jmd(bill.needMinor)} is due ${plainDay(bill.dueOn)}`, tone: late ? 'danger' : 'warning', icon: 'receipt_long', actionLabel: several ? 'See the bills' : 'See the bill', onAction: () => openBills(onNavigate, several ? undefined : bill.id) };
  }
  if (owner && !plan.lookOnly && !inApp() && ends) return { id: 'year-ends', chip: 'Year ends', title: `Your year ends on ${plainDay(ends)}.${month > 0 ? ` Then ${jmd(month)} a month` : ''}`, tone: 'warning', icon: 'schedule', actionLabel: 'Pay for another year', onAction: () => openChoose(onNavigate) };
  const t = mine?.trial;
  if (!owner || !plan.free || plan.lookOnly || !t?.notice || t.picked || t.level) return null;
  const title = t.daysLeft > 0 ? `Your free days end on ${plainDay(t.endsOn)}` : t.until ? `Your free days are over. Choose by ${plainDay(t.until)}` : 'Your free days are over';
  return { id: 'free-days', chip: 'Free days', title, tone: 'warning', icon: 'schedule', ...(inApp() ? {} : { actionLabel: 'Choose a package', onAction: () => openChoose(onNavigate) }) };
}

const face = 'inline-flex min-h-12 shrink-0 items-center lg:min-h-11';
const inner = 'inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full bg-amber-100 px-3 text-[13px] font-bold text-amber-900 dark:bg-amber-950/60 dark:text-amber-200';

export function LookOnlyChip({ onNavigate }: { onNavigate: Go }) {
  const { lookOnly, lookAlso } = usePlan();
  const owner = usePermissions().role === 'fleet_owner';
  const [open, setOpen] = useState(false);
  const picks = owner && !inApp(), late = lookOnly === 'late';
  const { data: mine } = useMine(open && picks && late);
  if (!lookOnly) return null;
  const owed = mine?.bills, several = (owed?.late ?? 0) > 1;
  const why = { stopped: 'Your plan has stopped.', pick: 'Your free days are over.', late: several ? `${owed!.late} bills are late. Pay them all to carry on.` : 'A bill is late. Pay it to carry on.' };
  return (
    <>
      <button type="button" aria-haspopup="dialog" data-testid="look-only" onClick={() => setOpen(true)} className={face}><span className={inner}><Sym name="visibility" className="!text-[16px] max-lg:!hidden" />Look only</span></button>
      {open ? (
        <MoneyPopup
          open
          onOpenChange={() => setOpen(false)}
          roomy
          title="Look only"
          footer={<><button type="button" className={btn.secondary} onClick={() => setOpen(false)}>Close</button>{!picks ? null : late ? <button type="button" className={btn.primary} onClick={() => { setOpen(false); openBills(onNavigate, several ? undefined : owed?.oldest?.id); }}>{several ? 'See the bills' : 'See the bill'}</button> : <button type="button" className={btn.primary} onClick={() => { setOpen(false); openChoose(onNavigate); }}>Choose a package</button>}</>}
        >
          <div className="space-y-3">
            <p className="pb-2 text-[16px] font-semibold text-[#0b1026] dark:text-slate-100">{`${late && !picks ? 'A bill is late.' : why[lookOnly]}${late && lookAlso && owner ? ' Then choose a package.' : ''}${owner ? '' : ' Ask your owner.'}`}</p>
            <Can>See and export everything</Can>
            <Can>Finish weeks that had already begun</Can>
            <Can not>Add or change anything else</Can>
          </div>
        </MoneyPopup>
      ) : null}
    </>
  );
}

/** Computer only: a phone and a tablet have it behind the bell. */
export function ReminderChip({ onNavigate }: { onNavigate: Go }) {
  const note = usePlanReminder(onNavigate);
  const [open, setOpen] = useState(false);
  if (!note) return null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild><button type="button" data-testid="free-days" className={face}><span className={inner}><Sym name={note.icon ?? 'schedule'} className="!text-[16px]" />{note.chip}</span></button></PopoverTrigger>
      <PopoverContent align="end" aria-label={note.chip} className="w-[340px] space-y-4 rounded-3xl border-[#e9ecf5] bg-white p-5 shadow-[0_24px_48px_-20px_rgba(79,70,229,0.45)] dark:border-slate-700 dark:bg-slate-900">
        <p className="text-[16px] font-semibold leading-6 text-[#0b1026] dark:text-slate-100">{note.title}</p>
        {note.onAction ? <button type="button" className={cn(btn.primary, 'w-full')} onClick={() => { setOpen(false); note.onAction?.(); }}>{note.actionLabel}</button> : null}
      </PopoverContent>
    </Popover>
  );
}
