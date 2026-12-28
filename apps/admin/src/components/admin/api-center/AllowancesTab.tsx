/** Everyone's share of AI photo reading: the limits, the shared pots, the biggest users and "Give more". */
import { useEffect, useId, useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import { toast } from 'sonner';
import { useIsMobile } from '@roam/ui/use-mobile';
import { HomeSheet } from '../home/HomeSheet';
import { type AiFilter, type AiLimits, type AiPot, type AiUser, useAllowances, useSaveAiExtra, useSaveAiLimits } from './hooks';
import { fmtNum, fmtUSD } from './providers';
import './allowances.css';

const FILTERS: [AiFilter, string][] = [['all', 'All'], ['close', 'Close to the limit'], ['over', 'Over']];
const NOBODY: Record<AiFilter, string> = { all: 'No photos read yet this month', close: 'Nobody is close to the limit', over: 'Nobody is over the limit' };
const KIND: Record<AiUser['kind'], string> = { person: 'Driver or staff', company: 'Company', plug: 'Roam Plug' };
const GROUPS: { title: string; fields: [keyof AiLimits, string][] }[] = [
  { title: 'Driver or fleet user', fields: [['personDay', 'A day'], ['personMonth', 'A month']] },
  { title: 'Roam Plug user', fields: [['plugDay', 'A day'], ['plugMonth', 'A month']] },
  { title: 'Company', fields: [['companyMonth', 'A month, at least'], ['companyDriver', 'For each active driver']] },
];

export function AllowancesTab() {
  const phone = useIsMobile();
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<AiFilter>('all');
  const [editing, setEditing] = useState(false);
  const [picked, setPicked] = useState<AiUser | null>(null);
  useEffect(() => {
    const wait = setTimeout(() => setQ(typed.trim()), 300);
    return () => clearTimeout(wait);
  }, [typed]);
  const { data, isError, isFetching, refetch } = useAllowances(q, filter);

  if (!data) {
    return (
      <div className="dv al">
        {isError && !isFetching ? (
          <div className="al-none" role="alert">
            <p>Couldn't load</p>
            <button type="button" className="dv-btn" onClick={() => refetch()}>Try again</button>
          </div>
        ) : (
          <div className="al-none" role="status"><Loader2 className="al-spin" aria-hidden /><p>Loading</p></div>
        )}
      </div>
    );
  }

  return (
    <div className="dv al">
      <section className="al-pots" aria-label="Spent today">
        {data.pots.map((p) => <Pot key={p.id} pot={p} />)}
      </section>

      {phone ? (
        <button type="button" className="dv-btn al-wide" onClick={() => setEditing(true)}>Change the limits</button>
      ) : (
        <section className="al-card">
          <h2>Limits</h2>
          <LimitsForm limits={data.limits} />
        </section>
      )}

      <section className="al-card">
        <h2>Biggest users this month</h2>
        <div className="al-tools">
          <label className="al-find">
            <Search size={18} aria-hidden />
            <input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Search a name" aria-label="Search a name" />
          </label>
          <div className="al-filters" role="group" aria-label="Show">
            {FILTERS.map(([id, label]) => (
              <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>{label}</button>
            ))}
          </div>
        </div>
        {isError ? (
          <div className="al-none" role="alert">
            <p>Couldn't load</p>
            <button type="button" className="dv-btn" onClick={() => refetch()}>Try again</button>
          </div>
        ) : data.users.length === 0 ? (
          <div className="al-none"><p>{q ? `Nobody called “${q}”` : NOBODY[filter]}</p></div>
        ) : (
          <ul className="al-list">
            {data.users.map((u) => <UserRow key={`${u.kind}:${u.id}`} user={u} onPick={() => setPicked(u)} />)}
          </ul>
        )}
      </section>

      <HomeSheet title="Limits" open={phone && editing} onClose={() => setEditing(false)}>
        <LimitsForm limits={data.limits} onSaved={() => setEditing(false)} />
      </HomeSheet>
      <HomeSheet title={picked?.name ?? ''} open={!!picked} onClose={() => setPicked(null)}>
        {picked ? <GiveMore user={picked} onDone={() => setPicked(null)} /> : null}
      </HomeSheet>
    </div>
  );
}

function Bar({ share, label }: { share: number; label: string }) {
  const pct = Math.round(share * 100);
  return (
    <div className="al-bar" role="meter" aria-label={label} aria-valuenow={Math.min(pct, 100)} aria-valuemin={0} aria-valuemax={100} data-tone={share >= 1 ? 'over' : share >= 0.8 ? 'close' : undefined}>
      <span style={{ width: `${Math.min(pct, 100)}%` }} />
    </div>
  );
}

function Pot({ pot }: { pot: AiPot }) {
  return (
    <div className="al-card al-pot">
      <h2>{pot.name}</h2>
      <p><b>{fmtUSD(pot.spentUSD)}</b> {pot.dailyUSD ? `of ${fmtUSD(pot.dailyUSD)} today` : 'today, no limit'}</p>
      {pot.dailyUSD ? <Bar share={pot.spentUSD / pot.dailyUSD} label={`${pot.name}, spent today`} /> : null}
    </div>
  );
}

function UserRow({ user, onPick }: { user: AiUser; onPick: () => void }) {
  const share = user.limit > 0 ? user.reads / user.limit : 1;
  return (
    <li>
      <div className="al-who">
        <b>{user.name}</b>
        <span>{KIND[user.kind]}{user.extra ? ` · ${user.extra.times} times ${user.extra.thisMonth ? 'this month' : 'always'}` : ''}</span>
      </div>
      <div className="al-use">
        <span>{fmtNum(user.reads)} of {fmtNum(user.limit)} reads</span>
        <Bar share={share} label={`${user.name}, share of the limit`} />
      </div>
      <span className="al-cost">{fmtUSD(user.costUSD)}</span>
      <button type="button" className="dv-btn" onClick={onPick} aria-label={`Give more to ${user.name}`}>{user.extra ? 'Change' : 'Give more'}</button>
    </li>
  );
}

function LimitsForm({ limits, onSaved }: { limits: AiLimits; onSaved?: () => void }) {
  const id = useId();
  const save = useSaveAiLimits();
  const [draft, setDraft] = useState<Partial<Record<keyof AiLimits, string>>>({});
  const value = (k: keyof AiLimits) => draft[k] ?? String(limits[k]);
  const next = Object.fromEntries(Object.keys(limits).map((k) => [k, Number(value(k as keyof AiLimits))])) as unknown as AiLimits;
  const changed = (Object.keys(limits) as (keyof AiLimits)[]).some((k) => next[k] !== limits[k]);
  const wrong = Object.values(next).some((n) => !Number.isInteger(n) || n < 1 || n > 100_000)
    ? 'Each limit must be a whole number from 1 to 100,000'
    : next.personDay > next.personMonth || next.plugDay > next.plugMonth
      ? "A day's limit can't be more than the month's"
      : '';
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (wrong || !changed || save.isPending) return;
        save.mutate(next, { onSuccess: () => { setDraft({}); toast.success('Limits saved'); onSaved?.(); } });
      }}
    >
      <div className="al-groups">
        {GROUPS.map((g) => (
          <fieldset key={g.title}>
            <legend>{g.title}</legend>
            {g.fields.map(([k, label]) => (
              <div className="dv-field" key={k}>
                <label htmlFor={`${id}${k}`}>{label}</label>
                <input id={`${id}${k}`} className="dv-input" inputMode="numeric" value={value(k)} onChange={(e) => setDraft((d) => ({ ...d, [k]: e.target.value.replace(/\D/g, '') }))} />
              </div>
            ))}
          </fieldset>
        ))}
      </div>
      {wrong || save.error ? <p className="al-bad" role="alert">{wrong || save.error?.message}</p> : null}
      <button type="submit" className="dv-btn is-go al-save" disabled={!changed || !!wrong || save.isPending}>{save.isPending ? 'Saving' : 'Save'}</button>
    </form>
  );
}

