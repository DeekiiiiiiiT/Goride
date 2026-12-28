#!/usr/bin/env node
/**
 * Loading a bus company's page and checking its stops, for real on the LOCAL test copy, with a made-up website (docs/plans/jutc-buses.md §10).
 *   node scripts/bus-api-checks.mjs --slot=b            the checks. Everything it made is removed
 *   node scripts/bus-api-checks.mjs --slot=b --demo     only loads the made-up buses and a few taxis, most of them published, with changes waiting, for looking at the pages
 * Never calls the real website.
 */
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ANON, go, json, peopleGone, person, q, sql } from './lib/dominionPeople.mjs';
import { BUSES, checked, CLEAR, CLEAR_MAP, FIRST, LATER, LATER_STOPS, MAP, MOVED, STOPS, TAXIS, TOWNS, worldPage } from './lib/busFakeWorld.mjs';
import { LOCAL_API_URL, SLOT } from './lib/testcopyLocal.mjs';
import { guardSlot } from './lib/testcopySlots.mjs';

guardSlot(SLOT, join(dirname(fileURLToPath(import.meta.url)), '..'), `run checks on slot ${SLOT.label}`);
const demo = process.argv.includes('--demo');
let passed = 0; const failures = [];
const check = (name, ok, detail) => { if (ok) passed++; else { failures.push(name); console.log(`FAIL  ${name}\n      ${JSON.stringify(detail)}`.slice(0, 2600)); } };
const site = { page: worldPage(), status: 200, to: '', asked: [] };
const server = createServer((req, res) => {
  site.asked.push(req.url);
  if (site.to) { res.writeHead(302, { Location: site.to }); return res.end(); }
  res.writeHead(site.status, { 'Content-Type': 'text/html' }); res.end(site.status === 200 ? site.page : 'down');
});
await new Promise((ok) => server.listen(0, '0.0.0.0', ok));
const undoOrigin = sql("select pg_get_functiondef('private.bus_origin()'::regprocedure)");
const later = () => sql("update places.bus_source set seen_at = seen_at - interval '5 minutes'");
const stop = (key) => json(`select row_to_json(x) from (select s.id, s.updated_at as seen, s.place_id as place, p.lat, p.pcode, p.verified_by as by, v.id is not null as public from places.bus_stop s left join places.place p on p.id = s.place_id left join places.public_place v on v.id = p.id where s.source = 'jutc' and s.key = ${q(key)}) x`);

