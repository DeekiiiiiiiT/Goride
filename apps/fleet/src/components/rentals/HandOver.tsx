/** Giving the car to the renter, in six steps (S5). Every step is kept on the device and sent when there is signal. */
import React, { useEffect, useState } from 'react';
import { Check as Tick, ChevronDown, CircleX, KeyRound, RotateCcw, Share2, ShieldCheck } from 'lucide-react';
import type { Rental, RentalCheck } from '../../services/rentalsService';
import { usePermissions } from '../../hooks/usePermissions';
import { cn } from '../ui/utils';
import { PhoneFooter, PhoneTitle } from '../phone/PhoneFrame';
import { useIsMobile } from '../ui/use-mobile';
import { StateError, StateLoading } from '../vehicles/maintenance-logging/maintLook';
import { JobPass, KmFuelStep, MarksStep, newPic, NextPhoto, PhotosStep, Waiting } from './CarCheckSteps';
import { changeCheck, endCheck, send, sixTaken, useCheck, type Draft } from './checkStore';
import { JobFrame } from './JobFrame';
import { HowPaid, noPaid, paidData, paidReady } from './RentalMoneySheets';
import { sharePaper } from './sharePaper';
import { SignPad } from './SignPad';
import { btn, Busy, cardCls, Checks, headingFont, Initials, MoneyField, Note, Pass, Problem, ReasonField, Row, RSheet, smallBtn, StatusChip, Tag } from './rentalLook';
import { dateText, initials, minorOf, money, rNumber, today, typedOf } from './rentalTime';
import { openRentals, useRental, useSave } from './rentalUse';

const STEPS = ['Papers', 'Photos', 'Km and fuel', 'Marks', 'Money', 'Sign'];
const age = (birth: string) => { const t = today(); return +t.slice(0, 4) - +birth.slice(0, 4) - (t.slice(5) < birth.slice(5) ? 1 : 0); };

