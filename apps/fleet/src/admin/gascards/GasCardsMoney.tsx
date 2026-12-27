/**
 * Fleet Admin › Gas cards: the money (docs/plans/fleet-gas-card-daily.md §6).
 * What JAA holds beside what every fleet has left, payments to share, the saved JAA login and its times,
 * Roam's card fee, and the list of updates. Every number is worked out in the database.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Button, Chip, CompanyAvatar, cx, Icon, IconCircle, inputCls, Overlay, type Tone } from '../revamp/ui';
import { jaaAutoApi, type JaaAuto, type JaaPayment, type JaaRun } from './gasCardsApi';
import { dayLabel, failText, jamaicaToday, jmd, monthLabel, plural, timeOnly, whenFull, whenShort } from './gasCardsFormat';
import { SectionCard, SectionHead, Sheet, type FleetName } from './GasCardsParts';

type Change = (go: (token: string) => Promise<JaaAuto>) => Promise<void>;
type Say = (text: string) => void;
const wordsOf = (e: unknown) => (e instanceof Error ? e.message : "Couldn't save. Try again.");

/** One pop-up: a bottom sheet on a phone, a dialog elsewhere. */
function Popup({ phone, title, icon, tone, onClose, busy, children, action }: {
  phone: boolean; title: string; icon: string; tone: Tone; onClose: () => void; busy?: boolean; children: React.ReactNode; action: React.ReactNode;
}) {
  const close = () => { if (!busy) onClose(); };
  return phone
    ? <Sheet title={title} icon={icon} iconTone={tone} onClose={close} label={title} footer={action}>{children}</Sheet>
    : <Overlay title={title} icon={icon} tone={tone} onClose={close} footer={action}>{children}</Overlay>;
}

const WAITS = [0, 5, 10, 15, 30, 60];
const waitLabel = (m: number) => (m === 0 ? 'No wait' : m === 60 ? '1 hour' : `${m} minutes`);

function Switch({ label, on, onChange, testId }: { label: string; on: boolean; onChange: (v: boolean) => void; testId: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} data-testid={testId} className="flex min-h-[48px] w-full items-center justify-between gap-4 text-left text-[15px] font-semibold text-[#0f172a]">
      {label}
      <span aria-hidden className={cx('flex h-8 w-[56px] shrink-0 items-center rounded-full p-1 transition-colors', on ? 'justify-end bg-gradient-to-r from-[#0d9488] to-[#0ea5e9]' : 'justify-start bg-[#cbd5e1]')}>
        <span className="h-6 w-6 rounded-full bg-white shadow" />
      </span>
    </button>
  );
}

const Problem = ({ children }: { children: React.ReactNode }) => (
  <p role="alert" className="rounded-[12px] bg-[#fff1f2] p-3 text-[14px] font-medium text-[#be123c]">{children}</p>
);

/* ── Money with JAA ──────────────────────────────────────────────────────── */

/** Why Update now can't be pressed, in words; null when it can. */
export function updateBlocked(auto: JaaAuto): string | null {
  if (auto.loginState === 'none') return 'Save the JAA login first.';
  if (auto.loginState === 'refused') return "JAA didn't accept the login. Save it again.";
  if (auto.running) return 'Updating. This takes about a minute.';
  if (auto.nextAllowedAt && Date.parse(auto.nextAllowedAt) > Date.now()) return `Works again at ${timeOnly(auto.nextAllowedAt)}.`;
  return null;
}

/** "14:00" as "2:00 PM". */
const clock = (t: string) => `${Number(t.slice(0, 2)) % 12 || 12}${t.slice(2, 5)} ${Number(t.slice(0, 2)) < 12 ? 'AM' : 'PM'}`;

