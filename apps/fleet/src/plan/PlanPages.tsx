/** A page whose feature isn't in the plan, or is view only (screens 5 to 8). */
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoneyPopup, btn, headingFont } from '../components/money/moneyLook';
import { Chip } from '../components/settings/settingsLook';
import { PhoneActions, PhoneFooter, PhoneTitle } from '../components/phone/PhoneFrame';
import { useIsMobile } from '../components/ui/use-mobile';
import { usePermissions } from '../hooks/usePermissions';
import { lookOf } from './planLook';
import { AskPlan, askedFor, Gets, Sym, Tile, wordsOf } from './AskPlan';
import { pageTitle } from './pageFeatures';
import { PlanPage, useMine, usePlan } from './PlanContext';

const NAMES: Record<string, string> = {
  fuel: 'Fuel', tolls: 'Tolls', driver_pay: 'Driver pay', expenses: 'Expenses', maintenance: 'Maintenance', inventory: 'Inventory', bank_cards: 'Bank & Cards', statements: 'Statements', rental: 'Rental', tracking: 'Tracking',
  trip_analytics: 'Trip Analytics', driver_analytics: 'Driver Analytics', vehicle_analytics: 'Vehicle Analytics', fuel_integrity: 'Fuel Integrity', fuel_analytics: 'Fuel Analytics',
};
const PARENT: Record<string, string> = { fuel_integrity: 'fuel', fuel_analytics: 'fuel' };
export const featureName = (key: string) => NAMES[key] ?? key;

/** Wraps every page: shows it, shows it to look at only, or says it isn't in the plan. */
export function PlanGate({ page, onHome, children }: { page: string; onHome: () => void; children: React.ReactNode }) {
  const plan = usePlan();
  const of = plan.pageOf(page);
  if (of?.state === 'off') return <NotInPlan page={page} feature={PARENT[of.feature] && !plan.has(PARENT[of.feature]) ? PARENT[of.feature] : of.feature} onHome={onHome} />;
  return (
    <PlanPage value={of?.state ?? null}>
      {children}
      {of?.state === 'view' ? <ViewOnly key={page} feature={of.feature} /> : null}
    </PlanPage>
  );
}

function NotInPlan({ page, feature, onHome }: { page: string; feature: string; onHome: () => void }) {
  const phone = useIsMobile();
  const owner = usePermissions().role === 'fleet_owner';
  const { data: mine } = useMine();
  const [asking, setAsking] = useState(false);
  const mineFeature = mine?.features.find((f) => f.key === feature);
  const name = mineFeature?.name ?? featureName(feature);
  const title = pageTitle(page, name);
  const main = askedFor(mine, feature) ? <Chip tone="amber" icon={<Sym name="schedule" className="!text-[16px]" />}>Asked</Chip> : mineFeature?.offered === false ? null : (
    <button type="button" className={btn.primary} onClick={() => setAsking(true)}>{owner ? 'Ask for this' : 'Ask your owner'}</button>
  );
  const home = <button type="button" className={btn.secondary} onClick={onHome}>Back to dashboard</button>;
  return (
    <div data-testid="not-in-plan">
      <PhoneTitle title={title} onBack={onHome} level={1} />
      {phone ? null : <h1 className="text-[36px] font-extrabold leading-[44px] tracking-[-0.02em] text-[#0b1026] dark:text-slate-50" style={headingFont}>{title}</h1>}
      <section className="mx-auto mt-6 max-w-[600px] rounded-[24px] border border-[#eef0f6] bg-white px-6 py-8 shadow-[0_20px_40px_-20px_rgba(79,70,229,0.25)] md:mt-12 md:py-10 dark:border-slate-800 dark:bg-slate-900">
        <OpenToolbox feature={feature} />
        <h2 className="mt-6 text-center text-[20px] font-bold leading-7 text-[#0b1026] md:text-[26px] md:leading-8 dark:text-slate-50" style={headingFont}>{`${name} isn’t in your plan`}</h2>
        <div className="mx-auto mt-6 w-fit"><Gets list={wordsOf({ key: feature, words: mineFeature?.words }).gets} /></div>
        {phone ? null : <div className="mt-8 flex flex-wrap items-center justify-center gap-3">{main}{home}</div>}
      </section>
      {phone ? <PhoneFooter><div className="flex flex-col items-stretch gap-3 [&>span]:self-center">{home}{main}</div></PhoneFooter> : null}
      {asking ? <AskPlan ask={{ kind: 'feature', feature }} name={name} onClose={() => setAsking(false)} /> : null}
    </div>
  );
}