export function HandOver({ rental: r, onClose, onOpenCar }: { rental: Rental; onClose: () => void; onOpenCar?: () => void }) {
  const { can } = usePermissions();
  const phone = useIsMobile();
  const job = useCheck(r, r.car.id, 'out'), c = job.check;
  const checks = useRental('checks', { rentalId: r.id }, { every: 60_000 });
  const agreement = useRental('agreement', { id: r.id });
  const { save, busy, error, clearError } = useSave('hand_over');
  const [done, setDone] = useState(false), [sending, setSending] = useState(false);
  // Kept on the device, so the renter can still read and sign with no signal.
  useEffect(() => { if (agreement.data && c && c.agreement?.textMark !== agreement.data.textMark) changeCheck(job.key, { agreement: agreement.data }, true); }, [agreement.data, c, job.key]);
  const terms = agreement.data ?? c?.agreement;
  if (done) return <HandedOver rental={r} onClose={onClose} />;
  if (!c) return <StateLoading label="Opening the hand over" />;
  const step = Math.min(6, c.step), list = checks.data?.checks ?? [];
  const stops = list.filter((x) => x.level === 'stop'), hard = stops.filter((x) => !(x.passable && can('rentals.override')));
  const allow = c.draft.allow ?? '';
  const setDraft = (d: Partial<Draft>) => job.change((x) => ({ draft: { ...x.draft, ...d } }));
  const owed = Math.max(0, r.money.owedMinor), need = Math.max(0, r.depositDueMinor - r.money.depositHeldMinor), money_ = can('rentals.money');
  const rent = c.draft.rental ?? { on: true, amount: typedOf(owed), paid: noPaid }, dep = c.draft.deposit ?? { on: true, amount: typedOf(need), paid: noPaid };
  const rentMinor = money_ && owed ? minorOf(rent.amount || '0') : 0, depMinor = money_ && need ? minorOf(dep.amount || '0') : 0;
  const shortDeposit = need > 0 && (depMinor ?? 0) < need;
  const moneyOk = rentMinor !== null && depMinor !== null && rentMinor <= owed && (!rentMinor || paidReady(rent.paid)) && (!depMinor || paidReady(dep.paid)) && (!shortDeposit || (can('rentals.override') && Boolean(allow.trim())));
  const signedBy = (id: string) => c.signed.find((s) => s.renterId === id && (!terms || s.textMark === terms.textMark));
  const allSigned = r.drivers.every((d) => signedBy(d.id));
  // With no signal the papers can't be looked up; the server checks them again before the car goes.
  const papersOk = checks.data ? !hard.length && (!stops.length || Boolean(allow.trim())) : checks.isError;
  const ready: Record<number, boolean> = { 1: papersOk, 2: sixTaken(c), 3: Boolean(c.km) && c.fuel !== null, 4: true, 5: moneyOk, 6: allSigned && Boolean(terms?.ready) };
  const canOpen = (n: number) => Array.from({ length: n - 1 }, (_, i) => ready[i + 1]).every(Boolean);
  const to = (n: number) => { clearError(); job.change({ step: n }); };
  const finish = async () => {
    setSending(true);
    const sent = await send(job.key);
    setSending(false);
    if (!sent) return;
    const payments = [
      ...(rentMinor ? [{ purpose: 'rental', amountMinor: rentMinor, ...paidData(rent.paid), paidOn: today() }] : []),
      ...(depMinor ? [{ purpose: 'deposit', amountMinor: depMinor, ...paidData(dep.paid), paidOn: today() }] : []),
    ];
    const out = await save({ id: r.id, version: r.version, payments, ...(allow.trim() ? { overrideReason: allow } : {}) });
    if (!out) return;
    setDone(true);
    void endCheck(job.key);
  };
  const next = step === 2 && !ready[2] ? <NextPhoto check={c} change={job.change} />
    : step < 6 ? <button type="button" className={btn.primary} disabled={!ready[step]} onClick={() => to(step + 1)}>Next</button>
      : <button type="button" className={btn.primary} disabled={busy || sending || !canOpen(6) || !ready[6]} onClick={() => void finish()}><Busy on={busy || sending}><KeyRound className="h-5 w-5" aria-hidden />Hand over car</Busy></button>;
  const pass = <Pass car={r.car} chip={<Tag tone="indigo">{rNumber(r.number)}</Tag>} startAt={r.startAt} dueAt={r.dueAt} days={r.days}><div className="flex items-center gap-3"><Initials className="h-10 w-10">{initials(r.renter.name)}</Initials><span className="text-[16px] font-bold">{r.renter.name}</span></div></Pass>;
  const serverChecks = (error?.more.checks ?? []) as RentalCheck[];

  return (
    <JobFrame title="Hand over" testId="hand-over" steps={STEPS} step={step} canOpen={canOpen} onStep={to} onClose={onClose} back={step > 1 ? () => to(step - 1) : undefined} next={next} pass={pass} under={step === 1 ? <JobPass rental={r} /> : null}
      extra={step === 5 && money_ ? <Row label="Taking today" big>{money((rentMinor ?? 0) + (depMinor ?? 0))}</Row> : null}>
      <Waiting on={job.waiting} problem={job.problem?.message} />
      {step === 1 ? <Papers rental={r} checks={checks.data?.checks} papers={checks.data?.papers} failed={checks.isError ? checks.error.message : null} onRetry={() => void checks.refetch()} allow={allow} onAllow={(v) => setDraft({ allow: v })} canAllow={can('rentals.override')} onOpenCar={onOpenCar} />
        : step === 2 ? <PhotosStep check={c} change={job.change} />
          : step === 3 ? <><h2 className="text-[20px] font-bold leading-7" style={headingFont}>Km and fuel</h2><KmFuelStep check={c} change={job.change} /></>
            : step === 4 ? <MarksStep check={c} change={job.change} />
              : step === 5 ? (
                <div className="space-y-4">
                  <h2 className="text-[20px] font-bold leading-7" style={headingFont}>Money</h2>
                  {!owed && !need ? <Note tone="emerald" icon={Tick}>Paid up, and the deposit is held.</Note> : null}
                  {!money_ && (owed || need) ? <Note tone="amber">Someone who handles money has to take it: {money(owed)} for the rental, {money(need)} deposit.</Note> : null}
                  {money_ && owed ? <div className={cn(cardCls, 'space-y-4')}><Row label="Rental" big>{money(owed)}</Row><MoneyField label="Taking now" value={rent.amount} onChange={(amount) => setDraft({ rental: { ...rent, amount } })} error={(rentMinor ?? 0) > owed ? 'That is more than is owed.' : null} />{rentMinor ? <HowPaid value={rent.paid} onChange={(paid) => setDraft({ rental: { ...rent, paid } })} /> : null}</div> : null}
                  {money_ && need ? <div className={cn(cardCls, 'space-y-4')}><div className="flex items-center justify-between gap-3 text-[18px] font-bold text-[#5b21b6]"><span className="flex items-center gap-2"><ShieldCheck className="h-5 w-5" aria-hidden />Deposit</span><span className="tabular-nums">{money(need)}</span></div><MoneyField label="Taking now" value={dep.amount} onChange={(amount) => setDraft({ deposit: { ...dep, amount } })} />{depMinor ? <HowPaid value={dep.paid} onChange={(paid) => setDraft({ deposit: { ...dep, paid } })} /> : null}</div> : null}
                  {shortDeposit ? <><Note tone="amber">The deposit is less than set.</Note>{can('rentals.override') ? <ReasonField label="Allow it anyway? Say why" value={allow} onChange={(v) => setDraft({ allow: v })} picks={['Known customer', 'Pays the rest later']} /> : <Note tone="rose">A manager has to allow a smaller deposit.</Note>}</> : null}
                </div>
              ) : (
                <div className="space-y-4">
                  {!terms ? (agreement.isError ? <StateError title="The agreement didn't load" message={agreement.error.message} onRetry={() => void agreement.refetch()} /> : <StateLoading label="Loading the agreement" />)
                    : !terms.ready ? <Note role="alert" tone="rose">There is no agreement wording yet. Add it in Rental settings.</Note> : <Agreement facts={terms.facts} wording={terms.wording} />}
                  {terms?.ready ? r.drivers.map((d) => {
                    const s = signedBy(d.id);
                    return (
                      <section key={d.id} aria-label={`${d.name} signs`} className={cn(cardCls, '!p-4')}>
                        <div className="mb-3 flex items-center justify-between gap-2"><h3 className="text-[16px] font-bold">{d.name}, {d.main ? 'renter' : 'driver'}</h3>{s ? <Tag tone="emerald" icon={Tick}>Signed</Tag> : null}</div>
                        {s ? <><div className="flex h-32 items-center justify-center rounded-2xl border border-[#e2e6f0] bg-white">{s.pic.url ? <img src={s.pic.url} alt={`Signature of ${d.name}`} className="max-h-full max-w-full object-contain" /> : null}</div><button type="button" className={cn(smallBtn, 'mt-2.5')} onClick={() => job.change((x) => ({ signed: x.signed.filter((y) => y.renterId !== d.id) }))}><RotateCcw className="h-4 w-4" aria-hidden />Sign again</button></>
                          : <SignPad name={d.name} onSign={(png) => job.change((x) => ({ signed: [...x.signed.filter((y) => y.renterId !== d.id), { renterId: d.id, name: d.name, pic: newPic(png), at: new Date().toISOString(), textMark: terms.textMark }] }))} />}
                      </section>
                    );
                  }) : null}
                  <Checks list={serverChecks} />
                  <Problem fail={error && !serverChecks.length ? error : null} onRetry={() => void finish()} />
                  {error?.code === 'sign_again' ? <button type="button" className={cn(btn.secondary, 'w-full')} onClick={() => { job.change({ signed: [] }); void agreement.refetch(); clearError(); }}>Read it and sign again</button> : null}
                </div>
              )}
    </JobFrame>
  );
}