/** Publishing, buses in Go, and what people keep and send. */
async function publishing({ owner, staff, viewer, nobody, load }) {
  const seen = (number) => json(`select row_to_json(x) from (select id, updated_at as seen, state from places.bus_route where source = 'jutc' and number = ${q(number)} order by state = 'taken_down' limit 1) x`), act = (who, number, what, body = {}) => { const b = seen(number); return go(who, 'POST', `/admin/buses/routes/${b.id}/${what}`, { seen: b.seen, ...body }); };
  const plug = async (path, headers = {}) => { const r = await fetch(`${LOCAL_API_URL}/functions/v1/platform-catalog/v1${path}`, { headers }); return r.json(); }, me = (method, path, body, who = nobody) => go(who, method, path, body), home = async () => (await go(viewer, 'GET', '/admin/buses')).b, list = async (qs) => (await go(viewer, 'GET', `/admin/buses/list?${qs}`)).b;
  sql(CLEAR); await load(); sql(TAXIS);
  check('nothing is ready, nothing is live', (({ ready, live, buses }) => [ready, live, buses].join())(await home()) === '0,0,156', await home());
  let r = await act(owner, '2', 'publish'); check('a bus with unchecked ends: no', r.s === 409, r.text);
  sql(checked()); let h = await home(); check('checked: many are ready', h.ready > 100 && h.live === 0, h);
  check('nobody sees them yet', (await plug(`/go?country=JM&from=${TOWNS[0].id}&buses=1`)).buses.length === 0, 'seen');
  for (const [name, who] of [['staff', staff], ['someone who can only look', viewer]]) check(`${name} can't publish, take down or type a fare`, (await Promise.all([act(who, '2', 'publish'), act(who, '2', 'down'), act(who, '2', 'up'), act(who, '2', 'fare', { kind: 'cash', amount: 5, from: 'here', day: '2026-01-01' }), go(who, 'POST', '/admin/buses/publish', { mark: h.ready_mark })])).every((x) => x.s === 403), 'allowed');
  const [one, two] = await Promise.all([act(owner, '2', 'publish'), act(owner, '2', 'publish')]); check('two at once: one publishes', [one.s, two.s].sort().join() === '200,409', [one.text, two.text]);
  check('all of an old list: no', (await go(owner, 'POST', '/admin/buses/publish', { mark: h.ready_mark })).s === 409, 'published'); h = await home();
  const t0 = Date.now(); r = await go(owner, 'POST', '/admin/buses/publish', { mark: h.ready_mark }); check('publish all', r.s === 200 && r.b.published === h.ready, r.text); h = await home(); check('all live', h.live === r.b.published + 1 && h.ready === 0, h); console.log(`      published ${r.b.published} in ${Date.now() - t0} ms`);
  const all = await list('part=all'), next = await list('part=all&skip=50'); check('the list, 50 at a time, by number', all.total === 156 && all.rows.length === 50 && all.rows.slice(0, 3).map((x) => x.number).join() === '1,2,3' && !all.rows.some((x) => next.rows.some((y) => y.id === x.id)), all.rows.slice(0, 3));
  check('by part, kind and place', (await list('part=live')).total === h.live && (await list('kind=country')).total === 6 && (await list('q=cedarfield')).total > 0 && (await go(viewer, 'GET', '/admin/buses/list?part=x')).s === 400, 'wrong');
  // Go: the older app's answers don't change; the new ones have buses.
  const from = TOWNS[0].id, old = await plug(`/go?country=JM&from=${from}`), now = await plug(`/go?country=JM&from=${from}&buses=1`); check('the older app sees what it always saw', !('buses' in old) && old.to.length === 3 && JSON.stringify(now.to) === JSON.stringify(old.to), old); check('the new one has buses beside', now.buses.length > 3 && now.buses.every((b) => b.number && b.trip), now.buses);
  const to = now.buses.find((b) => b.fare === 100), w0 = await plug(`/ways?country=JM&from=${from}&to=${to.id}`), t1 = Date.now(), w1 = await plug(`/ways?country=JM&from=${from}&to=${to.id}&buses=1`); check('ways: the same, with buses', !('buses' in w0) && w1.buses.length > 0 && JSON.stringify(w1.ways) === JSON.stringify(w0.ways), w1); console.log(`      ways with ${w1.buses.length} buses in ${Date.now() - t1} ms`);
  check('cheapest first, none without a fare before one with', w1.buses.map((b) => b.fare ?? 1e9).every((n, i, a) => !i || a[i - 1] <= n), w1.buses.map((b) => b.fare));
  const first = w1.buses[0], page = (await plug(`/buses/${first.id}`)).bus, back = (await plug(`/buses/${page.back}`)).bus; check('its page, and the other way', page.number === first.number && page.stops.length >= 2 && page.company === 'JUTC' && back.from === page.to && back.stops[0].id === page.stops.at(-1).id, page);
  check('no lower fare anywhere (12)', !/"c1"|"c2"|:20[,}]|:25[,}]/.test(JSON.stringify([w1.buses, page, now.buses])), 'shown'); check('a bus that isn\'t there', (await plug('/buses/nothing')).bus === null && (await plug(`/buses/${'x'.repeat(90)}`)).bus === null, 'something');
  // Kept, and sent.
  await me('POST', '/join', {}); r = await me('PUT', `/saved/bus/${first.id}`); const kept = (await me('GET', '/saved')).b; check('saved', r.s === 200 && kept.buses?.[0]?.id === first.id, [r.text, kept]); check('one that isn\'t there can\'t be', (await me('PUT', '/saved/bus/nothing')).s === 404, 'saved');
  const key = randomUUID(), report = (body) => me('POST', '/bus-reports', { key: randomUUID(), bus: first.id, ...body }); r = await me('POST', '/bus-reports', { key, bus: first.id, what: 'fare', amount: 120 }); await me('POST', '/bus-reports', { key, bus: first.id, what: 'fare', amount: 120 }); check('a report, sent twice, counts once', r.s === 200 && sql('select count(*) from explorer.bus_report') === '1', r.text);
  check('bad ones are refused', (await Promise.all([report({ what: 'late' }), report({ what: 'stop' }), report({ what: 'stop', stop: 'x' }), report({ what: 'fare', amount: -4 }), report({ what: 'other', bus: 'x' })])).map((x) => x.s).join() === '422,422,422,422,404', 'taken'); check('signed out: no', (await go(null, 'POST', '/bus-reports', { key, bus: first.id, what: 'other' })).s === 401, 'taken');
  await report({ what: 'stop', stop: page.stops[0].id, note: 'It moved' }); const number = first.number, desk = (await go(viewer, 'GET', `/admin/buses/routes/${seen(number).id}`)).b; check('the owner sees both', desk.reports.length === 2 && (await home()).reports === 1 && (await list('part=reports')).total === 1, desk.reports);
  check('and the fare is what it was', (await plug(`/buses/${first.id}`)).bus.cash === page.cash, 'changed'); check('in what they sent', (await me('GET', '/me/reports')).b.rows.filter((x) => x.kind === 'bus').length === 2, 'missing');
  const decide = (who, body) => go(who, 'POST', `/admin/buses/routes/${seen(number).id}/reports`, { until: desk.reports[0].at, ...body }); check('turned down needs a why', (await decide(staff, { used: false })).s === 400, 'taken'); r = await decide(staff, { used: false, reason: "We checked, it's right" }); check('decided, and they\'re told', r.s === 200 && (await me('GET', '/me/alerts')).b.rows.some((x) => /left it as it was/.test(x.title)) && (await home()).reports === 0, r.text); check('once', (await decide(staff, { used: true })).s === 409, 'twice');
  const mine = (await me('GET', '/me/export')).b; check('in the copy of everything kept about them', JSON.stringify(mine).includes('bus_report'), Object.keys(mine));
  // An end stop goes: the bus is hidden, and Dominion says why (11). Moved only from the Buses page (14).
  const end = page.stops[0], bus = seen(number).id, patch = (who, body) => go(who, 'PATCH', `/admin/register/${end.id}`, body); sql(`update places.place set status = 'closed' where id = ${q(end.id)}`); const lost = (await go(viewer, 'GET', `/admin/buses/routes/${bus}`)).b; check('hidden, and says why', (await plug(`/buses/${first.id}`)).bus === null && lost.state === 'published' && lost.missing.length === 1 && ['start', 'end'].includes(lost.missing[0]), lost); check('and gone from Saved', (await me('GET', '/saved')).b.buses.length === 0, 'there'); sql(`update places.place set status = 'verified' where id = ${q(end.id)}`); check('and back', (await plug(`/buses/${first.id}`)).bus !== null, 'hidden');
  const other = await Promise.all([patch(staff, { lat: end.lat + 0.001, lng: end.lng, reason: 'Moved' }), patch(owner, { lat: end.lat + 0.001, lng: end.lng, reason: 'Moved' })]); check('another screen can\'t move it', other.every((x) => x.s >= 400 && x.s < 500) && other.some((x) => /Buses page/.test(x.text)) && sql(`select lat from places.place where id = ${q(end.id)}`) === String(end.lat), other.map((x) => [x.s, x.text]));
  // A blank fare typed in, taken down and put back.
  sql(`update places.bus_fare set ended_at = now() where kind in ('cash', 'card') and route_id = ${q(bus)}`); check('no fare: hidden', (await plug(`/buses/${first.id}`)).bus === null, 'there'); const fare = (body) => act(owner, number, 'fare', { kind: 'cash', amount: 110, from: 'The driver', day: '2026-12-01', ...body });
  check('bad fares are refused', (await Promise.all([fare({ amount: 0 }), fare({ from: '' }), fare({ day: '2026-02-31' }), fare({ day: '2040-01-01' }), fare({ kind: 'c1' })])).every((x) => x.s === 400), 'taken'); r = await fare({}); check('typed in, and it\'s back', r.s === 200 && (await plug(`/buses/${first.id}`)).bus?.cash === 110, r.text);
  r = await act(owner, number, 'down'); check('taken down, gone at once', r.s === 200 && (await plug(`/buses/${first.id}`)).bus === null, r.text); r = await act(owner, number, 'up'); check('put back, to publish again', r.s === 200 && seen(number).state === 'to_check', r.text);

}