export function MoneyCard({ phone, auto, linesWaiting, starting, onUpdate, onSetUp }: {
  phone: boolean; auto: JaaAuto; linesWaiting: number; starting: boolean; onUpdate: () => void; onSetUp: () => void;
}) {
  const c = auto.check;
  const known = c?.jaaBalance != null;
  const off = known ? Math.round((c.difference ?? 0) * 100) / 100 : 0;
  const last = auto.runs[0];
  const failed = auto.tellFailed && last?.outcome === 'failed' ? last : null;
  const needsLogin = auto.loginState === 'none' || auto.loginState === 'refused';
  const blocked = updateBlocked(auto);
  const tiles: Array<{ label: string; value: string; tone?: string }> = [
    { label: 'At JAA', value: known ? jmd(c.jaaBalance as number) : '—' },
    { label: "Fleets' money", value: c ? jmd(c.fleetsTotal) : '—' },
    ...(c && c.waiting ? [{ label: 'Payments to share', value: jmd(c.waiting) }] : []),
    { label: 'Card fees Roam keeps', value: c ? jmd(c.kept) : '—', tone: c && c.kept < 0 ? 'text-[#be123c]' : undefined },
  ];
  const notes: string[] = [];
  if (off) notes.push(`${jmd(Math.abs(off))} doesn't add up with JAA.${linesWaiting ? ` ${plural(linesWaiting, 'line')} waiting for you may be why.` : ''}`);
  if (known && c.jaaWarnAt != null && (c.jaaBalance as number) < c.jaaWarnAt) notes.push(`JAA's account is low: under ${jmd(c.jaaWarnAt)}.`);
  if (c && c.jaaFee != null && c.roamFee != null && c.jaaFee > c.roamFee) notes.push(`JAA charges ${jmd(c.jaaFee)} a card. Fleets pay ${jmd(c.roamFee)}.`);

  return (
    <SectionCard className={cx('relative overflow-hidden', phone && 'p-4')} testId="gc-money">
      <div className="absolute inset-x-0 top-0 h-1.5 fa-harbour" />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          {!phone ? <h2 className="fa-head text-[20px] font-bold leading-[28px] text-[#0f172a]">Money with JAA</h2> : null}
          <p className="text-[14px] text-[#475569]" data-testid="gc-updated">{auto.running ? 'Updating…' : c?.at ? `Updated ${whenShort(c.at)}` : 'Not updated yet'}</p>
          {!phone && !needsLogin ? <p className="text-[14px] text-[#475569]" data-testid="gc-plan">{auto.scheduleOn ? `By itself every day at ${auto.times.map(clock).join(', ')}` : 'Daily updates are off'}</p> : null}
        </div>
        {known && c.difference != null ? <Chip tone={off ? 'amber' : 'teal'}>{off ? "Doesn't add up" : 'Adds up'}</Chip> : null}
      </div>
      <dl className={cx('mt-3 grid gap-3', phone ? 'grid-cols-2' : tiles.length === 4 ? 'grid-cols-2 xl:grid-cols-4' : 'grid-cols-2 lg:grid-cols-3')}>
        {tiles.map((t, i) => (
          <div key={t.label} className={cx('min-w-0 rounded-[16px] bg-[#f8fafc]', phone ? 'p-3' : 'p-4', tiles.length % 2 === 1 && i === tiles.length - 1 && (phone ? 'col-span-2' : 'col-span-2 lg:col-span-1'))}>
            <dt className="text-[14px] leading-[18px] text-[#475569]">{t.label}</dt>
            <dd className={cx('fa-head fa-nums mt-1 break-words font-extrabold', phone ? 'text-[18px]' : 'text-[20px] xl:text-[26px]', t.tone ?? 'text-[#0f172a]')}>{t.value}</dd>
          </div>
        ))}
      </dl>
      {failed ? (
        <div className="mt-3 flex items-start gap-3 rounded-[14px] bg-[#fff1f2] p-3 text-[14px] text-[#9f1239]" role="status" data-testid="gc-failed">
          <Icon name="cloud_off" className="text-[20px]" />
          <span><b>Update failed {whenShort(failed.finishedAt || failed.startedAt)}.</b> {failText(failed.reason, auto.retryAt)}{c?.at ? ' The numbers here are from the last good update.' : ''}</span>
        </div>
      ) : null}
      {notes.map((n) => (
        <p key={n} className="mt-3 flex items-start gap-3 rounded-[14px] bg-[#fffbeb] p-3 text-[14px] text-[#92400e]" data-testid="gc-note"><Icon name="info" className="text-[20px]" />{n}</p>
      ))}
      {!phone ? (
        <div className="mt-5 flex flex-wrap items-center gap-3">
          {needsLogin
            ? <Button kind="primary" icon="key" onClick={onSetUp} data-testid="gc-set-up" change>{auto.loginState === 'none' ? 'Add JAA login' : 'Save login again'}</Button>
            : <Button kind="primary" icon="sync" disabled={!!blocked || starting} onClick={onUpdate} data-testid="gc-update" change>{auto.running || starting ? 'Updating…' : 'Update now'}</Button>}
          {blocked && (needsLogin || !auto.running) ? <span className="text-[14px] text-[#475569]" data-testid="gc-update-reason">{blocked}</span> : null}
        </div>
      ) : blocked ? <p className="mt-3 text-center text-[14px] text-[#475569]" data-testid="gc-update-reason">{blocked}</p> : null}
    </SectionCard>
  );
}