export function Agreement({ facts, wording }: { facts: Array<{ label: string; value: string }>; wording: string }) {
  const [all, setAll] = useState(false);
  return (
    <section className={cn(cardCls, '!p-4')}>
      <h3 className="mb-3 text-[18px] font-bold" style={headingFont}>Rental agreement</h3>
      <dl className="space-y-1.5 text-[14px]">{facts.map((f) => <div key={f.label} className="flex justify-between gap-4"><dt className="shrink-0 text-[#475569]">{f.label}</dt><dd className="text-right font-semibold">{f.value}</dd></div>)}</dl>
      <p className="mt-3 max-h-24 overflow-hidden whitespace-pre-wrap border-t border-[#eef0f6] pt-3 text-[14px] leading-6 text-[#334155]">{wording}</p>
      <button type="button" className={cn(smallBtn, 'mt-3 w-full')} onClick={() => setAll(true)}>Read all</button>
      {all ? <RSheet wide title="Rental agreement" onClose={() => setAll(false)} footer={<button type="button" className={btn.primary} onClick={() => setAll(false)}>Done</button>}><p className="whitespace-pre-wrap text-[15px] leading-7 text-[#1e293b]">{wording}</p></RSheet> : null}
    </section>
  );
}

type Papers = { fitness: string | null; registration: string | null; insurance: string | null; coversHire: boolean | null };
function passed(r: Rental, list: RentalCheck[], p?: Papers) {
  const bad = (code: string, id?: string) => list.some((c) => c.code === code && (!id || c.renterId === id)), badPaper = (n: string) => list.some((c) => c.code === 'papers' && c.title.startsWith(n));
  const many = r.drivers.length > 1;
  const people = r.drivers.flatMap((d) => {
    const n = many ? `${d.name.split(' ')[0]}: ` : '';
    return [!bad('licence', d.id) && d.licenceExpiry ? `${n}licence good to ${dateText(d.licenceExpiry)}` : '', !bad('age', d.id) && d.birthDate ? `${n}age ${age(d.birthDate)}` : '', !bad('owes', d.id) ? `${n}nothing owed from before` : '', !bad('blocked', d.id) ? `${n}no do-not-rent mark` : ''];
  });
  const paper = (n: string, v?: string | null) => (!badPaper(n) && v ? `${n} to ${dateText(v)}` : '');
  const car = [!bad('do_not_drive') ? 'Safe to drive' : '', paper('Fitness', p?.fitness), paper('Registration', p?.registration), paper('Insurance', p?.insurance), !bad('insurance_hire') ? 'Insurance covers renting' : '', !bad('driver') ? 'No driver on this car' : '', !bad('shop') && !bad('off_road') ? 'Not in the shop' : ''];
  const up = (x: string) => x[0]!.toUpperCase() + x.slice(1);
  return { people: people.filter(Boolean).map(up), car: car.filter(Boolean) };
}