/** The daily check, and what waits for the owner (13, 14, 16, 17, 18). */
async function changes({ owner, staff, viewer, load }) {
  const SECRET = sql("select value from private.fleet_ops_secrets where name = 'fleet_cron_secret'"), job = () => go(null, 'POST', '/jobs/bus-check', {}, { 'x-fleet-cron-secret': SECRET }), due = () => sql("update places.bus_source set next_at = now(), seen_at = seen_at - interval '5 minutes' where id = 'jutc'");
  const list = async (part) => (await go(viewer, 'GET', `/admin/buses/changes?part=${part}`)).b, answer = (who, i, what = 'use') => go(who, 'POST', `/admin/buses/changes/${what}`, { key: i.key, rev: i.rev }), of = (rows, number) => rows.find((r) => r.number === number), home = async () => (await go(viewer, 'GET', '/admin/buses')).b;
  const bus = (number) => json(`select row_to_json(x) from (select r.id, r.state, r.missed, (select amount::int from places.bus_fare where route_id = r.id and kind = 'cash' and ended_at is null) as cash from places.bus_route r where source = 'jutc' and number = ${q(number)}) x`);
  sql(CLEAR); site.page = worldPage(); await load(); sql(checked()); sql("select places.bus_put_out('jutc', array(select id from places.bus_now where source = 'jutc' and missing = '{}'), null)");
  // By itself: read, then compared, then nothing until the next morning.
  check('not without the key', [401, 403].includes((await go(null, 'POST', '/jobs/bus-check', {})).s), 'ran'); site.asked = []; let r = await job(); check('read today: nothing to do', r.s === 200 && !r.b.more && !site.asked.length, [r.text, site.asked]);
  site.page = worldPage(LATER, LATER_STOPS); due(); r = await job(); check('a day is due: it reads', r.s === 200 && r.b.more && site.asked.length === 1, [r.text, site.asked]); check('and changes nothing yet', (await home()).changes === 0, 'changed'); const t0 = Date.now(); r = await job(); console.log(`      compared ${LATER.length} buses in ${Date.now() - t0} ms`); check('then it compares', r.s === 200 && !r.b.more, r.text);
  let fares = await list('fares'), rest = await list('buses'), stops = await list('stops'); check('five fares', fares.rows.map((x) => x.number).join() === '1,2,3,8,10' && fares.all === 4 && fares.counts.fares === 5, fares);
  check('the buses', rest.rows.map((x) => x.number + x.what).join() === '12number,15stops,16stops,18kind,200new' && of(rest.rows, '16').ends === 1 && of(rest.rows, '15').ends === 0, rest); check('the stop', stops.total === 1 && stops.rows[0].what === 'moved' && stops.rows[0].buses > 0, stops); check('people see what they saw', bus('1').cash === 100 && !bus('200') && bus('11').missed === 1, bus('1'));
  due(); await job(); r = await job(); check('the second day: 11 is missing', (await list('buses')).rows.map((x) => x.number + x.what).join() === '11gone,12number,15stops,16stops,18kind,200new' && bus('11').state === 'published', r.text); check('counted on the page', (await home()).changes === 12, (await home()).changes);
  // Who, and only what was shown.
  for (const [name, who] of [['staff', staff], ['someone who can only look', viewer]]) check(`${name} can't answer`, (await Promise.all([answer(who, fares.rows[0]), answer(who, fares.rows[0], 'not-now'), answer(who, fares.rows[0], 'bring-back'), go(who, 'POST', '/admin/buses/changes/fares', { mark: fares.mark })])).every((x) => x.s === 403), 'allowed');
  const old = of(fares.rows, '1'); site.page = worldPage(LATER.map((b) => (b.id === '1' ? { ...b, cash: 130 } : b)), LATER_STOPS); await load(); check('it changed again: the old answer does nothing', (await answer(owner, old)).s === 409 && bus('1').cash === 100, bus('1')); check('nor does the old list', (await go(owner, 'POST', '/admin/buses/changes/fares', { mark: fares.mark })).s === 409, 'used');
  fares = await list('fares'); const [one, two] = await Promise.all([answer(owner, of(fares.rows, '1')), answer(owner, of(fares.rows, '1'))]); check('two at once: one works', [one.s, two.s].sort().join() === '200,409' && bus('1').cash === 130, [one.text, two.text]);
  fares = await list('fares'); r = await go(owner, 'POST', '/admin/buses/changes/fares', { mark: fares.mark }); check('the rest together, not the blank one', r.s === 200 && r.b.used === 3 && bus('2').cash === 120 && bus('10').cash === 100 && (await list('fares')).total === 1, r.text);
  r = await answer(owner, (await list('fares')).rows[0], 'not-now'); await load(); check('put away, and it stays', r.s === 200 && (await list('fares')).total === 0 && (await list('away')).total === 1, r.text); r = await answer(owner, (await list('away')).rows[0], 'bring-back'); check('and back', r.s === 200 && (await list('fares')).total === 1, r.text);
  // Each kind of answer.
  rest = (await list('buses')).rows; const twelve = bus('12').id, use = async (number) => answer(owner, of(rest, number)); check('an unchecked end: not yet', (await use('16')).s === 409, 'used'); const done = await Promise.all(['11', '12', '15', '18', '200'].map(use)); check('the others', done.every((x) => x.s === 200), done.map((x) => x.text)); check('as they should be', bus('11').state === 'taken_down' && bus('12R').id === twelve && bus('200').state === 'to_check', [bus('11'), bus('12R'), bus('200')]);
  const spot = stop(MOVED); r = await answer(owner, (await list('stops')).rows[0]); check('their new spot', r.s === 200 && stop(MOVED).lat === LATER_STOPS[MOVED].lat && stop(MOVED).place === spot.place, [r.text, stop(MOVED)]);
  await load(); check('and nothing asks again', (await home()).changes === 2, await list('buses'));
  // Staff ask to move a stop people use (18).
  const was = stop(MOVED), ask = (who, lat) => go(who, 'POST', `/admin/buses/stops/${sql(`select id from places.bus_stop where key = '${MOVED}'`)}`, { seen: stop(MOVED).seen, lat, lng: STOPS[MOVED].lng, town: was.pcode }); r = await ask(staff, was.lat + 0.001); check('staff ask, and nothing moves', r.s === 200 && r.b.asked && stop(MOVED).lat === was.lat, r.text); const asked = (await list('stops')).rows[0]; check('it waits', asked.what === 'asked' && asked.new.town, asked);
  r = await answer(owner, asked); check('the owner says yes', r.s === 200 && stop(MOVED).lat === Number((was.lat + 0.001).toFixed(6)) && stop(MOVED).by === staff.id, [r.text, stop(MOVED)]);
  // Down, then up again.
  Object.assign(site, { status: 503 }); for (let i = 0; i < 5; i++) { due(); r = await job(); } check('after its tries, Health goes red', r.s === 502 && r.b.why === 'The website said 503' && sql("select call_failing_since is not null from explorer.job_seen where job = 'plug-bus-check'") === 't', r.text); let h = await home(); check('and the page says why', h.failing && h.error === 'The website said 503' && h.changes === 2, h);
  Object.assign(site, { status: 200 }); due(); await job(); r = await job(); h = await home(); check('and clears', r.s === 200 && !h.failing && !h.error && sql("select call_failing_since is null from explorer.job_seen where job = 'plug-bus-check'") === 't', [r.text, h]);
  check('off', (await go(staff, 'POST', '/admin/buses/setting', { on: false })).s === 200 && (await home()).daily === false && (await go(staff, 'POST', '/admin/buses/setting', { on: 'x' })).s === 400 && (await go(viewer, 'POST', '/admin/buses/setting', { on: true })).s === 403, 'on'); due(); site.asked = []; sql('select private.invoke_plug_bus_check()'); await new Promise((ok) => setTimeout(ok, 2500)); check('off: the timer asks nothing', !site.asked.length, site.asked);
  await go(staff, 'POST', '/admin/buses/setting', { on: true }); sql('select private.invoke_plug_bus_check()'); for (let i = 0; i < 20 && !site.asked.length; i++) await new Promise((ok) => setTimeout(ok, 1000)); check('on: the timer looks', site.asked.length > 0, site.asked);
  check('bad asks', (await Promise.all([go(viewer, 'GET', '/admin/buses/changes?part=x'), go(viewer, 'GET', '/admin/buses/changes?skip=-1'), go(owner, 'POST', '/admin/buses/changes/use', {}), go(owner, 'POST', '/admin/buses/changes/fares', {})])).every((x) => x.s >= 400 && x.s < 500), 'a 500');
}