/* ── Fleets' money ───────────────────────────────────────────────────────── */

export function FleetsMoney({ phone, auto, fleetName }: { phone: boolean; auto: JaaAuto; fleetName: FleetName }) {
  const rows = [...auto.fleets].sort((a, b) => a.balance - b.balance);
  return (
    <SectionCard testId="gc-fleets" className={phone ? 'p-4' : undefined}>
      {!phone ? <SectionHead title="Fleets' money" sub="Lowest first." /> : null}
      {rows.length === 0 ? <p className="py-4 text-center text-[15px] text-[#64748b]">No fleet has a Roam gas card yet.</p> : null}
      <ul>
        {rows.map((f) => {
          const coming = f.onTheWay.reduce((s, t) => s + t.amount, 0);
          return (
            <li key={f.organizationId} className="flex items-center gap-3 border-b border-[#f1f5f9] py-3 last:border-0" data-testid="gc-fleet">
              <CompanyAvatar id={f.organizationId} name={fleetName(f.organizationId)} size={40} />
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold text-[#0f172a]">{fleetName(f.organizationId)}</div>
                <div className="text-[14px] text-[#475569]">{plural(f.cards, 'card')}{coming ? ` · ${jmd(coming)} on the way` : ''}</div>
              </div>
              <div className={cx('fa-head fa-nums shrink-0 text-[17px] font-bold', f.balance < 0 ? 'text-[#be123c]' : 'text-[#0f172a]')}>{jmd(f.balance)}</div>
            </li>
          );
        })}
      </ul>
    </SectionCard>
  );
}

/* ── Payments ────────────────────────────────────────────────────────────── */

export function PaymentsCard({ phone, auto, fleetName, change, say }: { phone: boolean; auto: JaaAuto; fleetName: FleetName; change: Change; say: Say }) {
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<JaaPayment | null>(null);
  const waiting = auto.payments.filter((p) => !p.cancelled && !p.shares.length);
  const rest = auto.payments.filter((p) => p.cancelled || p.shares.length);
  const rows = [...waiting, ...(all || phone ? rest : rest.slice(0, 5))];
  return (
    <SectionCard testId="gc-payments" className={phone ? 'p-4' : undefined}>
      {!phone ? <SectionHead title="Payments to JAA" count={waiting.length ? `${waiting.length} to share` : undefined} countTone="amber" /> : null}
      {rows.length === 0 ? <p className="py-4 text-center text-[15px] text-[#64748b]">No payments yet. They come in with each update.</p> : null}
      <ul>
        {rows.map((p) => {
          const todo = !p.cancelled && !p.shares.length;
          return (
            <li key={p.receipt} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-[#f1f5f9] py-3 last:border-0" data-testid="gc-payment" data-receipt={p.receipt}>
              <div className="min-w-0 flex-1">
                <div className={cx('fa-nums font-semibold text-[#0f172a]', p.cancelled && 'line-through')}>{jmd(p.amount)}</div>
                <div className="text-[14px] text-[#475569]">{dayLabel(p.paidOn)} · receipt {p.receipt}</div>
                {!todo && !p.cancelled ? <div className="text-[14px] text-[#475569]">{p.shares.length === 1 ? fleetName(p.shares[0].organizationId) : p.shares.map((s) => `${fleetName(s.organizationId)} ${jmd(s.amount)}`).join(' · ')}</div> : null}
              </div>
              {p.cancelled ? <Chip tone="rose">Taken back</Chip>
                : todo ? <Button kind="primary" size="sm" onClick={() => setOpen(p)} data-testid="gc-share" change>Share</Button>
                  : auto.fleets.length > 1 ? <Button size="sm" onClick={() => setOpen(p)} data-testid="gc-share" change>Change</Button> : null}
            </li>
          );
        })}
      </ul>
      {!phone && !all && rest.length > 5 ? <Button size="sm" className="mt-4" onClick={() => setAll(true)}>Show all {auto.payments.length}</Button> : null}
      {open ? <ShareDialog phone={phone} pay={open} auto={auto} fleetName={fleetName} change={change} onClose={() => setOpen(null)} onDone={() => { setOpen(null); say('Payment shared.'); }} /> : null}
    </SectionCard>
  );
}

function ShareDialog({ phone, pay, auto, fleetName, change, onClose, onDone }: {
  phone: boolean; pay: JaaPayment; auto: JaaAuto; fleetName: FleetName; change: Change; onClose: () => void; onDone: () => void;
}) {
  // Already shared: what it is now. Else the fleet that said it sent this much.
  const [amounts, setAmounts] = useState<Record<string, string>>(() => {
    if (pay.shares.length) return Object.fromEntries(pay.shares.map((s) => [s.organizationId, String(s.amount)]));
    const said = auto.fleets.filter((f) => f.onTheWay.some((t) => t.amount === pay.amount));
    return said.length === 1 ? { [said[0].organizationId]: String(pay.amount) } : {};
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cents = (v: string | undefined) => Math.round(Number(String(v ?? '').replace(/,/g, '') || 0) * 100);
  const typed = auto.fleets.map((f) => ({ organizationId: f.organizationId, c: cents(amounts[f.organizationId]) }));
  const bad = typed.some((t) => !Number.isFinite(t.c) || t.c < 0);
  const left = (Math.round(pay.amount * 100) - typed.reduce((s, t) => s + (Number.isFinite(t.c) ? t.c : 0), 0)) / 100;
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const shares = typed.filter((t) => t.c > 0).map((t) => ({ organizationId: t.organizationId, amount: t.c / 100 }));
      await change((token) => jaaAutoApi.share(token, pay.receipt, shares));
      onDone();
    } catch (e) {
      setError(wordsOf(e));
      setBusy(false);
    }
  };
  return (
    <Popup phone={phone} title={`Share ${jmd(pay.amount)}`} icon="payments" tone="teal" onClose={onClose} busy={busy}
      action={<Button kind="primary" disabled={busy || bad || left !== 0} onClick={() => void save()} className={phone ? 'w-full' : undefined} data-testid="gc-share-save">{busy ? 'Saving…' : 'Share payment'}</Button>}>
      <p>{dayLabel(pay.paidOn)} · receipt {pay.receipt}</p>
      {auto.fleets.map((f) => (
        <div key={f.organizationId} className="flex items-end gap-2">
          <label className="min-w-0 flex-1">
            <span className="mb-1.5 block truncate text-[15px] font-semibold text-[#0f172a]">{fleetName(f.organizationId)}</span>
            <input inputMode="decimal" className={cx(inputCls, 'h-12')} placeholder="0" value={amounts[f.organizationId] ?? ''} onChange={(e) => setAmounts({ ...amounts, [f.organizationId]: e.target.value })} data-testid="gc-share-amount" />
          </label>
          <Button onClick={() => setAmounts({ [f.organizationId]: String(pay.amount) })} aria-label={`All to ${fleetName(f.organizationId)}`}>All</Button>
        </div>
      ))}
      <p className={cx('font-semibold', left ? 'text-[#b45309]' : 'text-[#0f766e]')} aria-live="polite" data-testid="gc-share-left">{bad ? 'Enter amounts of 0 or more.' : left > 0 ? `${jmd(left)} left to share` : left < 0 ? `${jmd(-left)} too much` : 'All shared'}</p>
      {error ? <Problem>{error}</Problem> : null}
    </Popup>
  );
}

/* ── JAA login and schedule ──────────────────────────────────────────────── */

const LOGIN_WORD: Record<JaaAuto['loginState'], { word: string; tone: Tone }> = {
  none: { word: 'Not saved', tone: 'neutral' },
  unchecked: { word: 'Saved, not tried yet', tone: 'sky' },
  ok: { word: 'Working', tone: 'teal' },
  refused: { word: 'JAA said no', tone: 'rose' },
};

export function JaaLoginCard({ phone, auto, change, say }: { phone: boolean; auto: JaaAuto; change: Change; say: Say }) {
  const noLogin = auto.loginState === 'none' || auto.loginState === 'refused';
  const [editing, setEditing] = useState(noLogin);
  const [name, setName] = useState(auto.username ?? '');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [on, setOn] = useState(auto.scheduleOn);
  const [times, setTimes] = useState(auto.times);
  const [tell, setTell] = useState(auto.tellFailed);
  const [wait, setWait] = useState(auto.waitMinutes);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const saved = JSON.stringify([auto.username, auto.loginState, auto.scheduleOn, auto.times, auto.tellFailed, auto.waitMinutes]);
  useEffect(() => {
    setEditing(noLogin); setName(auto.username ?? ''); setPassword(''); setShow(false);
    setOn(auto.scheduleOn); setTimes(auto.times); setTell(auto.tellFailed); setWait(auto.waitMinutes);
    // Only when what is saved changes, so a refresh never wipes what is being typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved]);

  const typed = editing && (password !== '' || name.trim() !== (auto.username ?? ''));
  const planned = on !== auto.scheduleOn || tell !== auto.tellFailed || wait !== auto.waitMinutes || times.join() !== auto.times.join();
  const problem = typed && (!name.trim() || !password) ? 'Type both the JAA username and password.'
    : times.some((t) => !t) ? 'Pick a time.'
      : on && noLogin && !typed ? 'Save a JAA login first.' : null;
  const save = async () => {
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    try {
      // One Save for the whole card, so a typed login can't be left behind.
      if (typed) await change((t) => jaaAutoApi.saveLogin(t, name.trim(), password));
      if (planned) await change((t) => jaaAutoApi.saveSettings(t, { scheduleOn: on, times, tellFailed: tell, waitMinutes: wait }));
      say(typed ? 'Login saved. Press Update now to try it.' : 'Saved.');
    } catch (e) {
      setError(wordsOf(e));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    setBusy(true);
    try {
      await change(jaaAutoApi.forgetLogin);
      setRemoving(false);
      say('Login removed. The schedule is off.');
    } catch (e) {
      setError(wordsOf(e));
    } finally {
      setBusy(false);
    }
  };
  const state = LOGIN_WORD[auto.loginState];
  return (
    <SectionCard testId="gc-login" className={phone ? 'p-5' : undefined}>
      <div className="mb-4 flex items-center justify-between gap-3">
        {phone ? <span className="text-[15px] text-[#475569]">Status</span> : <h2 className="fa-head text-[20px] font-bold text-[#0f172a]">JAA login</h2>}
        <Chip tone={state.tone}>{state.word}</Chip>
      </div>
      <div className="space-y-4">
        {editing ? (
          <>
            <label className="block">
              <span className="mb-1.5 block text-[15px] font-semibold text-[#0f172a]">Username</span>
              <input className={cx(inputCls, 'h-12')} value={name} maxLength={200} autoComplete="off" autoCapitalize="none" spellCheck={false} onChange={(e) => setName(e.target.value)} data-testid="gc-username" />
            </label>
            <div>
              <label htmlFor="gc-pass" className="mb-1.5 block text-[15px] font-semibold text-[#0f172a]">Password</label>
              <div className="flex gap-2">
                <input id="gc-pass" className={cx(inputCls, 'h-12 min-w-0 flex-1')} type={show ? 'text' : 'password'} value={password} maxLength={200} autoComplete="new-password" spellCheck={false} onChange={(e) => setPassword(e.target.value)} data-testid="gc-password" />
                <Button onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide password' : 'Show password'}><Icon name={show ? 'visibility_off' : 'visibility'} /></Button>
              </div>
            </div>
            <p className="text-[14px] text-[#475569]">Kept locked on Roam&apos;s server and only ever sent to JAA. Nobody can read it back.</p>
            {!noLogin ? <Button onClick={() => { setName(auto.username ?? ''); setPassword(''); setError(null); setEditing(false); }}>Keep the old one</Button> : null}
          </>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="min-w-0 break-words text-[16px] font-semibold text-[#0f172a]" data-testid="gc-saved-name">{auto.username}</span>
            <span className="flex gap-2">
              <Button size="sm" className={phone ? 'min-h-[48px]' : undefined} onClick={() => setEditing(true)} change>Change</Button>
              <Button size="sm" className={phone ? 'min-h-[48px]' : undefined} kind="danger" onClick={() => setRemoving(true)} change>Remove</Button>
            </span>
          </div>
        )}
        <div className="border-t border-[#e2e8f0] pt-3">
          <Switch label="Update by itself every day" on={on} onChange={setOn} testId="gc-schedule" />
          <div className="mt-2 flex flex-wrap items-center gap-2" role="group" aria-label="Times each day">
            {times.map((t, i) => (
              <span key={i} className="inline-flex items-center rounded-[14px] border border-[#cbd5e1] bg-white">
                <input type="time" aria-label={`Time ${i + 1}`} value={t} onChange={(e) => setTimes(times.map((x, k) => (k === i ? e.target.value : x)))} className="h-12 rounded-[14px] bg-transparent px-3 text-[15px] font-semibold text-[#0f172a] focus:outline-none focus:ring-2 focus:ring-[#0ea5e9]/40" data-testid="gc-time" />
                {times.length > 1 ? <button type="button" aria-label={`Remove time ${i + 1}`} onClick={() => setTimes(times.filter((_, k) => k !== i))} className="flex h-12 w-12 items-center justify-center text-[#475569]"><Icon name="close" className="text-[18px]" /></button> : null}
              </span>
            ))}
            {times.length < 3 ? <Button icon="add" onClick={() => setTimes([...times, ['06:00', '14:00', '20:00'].find((x) => !times.includes(x)) ?? '12:00'])} data-testid="gc-add-time">Add time</Button> : null}
          </div>
        </div>
        <label className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e2e8f0] pt-3">
          <span className="text-[15px] font-semibold text-[#0f172a]">Wait between updates by hand</span>
          <select className={cx(inputCls, 'h-12 !w-[150px]')} value={wait} onChange={(e) => setWait(Number(e.target.value))} data-testid="gc-wait">
            {[...new Set([...WAITS, wait])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{waitLabel(m)}</option>)}
          </select>
        </label>
        <div className="border-t border-[#e2e8f0] pt-2">
          <Switch label="Warn on this page when an update fails" on={tell} onChange={setTell} testId="gc-tell" />
        </div>
        {error ? <Problem>{error}</Problem> : null}
        <Button kind="primary" disabled={busy || (!typed && !planned)} onClick={() => void save()} className={phone ? 'w-full' : undefined} data-testid="gc-login-save" change>{busy ? 'Saving…' : 'Save'}</Button>
      </div>
      {removing ? (
        <Popup phone={phone} title="Remove the JAA login?" icon="key_off" tone="rose" onClose={() => setRemoving(false)} busy={busy}
          action={<><Button onClick={() => setRemoving(false)} disabled={busy}>Keep it</Button><Button kind="dangerSolid" disabled={busy} onClick={() => void remove()} data-testid="gc-login-remove">Remove login</Button></>}>
          <p>Gas cards stop updating by themselves. The numbers already here stay.</p>
        </Popup>
      ) : null}
    </SectionCard>
  );
}

/* ── Card fee ────────────────────────────────────────────────────────────── */

function nextMonths(count: number): string[] {
  const [y, m] = jamaicaToday().split('-').map(Number);
  return Array.from({ length: count }, (_, i) => new Date(Date.UTC(y, m - 2 + i, 1)).toISOString().slice(0, 7));
}

export function CardFeeCard({ phone, auto, change, say }: { phone: boolean; auto: JaaAuto; change: Change; say: Say }) {
  const now = jamaicaToday().slice(0, 7);
  // Last month to six months ahead, plus the month the books opened while no fee is set.
  const months = useMemo(() => {
    const opened = auto.fleets.map((f) => f.openedOn?.slice(0, 7)).filter((x): x is string => !!x).sort()[0];
    return [...new Set([...(opened ? [opened] : []), ...nextMonths(8)])].sort();
  }, [auto.fleets]);
  const [amount, setAmount] = useState('');
  const [month, setMonth] = useState(now);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = auto.fees.find((f) => f.fromMonth <= now);
  const value = Number(amount.replace(/,/g, ''));
  const save = async () => {
    if (!amount.trim() || !Number.isFinite(value) || value < 0 || value > 100000) return setError('Enter an amount from 0 to 100,000.');
    setBusy(true);
    setError(null);
    try {
      await change((t) => jaaAutoApi.saveFee(t, month, value));
      setAmount('');
      say(`Card fee saved: ${jmd(value)} from ${monthLabel(month)}.`);
    } catch (e) {
      setError(wordsOf(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <SectionCard testId="gc-fee" className={phone ? 'p-5' : undefined}>
      <SectionHead title="Card fee" sub="What fleets pay Roam for each card, each month." />
      <div className="mb-4 rounded-[16px] bg-[#f8fafc] p-4">
        <div className="fa-head fa-nums text-[26px] font-extrabold text-[#0f172a]" data-testid="gc-fee-now">{current ? jmd(current.amount) : 'Not set'}</div>
        <div className="text-[14px] text-[#475569]">{current ? `Since ${monthLabel(current.fromMonth)}` : 'Fleets are charged nothing.'}{auto.check?.jaaFee != null ? ` · JAA charges ${jmd(auto.check.jaaFee)}` : ''}</div>
        {auto.fees.filter((f) => f.fromMonth > now).map((f) => <div key={f.fromMonth} className="mt-1 text-[14px] font-semibold text-[#0f766e]">{jmd(f.amount)} from {monthLabel(f.fromMonth)}</div>)}
      </div>
      <div className={cx('grid gap-3', phone ? 'grid-cols-1' : 'grid-cols-2')}>
        <label className="block">
          <span className="mb-1.5 block text-[15px] font-semibold text-[#0f172a]">New fee (J$)</span>
          <input inputMode="decimal" className={cx(inputCls, 'h-12')} placeholder="500" value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="gc-fee-amount" />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-[15px] font-semibold text-[#0f172a]">Starts</span>
          <select className={cx(inputCls, 'h-12')} value={month} onChange={(e) => setMonth(e.target.value)} data-testid="gc-fee-month">
            {months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
          </select>
        </label>
      </div>
      {month < now ? <p className="mt-3 text-[14px] text-[#92400e]">Charges since {monthLabel(month)} change too.</p> : null}
      {error ? <div className="mt-3"><Problem>{error}</Problem></div> : null}
      <Button kind="primary" className={cx('mt-4', phone && 'w-full')} disabled={busy || !amount.trim()} onClick={() => void save()} data-testid="gc-fee-save" change>{busy ? 'Saving…' : 'Save fee'}</Button>
    </SectionCard>
  );
}

/* ── Updates ─────────────────────────────────────────────────────────────── */

export function runLine(r: JaaRun, retryAt?: string | null): string {
  if (r.outcome === 'running') return 'Updating…';
  if (r.outcome === 'failed') return failText(r.reason, retryAt);
  const x = r.result;
  if (!x) return '';
  const waiting = x.held + x.notInRoam;
  return [plural(Math.max(0, x.saved - x.declined), 'new fill'), x.declined ? `${x.declined} declined` : '', waiting ? `${waiting} waiting for you` : '', x.paymentsNotReady ? `${plural(x.paymentsNotReady, 'payment')} JAA hasn't finished` : ''].filter(Boolean).join(' · ');
}

export function UpdatesCard({ phone, auto }: { phone: boolean; auto: JaaAuto }) {
  const [all, setAll] = useState(false);
  const rows = all || phone ? auto.runs : auto.runs.slice(0, 5);
  return (
    <SectionCard testId="gc-updates" className={phone ? 'p-4' : undefined}>
      {!phone ? <SectionHead title="Updates from JAA" sub="Newest first." /> : null}
      {rows.length === 0 ? <p className="py-4 text-center text-[15px] text-[#64748b]">No updates yet.</p> : null}
      <ul>
        {rows.map((r) => (
          <li key={r.id} className="flex items-start gap-3 border-b border-[#f1f5f9] py-3 last:border-0" data-testid="gc-update-row">
            <div className="min-w-0 flex-1">
              <div className="font-semibold text-[#0f172a]">{whenFull(r.startedAt)}</div>
              <div className="text-[14px] text-[#475569]">{r.by} · {runLine(r, r.id === auto.runs[0].id ? auto.retryAt : null)}</div>
            </div>
            <Chip tone={r.outcome === 'done' ? 'teal' : r.outcome === 'failed' ? 'rose' : 'indigo'}>{r.outcome === 'done' ? 'Done' : r.outcome === 'failed' ? 'Failed' : 'Running'}</Chip>
          </li>
        ))}
      </ul>
      {!phone && !all && auto.runs.length > 5 ? <Button size="sm" className="mt-4" onClick={() => setAll(true)}>Show all {auto.runs.length}</Button> : null}
    </SectionCard>
  );
}

/* ── A line staff must look at ───────────────────────────────────────────── */

export function LineDialog({ phone, action, amount, busy, onClose, onConfirm }: { phone: boolean; action: 'fuel' | 'leave'; amount: number; busy: boolean; onClose: () => void; onConfirm: () => void }) {
  const fuel = action === 'fuel';
  return (
    <Popup phone={phone} title={fuel ? `Save ${jmd(amount)} as fuel?` : `Leave ${jmd(amount)} out?`} icon={fuel ? 'local_gas_station' : 'block'} tone={fuel ? 'teal' : 'amber'} onClose={onClose} busy={busy}
      action={<><Button onClick={onClose} disabled={busy}>Close</Button><Button kind="primary" disabled={busy} onClick={onConfirm} data-testid="gc-line-confirm">{busy ? 'Saving…' : fuel ? 'Save as fuel' : 'Leave it out'}</Button></>}>
      <p>{fuel ? "It comes off the fleet's fuel money." : "It won't count for any fleet, and won't be asked about again."}</p>
    </Popup>
  );
}

export function HomeRow({ icon, tone, title, sub, onClick, testId }: { icon: string; tone: Tone; title: string; sub: string; onClick: () => void; testId: string }) {
  return (
    <button type="button" onClick={onClick} data-testid={testId} className="flex min-h-[64px] w-full items-center gap-3 border-b border-[#f1f5f9] px-4 py-2 text-left last:border-0">
      <IconCircle tone={tone} icon={icon} />
      <span className="min-w-0 flex-1">
        <span className="block text-[16px] font-semibold text-[#0f172a]">{title}</span>
        <span className="block truncate text-[14px] text-[#475569]">{sub}</span>
      </span>
      <Icon name="chevron_right" className="text-[22px] text-[#475569]" />
    </button>
  );
}