/** An open toolbox with one glowing empty slot, and the tool that fits it floating above. */
function OpenToolbox({ feature }: { feature: string }) {
  const { ink, tint } = lookOf(feature);
  return (
    <div aria-hidden className="relative mx-auto h-[150px] w-[200px]">
      <svg viewBox="0 0 200 110" className="absolute inset-x-0 bottom-0 w-full">
        <ellipse cx="100" cy="104" rx="88" ry="6" fill="#e0e7ff" />
        <path d="M34 34 L50 12 H150 L166 34 Z" fill="#e0e7ff" />
        <rect x="18" y="32" width="164" height="68" rx="16" fill="#f5f6fe" stroke="#c7d2fe" strokeWidth="2" />
        <rect x="32" y="48" width="36" height="36" rx="10" fill="#e0f2fe" />
        <rect x="132" y="48" width="36" height="36" rx="10" fill="#ede9fe" />
        <rect x="78" y="44" width="44" height="44" rx="12" fill={tint} stroke={ink} strokeWidth="2" strokeDasharray="5 4" />
      </svg>
      <span className="absolute left-1/2 top-0 -translate-x-1/2"><Tile feature={feature} size={60} className="shadow-[0_12px_24px_-8px_rgba(15,23,42,0.3)]" /></span>
    </div>
  );
}

/** The chip beside the page's name; it says what view only means. */
function ViewOnly({ feature }: { feature: string }) {
  const phone = useIsMobile();
  const owner = usePermissions().role === 'fleet_owner';
  const [open, setOpen] = useState<'says' | 'ask' | null>(null);
  const [beside, setBeside] = useState<HTMLElement | null>(null);
  const mark = useRef<HTMLSpanElement>(null);
  const { data: mine } = useMine();
  // The page draws its own name, sometimes after it loads: the chip goes right beside it.
  useEffect(() => {
    if (phone) return;
    const root = mark.current?.parentElement;
    if (!root) return;
    let spot: HTMLElement | null = null;
    const put = () => {
      const h1 = root.querySelector('h1');
      if (!h1 || (spot?.isConnected && spot.previousSibling === h1)) return;
      spot?.remove();
      spot = document.createElement('span');
      spot.className = 'ml-3 inline-flex align-middle';
      h1.style.display = 'inline-block';
      h1.after(spot);
      setBeside(spot);
    };
    put();
    const watch = new MutationObserver(put);
    watch.observe(root, { childList: true, subtree: true });
    return () => {
      watch.disconnect();
      spot?.remove();
      setBeside(null);
    };
  }, [phone]);
  const name = featureName(feature);
  const low = name.toLowerCase();
  // On a phone the page's name needs the room, so it is the eye alone.
  const chip = phone ? (
    <button type="button" aria-label="View only" aria-haspopup="dialog" onClick={() => setOpen('says')} className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-[#e0f2fe] text-[#0369a1]"><Sym name="visibility" /></button>
  ) : (
    <button type="button" aria-haspopup="dialog" onClick={() => setOpen('says')} className="inline-flex min-h-[44px] items-center rounded-full">
      <Chip tone="sky" icon={<Sym name="visibility" className="!text-[16px]" />}>View only</Chip>
    </button>
  );
  const asked = askedFor(mine, feature);
  return (
    <>
      <span ref={mark} hidden />
      {phone ? <PhoneActions>{chip}</PhoneActions> : beside ? createPortal(chip, beside) : null}
      {open === 'says' ? (
        <MoneyPopup
          open
          onOpenChange={() => setOpen(null)}
          title="View only"
          footer={
            <>
              <button type="button" className={btn.secondary} onClick={() => setOpen(null)}>Close</button>
              {asked ? null : <button type="button" className={btn.primary} onClick={() => setOpen('ask')}>{owner ? `Ask for ${name}` : 'Ask your owner'}</button>}
            </>
          }
        >
          <div className="space-y-3">
            <span aria-hidden className="mx-auto mb-2 flex h-14 w-14 items-center justify-center rounded-full bg-[#e0f2fe] text-[#0284c7]"><Sym name="visibility" className="!text-[28px]" /></span>
            <p className="flex items-center gap-3 rounded-2xl bg-[#f5f6fe] p-4 text-[15px] text-[#0b1026] dark:bg-slate-800/60 dark:text-slate-100"><Sym name="check_circle" className="text-[#059669]" />{`See and export old ${low} records`}</p>
            <p className="flex items-center gap-3 rounded-2xl bg-[#f5f6fe] p-4 text-[15px] text-[#0b1026] dark:bg-slate-800/60 dark:text-slate-100"><Sym name="close" className="text-[#64748b]" />{`Add or change ${low}`}</p>
            {asked ? <p className="text-center"><Chip tone="amber" icon={<Sym name="schedule" className="!text-[16px]" />}>Asked</Chip></p> : null}
          </div>
        </MoneyPopup>
      ) : null}
      {open === 'ask' ? <AskPlan ask={{ kind: 'feature', feature }} name={name} onClose={() => setOpen(null)} /> : null}
    </>
  );
}