try {
  sql("select cron.alter_job(jobid, active := false) from cron.job where jobname = 'plug-bus-check'"); // it would ask while we do
  sql(CLEAR); sql(CLEAR_MAP); sql(MAP);
  sql(`create or replace function private.bus_origin() returns text language sql immutable set search_path = '' as $$ select 'http://host.docker.internal:${server.address().port}'::text $$`);
  sql("update platform.roles set level = 900 where name = 'platform_analyst'"); // let past the door, to check what these calls do. Put back at the end
  const [owner, staff, viewer, nobody] = await Promise.all([person('bus-owner', 'platform_owner'), person('bus-staff', 'platform_support'), person('bus-viewer', 'platform_analyst'), person('bus-nobody', null)]);
  const load = async (who = staff) => { later(); const a = await go(who, 'POST', '/admin/buses/check', {}), b = a.b?.more ? await go(who, 'POST', '/admin/buses/check', { more: true }) : null; return { a, b }; };
  if (demo) {
    const { a, b } = await load(); console.log('Loaded', a.text, b?.text); sql(TAXIS); sql(checked(Object.keys(STOPS).filter((k) => /lanternhill/.test(k))));
    sql("select places.bus_put_out('jutc', array(select id from places.bus_now where source = 'jutc' and missing = '{}' order by number limit 90), null)");
    for (let i = 0; i < 2; i++) { site.page = worldPage(LATER, LATER_STOPS); await load(); }
    sql("update places.bus_source set next_at = 'infinity' where id = 'jutc'"); // the made-up page is gone after this const h = (await go(viewer, 'GET', '/admin/buses')).b; console.log(`${h.live} live, ${h.ready} ready, ${h.left} stops to check, ${h.changes} changes`);
  } else {
    // Who may do what.
    const id = randomUUID(), seen = new Date().toISOString();
    await Promise.all([['GET', '/admin/buses'], ['GET', '/admin/buses/stops'], ['GET', '/admin/buses/next'], ['GET', '/admin/buses/town?lat=18&lng=-77'], ['POST', '/admin/buses/check', {}], ['POST', '/admin/buses/held', { use: true }], ['POST', '/admin/buses/stops/right', { right: [{ id, seen }], wrong: [] }], ['POST', '/admin/buses/stops/skip', { ids: [id] }], ['POST', `/admin/buses/stops/${id}`, { seen, lat: 18, lng: -77, town: 'x' }],
      ['GET', '/admin/buses/changes'], ['POST', '/admin/buses/changes/use', { key: 'x', rev: 'x' }], ['POST', '/admin/buses/changes/not-now', { key: 'x', rev: 'x' }], ['POST', '/admin/buses/changes/bring-back', { key: 'x', rev: 'x' }], ['POST', '/admin/buses/changes/fares', { mark: 'x' }], ['POST', '/admin/buses/setting', { on: true }], ['GET', '/admin/buses/list'], ['POST', '/admin/buses/publish', { mark: 'x' }], ['POST', `/admin/buses/routes/${id}/publish`, { seen }], ['POST', `/admin/buses/routes/${id}/down`, { seen }], ['POST', `/admin/buses/routes/${id}/up`, { seen }], ['POST', `/admin/buses/routes/${id}/fare`, { seen, kind: 'cash', amount: 5, from: 'here', day: '2026-01-01' }], ['POST', `/admin/buses/routes/${id}/reports`, { until: seen, used: true }]].map(async ([m, p, body]) => {
      const [out, no, see] = await Promise.all([go(null, m, p, body), go(nobody, m, p, body), go(viewer, m, p, body)]);
      check(`${m} ${p}: signed out`, out.s === 401, out.text); check(`${m} ${p}: not Dominion`, no.s === 403, no.text); check(`${m} ${p}: can only look`, see.s === (m === 'GET' ? 200 : 403), see.text);
    }));
    check('staff can\'t answer for the owner', (await go(staff, 'POST', '/admin/buses/held', { use: true })).s === 403, 'allowed');
    for (const t of ['bus_source', 'bus_stop', 'bus_item']) { const r = await fetch(`${LOCAL_API_URL}/rest/v1/${t}?select=*`, { headers: { apikey: ANON, Authorization: `Bearer ${nobody.token}`, 'Accept-Profile': 'places' } }); check(`${t} is closed`, r.status >= 400, r.status); }

    // A page that is down, cut off, moved away or missing its fares changes nothing (15).
    const none = () => json("select count(*) from places.bus_route where source = 'jutc'") === 0, whole = site.page;
    for (const [name, change, why] of [['down', { status: 503 }, 'The website said 503'], ['cut off at 131 buses', { page: whole.slice(0, whole.indexOf('"id":"132"')) }, 'The page was cut off'], ['no fares', { page: whole.replaceAll('"fares"', '"prices"') }, "The page changed and we couldn't read it"], ['sent away', { to: 'https://example.com/x' }, 'The link goes somewhere else'], ['too big', { page: whole + ' '.repeat(2_000_001) }, "It's too big to read"]]) {
      Object.assign(site, change); const { a } = await load(); Object.assign(site, { status: 200, page: whole, to: '' });
      const h = (await go(viewer, 'GET', '/admin/buses')).b; check(`${name}: nothing changes, and it says why`, a.s === 200 && a.b.why === why && !a.b.more && none() && h.error === why && !h.read_at, [a.text, h]);
    }
    site.page = worldPage(BUSES.slice(0, 149)); let r = await load(); check('the first one needs 150 buses', r.a.b.held && !r.a.b.more && none(), r.a.text);
    check('the owner throws it away', (await go(owner, 'POST', '/admin/buses/held', { use: false })).s === 200 && (await go(viewer, 'GET', '/admin/buses')).b.held === null && none(), 'kept');

    // Loaded, twice (1).
    site.page = whole; const t0 = Date.now(); r = await load(); const took = Date.now() - t0; console.log(`      read and loaded ${BUSES.length} buses in ${took} ms`);
    const count = () => sql("select (select count(*) from places.bus_route) || ',' || (select count(*) from places.bus_stop) || ',' || (select count(*) from places.bus_fare) || ',' || (select count(*) from places.bus_route_stop) || ',' || (select count(*) from places.place where operator = 'JUTC')"), had = count();
    check('loaded', r.a.b.more && r.b.s === 200 && had.startsWith('156,53,') && had.endsWith(',0'), [r.a.text, r.b?.text, had]); await load(); check('twice adds nothing, and nothing is on the map', count() === had, count());
    sql("update places.bus_source set loaded_at = null, seen_at = now()"); r = await go(staff, 'POST', '/admin/buses/check', {}); check('cut off a moment ago: carries on', r.s === 200 && !r.b.more && sql("select loaded_at = read_at from places.bus_source where id = 'jutc'") === 't', r.text);
    check('straight away again: wait', (await go(staff, 'POST', '/admin/buses/check', {})).s === 409, 'read');
    sql("update places.bus_source set claim = gen_random_uuid(), claim_until = now() + interval '1 minute', seen_at = null"); check('one at a time', (await go(staff, 'POST', '/admin/buses/check', {})).s === 409, 'two');
    sql("update places.bus_source set claim_until = now() - interval '1 second', loaded_at = null"); r = { b: await go(staff, 'POST', '/admin/buses/check', { more: true }) }; check('cut off half-way: done again with no doubles', r.b.s === 200 && count() === had && sql("select loaded_at = read_at from places.bus_source where id = 'jutc'") === 't', [r.b.text, count()]);
    // Later ones that look wrong are kept aside; the owner says yes.
    site.page = worldPage(BUSES.map((b, i) => (i === 3 ? { ...b, cash: 9000 } : b))); r = await load(); check('an odd fare is kept aside', r.a.b.held && /9,000/.test(r.a.b.why) && count() === had, r.a.text);
    check('used anyway', (await go(owner, 'POST', '/admin/buses/held', { use: true })).s === 200 && (await go(owner, 'POST', '/admin/buses/check', { more: true })).s === 200 && sql("select amount::int from places.bus_fare f join places.bus_route r on r.id = f.route_id where r.number = '4' and f.kind = 'cash' and ended_at is null") === '9000', 'not used');
    r = await load(); check('and the same page isn\'t asked about again', r.a.b.more && !r.a.b.held, r.a.text); site.page = whole; await load();

    // The stops.
    let n = (await go(viewer, 'GET', '/admin/buses/next')).b; check('the first stop is by itself', n.left === 53 && n.stop.name === 'Cedarfield Square' && n.stop.doubt.join() === 'named' && n.stop.towns[0].id === TOWNS[0].id && n.stop.town.id === TOWNS[8].id && n.stop.buses.length === 12, n);
    check('a town for a pin', (await go(viewer, 'GET', `/admin/buses/town?lat=${TOWNS[5].lat}&lng=${TOWNS[5].lng}`)).b.town.name === 'Limegate' && (await go(viewer, 'GET', '/admin/buses/town?lat=17.7&lng=-77.9')).b.town === null, 'wrong town');
    check('no pin, no town', (await go(viewer, 'GET', '/admin/buses/town')).s === 400, 'ok');
    const save = (who, key, body, at) => { const s = stop(key); return go(who, 'POST', `/admin/buses/stops/${s.id}`, { seen: at ?? s.seen, ...body }); }, pin = (t) => ({ lat: t.lat, lng: t.lng, town: t.id });
    const [one, two] = await Promise.all([save(staff, FIRST, pin(TOWNS[0])), save(owner, FIRST, pin(TOWNS[0]))]); check('two at once: the second is told', [one.s, two.s].sort().join() === '200,409', [one.text, two.text]);
    let s = stop(FIRST); check('the square is right now', s.public && s.pcode === TOWNS[0].id && s.lat === TOWNS[0].lat && [staff.id, owner.id].includes(s.by), s);
    const { b: near } = { b: await (await fetch(`${LOCAL_API_URL}/functions/v1/platform-catalog/v1/search?country=JM&q=Cedarfield%20Square`)).json() }; check('Roam Plug finds it as a place', JSON.stringify(near).includes('Cedarfield Square'), near);
    n = (await go(viewer, 'GET', '/admin/buses/next')).b; check('then up to ten together, none doubted', n.group.length > 1 && n.group.length <= 10 && !n.group.some((x) => /College|Harbour|Pinewood/.test(x.name)), n);
    const bad = stop('stop_twin'), right = n.group.map((x) => ({ id: x.id, seen: x.seen }));
    check('a doubted one can\'t be slipped in', (await go(staff, 'POST', '/admin/buses/stops/right', { right: [...right.slice(1), { id: bad.id, seen: bad.seen }], wrong: [] })).s === 409 && sql("select count(*) from places.place where operator = 'JUTC'") === '1', 'saved');
    check('rubbish is refused', (await Promise.all([{ right: 'x', wrong: [] }, { right: [], wrong: [] }, { right: [{ id: 'x' }], wrong: [] }, { right: [{ id: right[0].id, seen: 'x' }], wrong: [] }, { right: Array(11).fill(right[0]), wrong: [] }].map((b) => go(staff, 'POST', '/admin/buses/stops/right', b)))).every((x) => x.s >= 400 && x.s < 500), 'a 500');
    r = await go(staff, 'POST', '/admin/buses/stops/right', { right: right.slice(1), wrong: [right[0].id] }); check('the rest are right', r.s === 200 && r.b.saved === right.length - 1, r.text);
    n = (await go(viewer, 'GET', `/admin/buses/next?stop=${right[0].id}`)).b.stop; check('the tapped one is by itself', n.alone && !n.checked, n);
    check('a checked one can\'t be marked wrong from an old screen', (await go(staff, 'POST', '/admin/buses/stops/right', { right: [], wrong: [right[1].id] })).s === 200 && sql(`select alone from places.bus_stop where id = ${q(right[1].id)}`) === 'f', 'marked');
    check('joined to one that isn\'t checked: no', (await save(staff, 'stop_twin_gate', { same: stop('stop_twin').id })).s === 409, 'joined');
    await save(staff, 'stop_twin', pin(TOWNS[1])); r = await save(staff, 'stop_twin_gate', { same: stop('stop_twin').id }); check('joined', r.s === 200 && stop('stop_twin_gate').place === stop('stop_twin').place, r.text);
    const p = stop('stop_twin').place; r = await save(staff, 'stop_broken', { place: p }); check('a place we have', r.s === 200 && stop('stop_broken').place === p, r.text);
    check('bad pins and places', (await Promise.all([{ lat: 'x', lng: 1, town: 'x' }, { lat: 40, lng: -70, town: TOWNS[0].id }, { lat: 18, lng: -77, town: '' }, { place: 'nothing' }, { same: 'x' }].map((b) => save(staff, 'stop_wrong_parish', b)))).every((x) => x.s >= 400 && x.s < 500), 'a 500 or saved');
    sql("update places.bus_route set state = 'published' where number = '1'"); r = await save(staff, FIRST, pin(TOWNS[2])); check('a stop of a bus that is out: staff can only ask', r.b.asked && stop(FIRST).pcode === TOWNS[0].id, r.text); check('the owner can', (await save(owner, FIRST, pin(TOWNS[2]))).s === 200 && stop(FIRST).pcode === TOWNS[2].id, 'not moved');
    r = (await go(viewer, 'GET', '/admin/buses/stops?part=done&q=COLLEGE')).b; check('the checked list, by name', r.total === 2, r); check('and what is left', (await go(viewer, 'GET', '/admin/buses/stops?part=check')).b.total === (await go(viewer, 'GET', '/admin/buses')).b.left, 'different');
    await publishing({ owner, staff, viewer, nobody, load }); await changes({ owner, staff, viewer, load });
    check('page two', (await go(viewer, 'GET', '/admin/buses/stops?part=check&skip=-1')).s === 400, 'ok');
  }
} finally {
  server.close(); sql(undoOrigin); sql("update platform.roles set level = 500 where name = 'platform_analyst'"); peopleGone(); sql("select cron.alter_job(jobid, active := true) from cron.job where jobname = 'plug-bus-check'");
  if (!demo) { sql(CLEAR); sql(CLEAR_MAP); }
}
if (!demo) console.log(failures.length ? `\n${passed} passed, ${failures.length} failed` : `\nAll ${passed} passed`);
process.exit(failures.length ? 1 : 0);