export function Papers({ rental: r, checks, papers, failed, onRetry, allow, onAllow, canAllow, onOpenCar }: { rental: Rental; checks?: RentalCheck[]; papers?: Papers; failed: string | null; onRetry: () => void; allow: string; onAllow: (v: string) => void; canAllow: boolean; onOpenCar?: () => void }) {
  const [open, setOpen] = useState(false);
  const { can } = usePermissions();
  if (!checks) return failed ? <><StateError title="The papers didn't load" message={failed} onRetry={onRetry} /><Note tone="amber">You can carry on. The papers are checked again before the car goes.</Note></> : <StateLoading label="Checking the papers" />;
  const stops = checks.filter((c) => c.level === 'stop'), ok = passed(r, checks, papers), n = ok.people.length + ok.car.length;
  const hard = stops.filter((c) => !(c.passable && canAllow));
  const groups = ([['Renter', ok.people], ['Car', ok.car]] as const).map(([name, rows]) => rows.length ? <div key={name} className="rounded-[20px] border border-[#eef0f6] bg-white p-4"><h3 className="mb-1 text-[16px] font-bold">{name}</h3><ul>{rows.map((x) => <li key={x} className="flex items-center gap-3 border-b border-[#f1f3f9] py-2.5 text-[15px] last:border-b-0"><Tick className="h-5 w-5 shrink-0 text-[#047857]" aria-hidden />{x}</li>)}</ul></div> : null);
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 max-md:flex-col max-md:py-1 max-md:text-center" role="status">
        <span aria-hidden className={cn('flex h-14 w-14 items-center justify-center rounded-full', hard.length ? 'bg-[#ffe4e6] text-[#be123c]' : 'bg-[#d1fae5] text-[#047857]')}>{hard.length ? <CircleX className="h-7 w-7" /> : <Tick className="h-7 w-7" />}</span>
        <h2 className="text-[22px] font-bold leading-7" style={headingFont}>{hard.length ? "Can't go out yet" : stops.length ? 'Needs a manager' : 'Ready to go'}</h2>
      </div>
      <Checks list={[...stops, ...checks.filter((c) => c.level === 'warn')]} />
      {hard.some((c) => c.code === 'insurance_hire') && can('rentals.settings') ? <button type="button" className={cn(btn.secondary, 'w-full')} onClick={() => openRentals({ tab: 'prices', car: r.car.id })}>Open Prices</button> : null}
      {hard.some((c) => c.about === 'car' && c.code !== 'insurance_hire') && onOpenCar ? <button type="button" className={cn(btn.secondary, 'w-full')} onClick={onOpenCar}>Open the car's page</button> : null}
      {stops.length && !hard.length ? <ReasonField label="Allow it anyway? Say why" value={allow} onChange={onAllow} picks={['Known customer', 'Checked with the owner']} /> : null}
      {stops.length ? <div><button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={cn(smallBtn, 'w-full !justify-between')}><span className="flex items-center gap-2"><Tick className="h-5 w-5 text-[#047857]" aria-hidden />{n} checks passed</span><ChevronDown className={cn('h-5 w-5 transition', open && 'rotate-180')} aria-hidden /></button>{open ? <div className="mt-3 space-y-3">{groups}</div> : null}</div> : <div className="grid gap-4 lg:grid-cols-2">{groups}</div>}
    </div>
  );
}