function GiveMore({ user, onDone }: { user: AiUser; onDone: () => void }) {
  const id = useId();
  const save = useSaveAiExtra();
  const [times, setTimes] = useState(user.extra?.times ?? 2);
  const [thisMonth, setThisMonth] = useState(user.extra?.thisMonth ?? true);
  const [reason, setReason] = useState(user.extra?.reason ?? '');
  const [missing, setMissing] = useState(false);
  const send = (t: number | null) =>
    save.mutate({ kind: user.kind, id: user.id, times: t, thisMonth, reason: reason.trim() }, {
      onSuccess: () => { toast.success(t ? `${user.name} now has ${t} times the share` : `${user.name} is back to the normal share`); onDone(); },
    });
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (!reason.trim()) return setMissing(true);
        if (!save.isPending) send(times);
      }}
    >
      <p className="al-now">{fmtNum(user.reads)} of {fmtNum(user.limit)} reads this month</p>
      <Choice label="How much" value={times} onPick={setTimes} options={[[2, '2 times'], [3, '3 times'], [5, '5 times']]} />
      <Choice label="For how long" value={thisMonth} onPick={setThisMonth} options={[[true, 'This month'], [false, 'Always']]} />
      <div className="dv-field">
        <label htmlFor={id}>Why</label>
        <input id={id} className="dv-input" maxLength={200} value={reason} aria-invalid={missing || undefined} aria-describedby={missing ? `${id}e` : undefined} onChange={(e) => { setReason(e.target.value); setMissing(false); }} />
        {missing ? <p id={`${id}e`} className="al-bad" role="alert">Say why</p> : null}
      </div>
      {save.error ? <p className="al-bad" role="alert">{save.error.message}</p> : null}
      <div className="al-end">
        {user.extra ? <button type="button" className="dv-btn" disabled={save.isPending} onClick={() => send(null)}>Put back</button> : null}
        <button type="submit" className="dv-btn is-go" disabled={save.isPending}>{save.isPending ? 'Saving' : user.extra ? 'Save' : 'Give more'}</button>
      </div>
    </form>
  );
}

function Choice<T extends number | boolean>({ label, value, options, onPick }: { label: string; value: T; options: [T, string][]; onPick: (v: T) => void }) {
  return (
    <div className="dv-field">
      <span className="al-label">{label}</span>
      <div className="al-filters" role="group" aria-label={label}>
        {options.map(([v, text]) => <button key={text} type="button" aria-pressed={v === value} onClick={() => onPick(v)}>{text}</button>)}
      </div>
    </div>
  );
}
