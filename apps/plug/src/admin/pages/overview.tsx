import { Link } from 'react-router-dom';
import { count } from '../lib/format';
import { useNeeds, useOverview } from '../lib/queries';
import { healthLight, healthWord, troubles } from '../lib/health';
import { more, NeedList, needRows, Page } from '../frame';
import { PartThing } from '../ui/kit';
import { Bar, Board, NumberCard } from '../ui/board';
import { LoadFailed, Loading } from '../ui/states';

export function Overview() {
  const q = useOverview(); const n = useNeeds(); const d = q.data; const needs = n.data; const bad = d ? troubles(d.health) : [];
  const rows = needRows(needs, bad.length === 1 ? bad[0].title : undefined); const top = d?.wanted[0]?.count ?? null;
  const asked = (needs?.businesses ?? 0) + (needs?.sections ?? 0);
  const waiting = (v: number | undefined, word: string) => (v === undefined ? '—' : v ? `${more(v)} ${word}` : 'Fine');
  return (
    <Page title="Overview" main>
      {q.isPending ? <Loading rows={6} /> : !d ? <LoadFailed what="the overview" error={q.error} retry={() => void q.refetch()} /> : <>
        <Board label="Right now" stations={[
          { key: 'people', thing: 'people', label: 'People', value: count(d.people), light: 'ok', to: '/people' },
          { key: 'businesses', thing: 'business', label: 'Businesses', value: asked ? waiting(asked, 'waiting') : count(d.businesses), light: asked ? 'low' : 'ok', to: needs?.businesses ? '/businesses' : asked ? '/businesses?asking=1' : '/businesses?status=approved' },
          { key: 'shops', thing: 'shop', label: 'Shops', value: waiting(needs?.shops, 'to check'), light: !needs ? 'off' : needs.shops ? 'low' : 'ok', to: '/check/shops' },
          { key: 'photos', thing: 'photo', label: 'Photos', value: waiting(needs?.photos, 'to check'), light: !needs ? 'off' : needs.photos ? 'low' : 'ok', to: '/check/photos' },
          { key: 'health', thing: 'health', label: 'Health', value: healthWord(d.health), light: healthLight(d.health), to: '/health' },
        ]} />
        <div className="grid items-start gap-4 md:gap-6 lg:grid-cols-[1.3fr_1fr]">
          <section aria-label="Needs you" className="card px-4 py-3 md:p-6"><h2>Needs you</h2><NeedList rows={rows} failed={n.isError && !needs} loading={n.isPending} /></section>
          <div className="flex flex-col gap-4 md:gap-6">
            <div className="grid grid-cols-2 gap-3 md:gap-6"><NumberCard thing="people" n={count(d.newPeople)} label="New in 7 days" /><NumberCard thing="part" n={count(d.inStock)} label="Parts in stock" /></div>
            <section aria-label="Most wanted" className="card p-4 md:p-6"><h2>Most wanted</h2>{d.wanted.length ? <ul>{d.wanted.map((w) => <li key={w.key} className="border-t border-line first:border-0"><Link to={`/wanted/one?key=${encodeURIComponent(w.key)}`} className="flex min-h-[72px] items-center gap-3 rounded-xl hover:text-primary"><PartThing name={w.name} /><span className="min-w-0 flex-1"><span className="flex gap-3 font-semibold"><span className="min-w-0 flex-1 truncate">{w.name}</span><span className="num">{w.count === null ? 'Fewer than 5' : count(w.count)}</span></span><Bar className="mt-2" part={w.count !== null && top ? w.count / top : null} /></span></Link></li>)}</ul> : <p className="py-3 text-muted">Nothing in 30 days</p>}</section>
          </div>
        </div></>}
    </Page>
  );
}