function HandedOver({ rental: r, onClose }: { rental: Rental; onClose: () => void }) {
  const phone = useIsMobile();
  const [busy, setBusy] = useState(false);
  const buttons = <><button type="button" className={btn.primary} disabled={busy} onClick={async () => { setBusy(true); await sharePaper(`/${r.id}/agreement.pdf`, `Agreement ${rNumber(r.number)}`); setBusy(false); }}><Share2 className="h-5 w-5" aria-hidden />{busy ? 'Getting it…' : 'Share agreement'}</button><button type="button" className={btn.secondary} onClick={onClose}>Open rental</button></>;
  return (
    <div className="mx-auto max-w-[520px] space-y-6 py-6 text-center" data-testid="handed-over">
      <PhoneTitle title="Hand over" cross onBack={onClose} nav={false} />
      <span aria-hidden className="mx-auto flex h-24 w-24 items-center justify-center rounded-full bg-[#047857] text-white shadow-[0_0_0_12px_#d1fae5]"><KeyRound className="h-10 w-10" /></span>
      <h1 className="text-[30px] font-extrabold leading-9" style={headingFont} role="status">Handed over</h1>
      <Pass className="text-left" car={r.car} chip={<StatusChip status="out" />} startAt={r.outAt ?? new Date().toISOString()} dueAt={r.dueAt} days={r.days}>
        <div className="space-y-2"><Row label="Renter">{r.renter.name}</Row><Row label="Payment" tone={r.money.owedMinor > 0 ? 'bad' : 'good'}>{r.money.owedMinor > 0 ? `Owes ${money(r.money.owedMinor)}` : 'Paid up'}</Row><Row label="Deposit held">{money(r.money.depositHeldMinor)}</Row></div>
      </Pass>
      {phone ? <PhoneFooter><div className="grid w-full gap-2.5">{buttons}</div></PhoneFooter> : <div className="flex justify-center gap-3">{buttons}</div>}
    </div>
  );
}
