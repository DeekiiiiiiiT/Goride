#!/usr/bin/env node
/**
 * Roam Plug Partners server, called for real on the LOCAL test copy: every call, every kind of person.
 *   node scripts/partners-api-checks.mjs --slot=c     (the slot this worktree holds, started with pnpm testcopy)
 * Makes its own store and people, so the fake stores stay as they were. testcopy:reset clears them.
 * Numbers like "done 24" are the plan's done tests (docs/plans/plug-partners-auto-parts.md §11).
 */
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { DB_CONTAINER, LOCAL_API_URL, SLOT, ensureLogins, localSql, totpCode, countsWatch } from './lib/testcopyLocal.mjs';
const offNow = countsWatch();
import { guardSlot } from './lib/testcopySlots.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
guardSlot(SLOT, root, `run checks on slot ${SLOT.label}`);
const API = `${LOCAL_API_URL}/functions/v1/partners`;
const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
const sha = (s) => createHash('sha256').update(s).digest('hex');

// The local stack's own keys, read from its container; never printed.
const env = spawnSync('docker', ['inspect', DB_CONTAINER.replace('supabase_db_', 'supabase_edge_runtime_'), '--format', '{{range .Config.Env}}{{println .}}{{end}}'], { encoding: 'utf8' }).stdout;
const keyOf = (name) => (env.split('\n').find((l) => l.startsWith(`${name}=`)) || '').slice(name.length + 1).trim();
const [ANON, SERVICE] = [keyOf('SUPABASE_ANON_KEY'), keyOf('SUPABASE_SERVICE_ROLE_KEY')];
if (!ANON || !SERVICE) throw new Error('Is the test copy running? Its keys were not found.');

let passed = 0;
const failures = [];
function check(name, ok, detail) {
  if (ok) passed++;
  else { failures.push(name); console.log(`FAIL  ${name}\n      ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`.slice(0, 700)); }
}

async function auth(path, body, token = ANON) {
  const r = await fetch(`${LOCAL_API_URL}/auth/v1/${path}`, { method: 'POST', headers: { apikey: token === SERVICE ? SERVICE : ANON, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(`${path.split('?')[0]}: ${r.status} ${j.msg || j.message || j.error_code || ''}`);
  return j;
}
const signIn = async (email, password) => (await auth('token?grant_type=password', { email, password })).access_token;
async function newPerson(label) {
  const email = `api-${label.toLowerCase()}-${randomUUID().slice(0, 8)}@local.test`;
  const password = randomUUID();
  const u = await auth('admin/users', { email, password, email_confirm: true, user_metadata: { full_name: `Api ${label}` } }, SERVICE);
  const token = await signIn(email, password);
  return { id: u.id, email, token };
}
async function secondStep(token, secret) {
  const jwt = JSON.parse(Buffer.from(token.split('.')[1], 'base64url'));
  const factor = localSql(`select id from auth.mfa_factors where user_id = ${q(jwt.sub)} and status = 'verified' limit 1`);
  for (let i = 0; ; i++) {
    try {
      const ch = await auth(`factors/${factor}/challenge`, {}, token);
      return (await auth(`factors/${factor}/verify`, { challenge_id: ch.id, code: totpCode(secret) }, token)).access_token;
    } catch (e) {
      if (i >= 3) throw e;
      await new Promise((r) => setTimeout(r, 10_000)); // a code works once; wait for the next
    }
  }
}

/** One call. Answers { s: status, b: body, text, h }. A fresh request key unless one is given. */
async function go(who, method, path, body, key = randomUUID()) {
  const r = await fetch(API + path, {
    method,
    headers: { apikey: ANON, ...(who ? { Authorization: `Bearer ${who.token}` } : {}), 'Content-Type': 'application/json', 'Idempotency-Key': key },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let b = null;
  try { b = JSON.parse(text); } catch { /* not JSON */ }
  return { s: r.status, b, text, h: r.headers };
}
const is = (name, r, status, code) => check(name, r.s === status && (code === undefined || r.b?.code === code), `${r.s} ${r.text}`);
/** The same call by several people: { person: expected status }. */
async function each(name, people, expected, call) {
  await Promise.all(Object.entries(expected).map(async ([p, status]) => {
    const r = await call(people[p]);
    check(`${name}: ${p} gets ${status}`, r.s === status, `${r.s} ${r.text}`);
  }));
}

const { data: logins } = ensureLogins();
const testPerson = async (email) => {
  const login = Object.values(logins.accounts).find((l) => l.email === email);
  if (!login) throw new Error(`No login for ${email} in the logins file`);
  return { email, token: await signIn(email, login.password), secret: logins.dominionTotpSecret };
};

const [owner, manager, staff, joiner, unproven] = await Promise.all([newPerson('Owner'), newPerson('Manager'), newPerson('Staff'), newPerson('Joiner'), newPerson('Unproven')]);
const [other, roam1, analyst1] = await Promise.all(['testpartner-other@local.test', 'testdominion-owner@local.test', 'testdominion-analyst@local.test'].map(testPerson));
const [roam, analyst] = await Promise.all([roam1, analyst1].map(async (p) => ({ ...p, token: await secondStep(p.token, p.secret) })));
const outside = { token: ANON }; // a key, not a person
const P = { owner, manager, staff, other, roam, analyst, outside };

// 1. Join ------------------------------------------------------------------------------------------
const joinBody = {
  business: { name: 'Api Test Parts', phone: '876-555-0100', email: 'shop@local.test', parish: 'Kingston' },
  shop: { name: 'Main shop', parish: 'Kingston', lat: 18.01, lng: -76.79, hours: { mon: ['08:00', '17:00'], sun: null } },
};
const joinKey = randomUUID();
const joined = await go(owner, 'POST', '/join', joinBody, joinKey);
is('join (done 1)', joined, 201);
const B = joined.b.businessId; const SHOP = joined.b.shopId;
const joinedAgain = await go(owner, 'POST', '/join', joinBody, joinKey);
check('join sent twice makes one business', joinedAgain.b?.businessId === B, joinedAgain.text);
{
  const me = (await go(owner, 'GET', '/me')).b;
  const b = me.businesses?.[0];
  check('me: owner, waiting, one shop, only Auto Parts on (done 1, 2)', me.businesses.length === 1 && b.role === 'owner' && b.status === 'waiting' && b.shops.length === 1
    && b.sections.auto_parts === true && b.sections.mechanics === false && me.roamRole === null && me.secondStep === false, me);
}
is('signed out', await go(null, 'GET', '/me'), 401, 'signed_out');
is('a public key is not a person', await go(outside, 'GET', '/me'), 401, 'signed_out');
is('sections can\'t be sent (done 2)', await go(owner, 'POST', '/join', { ...joinBody, sections: { mechanics: true } }), 422, 'invalid');
is('mechanics can\'t be turned on in a business edit (done 2)', await go(owner, 'PATCH', `/b/${B}`, { sections: ['mechanics'] }), 422, 'invalid');
{
  const two = await Promise.all([1, 2].map(() => go(joiner, 'POST', '/join', joinBody)));
  await go(joiner, 'POST', '/join', joinBody);
  const r = await go(joiner, 'POST', '/join', joinBody);
  check('the 4th business in an hour: 429 with Retry-After (done 35)', two.every((x) => x.s === 201) && r.s === 429 && Number(r.h.get('retry-after')) > 0, `${r.s} ${r.text}`);
}

// 2. Invites and people -------------------------------------------------------------------------------
const invite = (email, role, key) => go(owner, 'POST', `/b/${B}/invites`, { email, role }, key);
/** The email isn't sent on the test copy, so give the invite a link we know. */
const linkFor = (inviteId) => { const token = sha(randomUUID()); localSql(`update partners.invite set token_hash = ${q(sha(token))} where id = ${q(inviteId)}`); return token; };
const mInvite = await invite(manager.email.toUpperCase(), 'manager');
is('owner invites a manager (done 20)', mInvite, 201);
check('an email that didn\'t go out says so', mInvite.b.emailSent === false, mInvite.text);
is('the same person twice', await invite(manager.email, 'staff'), 409, 'already_invited');
const mToken = linkFor(mInvite.b.inviteId);
{
  const look = await go(null, 'POST', '/invites/look', { token: mToken });
  check('the invite page before sign-in', look.s === 200 && look.b.business === 'Api Test Parts' && look.b.role === 'manager' && look.b.state === 'open', look.text);
  is('a made-up link', await go(null, 'POST', '/invites/look', { token: sha('nope') }), 404, 'invite_ended');
}
is('another email can\'t accept (done 20)', await go(staff, 'POST', '/invites/accept', { token: mToken }), 403, 'wrong_email');
is('the invited person accepts (done 20)', await go(manager, 'POST', '/invites/accept', { token: mToken }), 200);
is('a used link (done 20)', await go(manager, 'POST', '/invites/accept', { token: mToken }), 409, 'invite_used');
is('inviting someone already in', await invite(manager.email, 'staff'), 409, 'already_member');
const sInvite = await invite(staff.email, 'staff');
{
  const token = linkFor(sInvite.b.inviteId);
  const re = await go(owner, 'POST', `/b/${B}/invites/${sInvite.b.inviteId}/resend`, {});
  is('resend', re, 200);
  is('the old link stops working after a resend', await go(staff, 'POST', '/invites/accept', { token }), 409, 'invite_ended');
  localSql(`update partners.invite set expires_at = now() - interval '1 minute' where id = ${q(sInvite.b.inviteId)}`);
  const late = linkFor(sInvite.b.inviteId);
  is('an expired link (done 20)', await go(staff, 'POST', '/invites/accept', { token: late }), 409, 'invite_expired');
  await go(owner, 'POST', `/b/${B}/invites/${sInvite.b.inviteId}/resend`, {});
  is('staff joins', await go(staff, 'POST', '/invites/accept', { token: linkFor(sInvite.b.inviteId) }), 200);
}
{
  const r = await invite(unproven.email, 'staff');
  localSql(`update auth.users set email_confirmed_at = null where id = ${q(unproven.id)}`);
  is('an email nobody proved can\'t accept', await go(unproven, 'POST', '/invites/accept', { token: linkFor(r.b.inviteId) }), 403, 'wrong_email');
  is('cancel an invite', await go(owner, 'DELETE', `/b/${B}/invites/${r.b.inviteId}`), 200);
  is('cancel it twice', await go(owner, 'DELETE', `/b/${B}/invites/${r.b.inviteId}`), 409, 'invite_ended');
}
{
  localSql(`update auth.users set raw_user_meta_data = jsonb_build_object('full_name', repeat('Win a prize ', 200)) where id = ${q(joiner.id)}`);
  const me = await go(joiner, 'GET', '/me');
  check('a very long name is cut to 80 letters', me.b.name.length === 80, me.b.name);
}
const people = (await go(owner, 'GET', `/b/${B}/people`)).b;
const memberId = (p) => people.members.find((m) => m.email === p.email)?.id;
check('staff list: 3 people, no open invites', people.members.length === 3 && people.invites.length === 0 && people.members.every((m) => m.name.startsWith('Api ')), people);

// 3. Stock ----------------------------------------------------------------------------------------------
const PADS = '7e57a000-0000-4000-8000-000000000101'; // fake catalogue: confirmed
const PENDING = '7e57a000-0000-4000-8000-000000000103';
const ROOMY = 'a7e5ca70-0000-4000-8000-000000000001';
const add = (who, x) => go(who, 'POST', `/b/${B}/stock`, { shopId: SHOP, count: 0, name: 'X', ...x });
const pads = await add(manager, { name: 'Front pads', brand: 'Toyota', partNumber: 'TC-04465-B1010', partMasterId: PADS, sku: 'PADS', barcode: '5551', price: 4500, cost: 3111.11, count: 4, lowStockAt: 2, shelfSpot: 'Aisle 3', partType: 'genuine' });
is('manager adds a part (done 3)', pads, 201);
const padsId = pads.b.itemId;
const oil = (await add(manager, { name: 'Oil', sku: 'OIL', price: 7000, count: 10 })).b.itemId;
const filter = (await add(manager, { name: 'Filter', price: 500, cost: 3111.11, count: 5, condition: 'used' })).b.itemId;
is('a pending catalogue part can\'t be linked (done 4)', await add(manager, { partMasterId: PENDING }), 422, 'part_not_confirmed');
{
  const r = await add(manager, { sku: 'pads' });
  check('the same SKU opens the one that\'s there', r.s === 409 && r.b.code === 'duplicate_item' && r.b.itemId === padsId, r.text);
}
{
  const d = await go(manager, 'GET', `/b/${B}/stock/${padsId}`);
  check('item page: part, count, cost for a manager (done 3, 47)', d.b.part?.partNumber === 'TC-04465-B1010' && d.b.onHand === 4 && d.b.cost === 3111.11, d.text);
  const f = await go(staff, 'GET', `/b/${B}/stock/${padsId}/fits`);
  check('fits the Roomy (done 3)', f.b.cars.length > 0 && f.b.cars.every((x) => x.model === 'Roomy') && f.b.more === false, f.text);
  const s = await go(staff, 'GET', `/b/${B}/stock?q=5551`);
  check('a scanned barcode finds its item (done 14)', s.b.exactId === padsId, s.text);
  const low = await go(staff, 'GET', `/b/${B}/stock?notLinked=1&sort=count`);
  check('not linked, by count', low.b.items.map((x) => x.onHand).join() === '5,10', low.text);
  const p1 = await go(staff, 'GET', `/b/${B}/stock?limit=2`);
  const p2 = await go(staff, 'GET', `/b/${B}/stock?limit=2&${new URLSearchParams(p1.b.next)}`);
  check('pages: every part once', [...p1.b.items, ...p2.b.items].map((x) => x.name).join() === 'Filter,Front pads,Oil' && p2.b.next === null, [p1.b.next, p2.text]);
  for (const sort of ['recent', 'count']) {
    const a = await go(staff, 'GET', `/b/${B}/stock?limit=1&sort=${sort}`);
    const b = await go(staff, 'GET', `/b/${B}/stock?limit=9&sort=${sort}&${new URLSearchParams(a.b.next)}`);
    check(`pages by ${sort}`, new Set([...a.b.items, ...b.b.items].map((x) => x.id)).size === 3, [a.text, b.text]);
  }
  const t = await go(staff, 'GET', `/b/${B}/home?shop=${SHOP}`);
  check('home tiles (done 19)', t.b.items === 3 && t.b.low === 0 && t.b.notLinked === 2, t.text);
}
{
  const models = await go(staff, 'GET', '/catalogue/cars');
  check('car picker: only cars with parts', models.b.models.some((m) => m.model === 'Roomy'), models.text);
  const cars = await go(staff, 'GET', '/catalogue/cars?make=toyota&model=roomy');
  check('car versions', cars.b.cars.some((c) => c.id === ROOMY), cars.text);
  const parts = await go(staff, 'GET', `/catalogue/parts?car=${ROOMY}`);
  check('parts for a car: confirmed only (done 4)', parts.b.parts.some((p) => p.id === PADS) && !parts.b.parts.some((p) => p.id === PENDING), parts.text);
  const none = await go(staff, 'GET', '/catalogue/parts?q=TC-0986');
  check('a pending part isn\'t found (done 4)', none.b.parts.length === 0, none.text);
  is('the catalogue is for partners and Roam', await go(unproven, 'GET', '/catalogue/parts?q=pad'), 403, 'not_allowed');
}

// 4. Who may do what (done 13, 24, 25, 26) ------------------------------------------------------------------
const bad = randomUUID();
await each('see stock', P, { owner: 200, manager: 200, staff: 200, other: 404, roam: 404, analyst: 404, outside: 401 }, (w) => go(w, 'GET', `/b/${B}/stock`));
for (const path of ['', '/shops', '/home', '/moves', `/stock/${padsId}`, `/stock/${padsId}/fits`]) await each(`GET ${path || '/'}`, P, { staff: 200, other: 404 }, (w) => go(w, 'GET', `/b/${B}${path}`));
await each('see people', P, { manager: 403, staff: 403, other: 404 }, (w) => go(w, 'GET', `/b/${B}/people`));
await each('see uploads', P, { manager: 200, staff: 403, other: 404 }, (w) => go(w, 'GET', `/b/${B}/uploads`));
const upStart = { shopId: SHOP, fileName: 'a.csv', fingerprint: sha('matrix'), rows: 1 };
const managerOnly = [
  ['add a part', 'POST', '/stock', { shopId: SHOP, name: 'N', count: 1 }], ['edit a part', 'PATCH', `/stock/${oil}`, { price: 1 }],
  ['archive', 'POST', `/stock/${oil}/archive`, {}], ['restore', 'POST', `/stock/${oil}/restore`, {}],
  ['correct', 'POST', '/moves', { kind: 'correction', itemId: oil, qty: 9, expected: 10, reason: 'Lost' }],
  ['sort faulty', 'POST', `/stock/${oil}/faulty`, { qty: 1, outcome: 'fixed' }], ['transfer', 'POST', '/transfers', { itemId: oil, toShopId: SHOP, qty: 1 }],
  ['undo a move', 'POST', `/moves/${bad}/undo`, { reason: 'x' }], ['undo a sale', 'POST', `/sales/${bad}/undo`, { reason: 'x' }],
  ['see price changes', 'GET', '/prices', undefined], ['change prices', 'POST', '/prices', { how: 'typed', percent: null, amount: null, round: null, items: [{ id: bad, was: 1, price: 2 }] }],
  ['start an upload', 'POST', '/uploads', upStart], ['send upload rows', 'POST', `/uploads/${bad}/rows`, { rows: [{ rowNo: 1, cells: {} }] }],
  ['check an upload', 'POST', `/uploads/${bad}/check`, {}], ['load an upload', 'POST', `/uploads/${bad}/load`, {}],
];
for (const [name, m, path, body] of managerOnly) await each(name, P, { staff: 403, other: 404, roam: 404 }, (w) => go(w, m, `/b/${B}${path}`, body));
const ownerOnly = [
  ['edit the business', 'PATCH', '', { name: 'Hacked' }], ['close the business', 'POST', '/close', { name: 'Api Test Parts' }],
  ['add a shop', 'POST', '/shops', { name: 'S', parish: 'Kingston' }], ['edit a shop', 'PATCH', `/shops/${SHOP}`, { name: 'S' }], ['close a shop', 'POST', `/shops/${SHOP}/close`, {}],
  ['invite', 'POST', '/invites', { email: 'x@local.test', role: 'staff' }], ['resend an invite', 'POST', `/invites/${sInvite.b.inviteId}/resend`, {}], ['cancel an invite', 'DELETE', `/invites/${sInvite.b.inviteId}`],
  ['change a role', 'PATCH', `/people/${memberId(staff)}`, { role: 'owner' }], ['remove a person', 'DELETE', `/people/${memberId(owner)}`],
];
for (const [name, m, path, body] of ownerOnly) await each(name, P, { manager: 403, staff: 403, other: 404, roam: 404 }, (w) => go(w, m, `/b/${B}${path}`, body));
{
  // Ids of this store sent through the other store's own address (done 24).
  const theirs = (await go(other, 'GET', '/me')).b.businesses[0];
  const base = `/b/${theirs.id}`;
  const tries = [
    ['GET', `/stock/${padsId}`], ['GET', `/stock/${padsId}/fits`], ['PATCH', `/stock/${padsId}`, { price: 1 }], ['POST', `/stock/${padsId}/archive`, {}],
    ['POST', '/sales', { shopId: theirs.shops[0].id, lines: [{ itemId: padsId, qty: 1, price: 1 }] }], ['POST', '/sales', { shopId: SHOP, lines: [{ itemId: padsId, qty: 1 }] }],
    ['POST', '/moves', { kind: 'received', itemId: padsId, qty: 1 }], ['POST', '/stock', { shopId: SHOP, name: 'X', count: 1 }], ['PATCH', `/shops/${SHOP}`, { name: 'X' }],
    ['DELETE', `/people/${memberId(staff)}`], ['POST', '/uploads', { ...upStart }],
  ];
  for (const [m, path, body] of tries) is(`other store, our id: ${m} ${path.replace(/[0-9a-f-]{36}/g, ':id')}`, await go(other, m, base + path, body), 404, 'not_found');
  const mv = await go(other, 'GET', `${base}/moves?item=${padsId}`);
  check('other store, our item in the moves filter: nothing', mv.s === 200 && mv.b.moves.length === 0, mv.text);
}

// 5. Selling, returns, corrections (done 5–11, 40–48) ---------------------------------------------------------
const sell = (who, lines, key) => go(who, 'POST', `/b/${B}/sales`, { shopId: SHOP, lines }, key);
const sKey = randomUUID();
const one = await sell(staff, [{ itemId: padsId, qty: 1 }], sKey);
check('staff sell one (done 5)', one.s === 201 && one.b.items[0].onHand === 3 && one.b.total === 4500, one.text);
const oneAgain = await sell(staff, [{ itemId: padsId, qty: 1 }], sKey);
check('the same sale sent twice is one sale (done 7)', oneAgain.b?.saleId === one.b.saleId && (await go(staff, 'GET', `/b/${B}/stock/${padsId}`)).b.onHand === 3, oneAgain.text);
{
  const changed = await sell(staff, [{ itemId: padsId, qty: 2 }], sKey);
  check('the same request key with another count is refused, and sells nothing', changed.s === 409 && changed.b.code === 'request_changed' && (await go(staff, 'GET', `/b/${B}/stock/${padsId}`)).b.onHand === 3, changed.text);
}
{
  const r = await sell(staff, [{ itemId: padsId, qty: 4 }]);
  check('sell 4 of 3 (done 6)', r.s === 409 && r.b.message.startsWith('Only 3 in stock') && r.b.lines?.[0]?.onHand === 3, r.text);
}
const three = await sell(staff, [{ itemId: padsId, qty: 1 }, { itemId: oil, qty: 2, price: 6500 }, { itemId: filter, qty: 1 }]);
is('a sale of 3 parts (done 40)', three, 201);
{
  const short = await sell(staff, [{ itemId: padsId, qty: 1 }, { itemId: filter, qty: 99 }]);
  check('one part short: nothing sold, only that line named (done 41)', short.s === 409 && short.b.lines.length === 1 && short.b.lines[0].itemId === filter, short.text);
  const d = await go(staff, 'GET', `/b/${B}/sales/${three.b.saleId}`);
  check('the sale page: 3 lines and the right total (done 40)', d.b.lines.length === 3 && d.b.total === 18000 && d.b.who === 'Api Staff' && d.b.undoBlocked === null, d.text);
  const sold = d.b.lines[1].id;
  const ret = await go(staff, 'POST', `/b/${B}/moves`, { kind: 'returned', itemId: oil, qty: 1, reason: 'Faulty', sellable: false, returnsMoveId: sold });
  check('a faulty return is kept apart (done 11, 45)', ret.s === 201 && ret.b.faulty === 1 && ret.b.onHand === 8, ret.text);
  is('return more than was sold (done 44)', await go(staff, 'POST', `/b/${B}/moves`, { kind: 'returned', itemId: oil, qty: 2, reason: 'Other', sellable: true, returnsMoveId: sold }), 409, 'more_than_sold');
  is('undo a sale with a return (done 44)', await go(manager, 'POST', `/b/${B}/sales/${three.b.saleId}/undo`, { reason: 'x' }), 409, 'has_return');
  is('manager sorts it out (done 46)', await go(manager, 'POST', `/b/${B}/stock/${oil}/faulty`, { qty: 1, outcome: 'thrown_away' }), 200);
  const c = await go(manager, 'POST', `/b/${B}/moves`, { kind: 'correction', itemId: filter, qty: 9, expected: 5, reason: 'Counted the shelf' });
  check('an old count on screen (done 8)', c.s === 409 && c.b.code === 'stock_changed' && c.b.onHand === 4, c.text);
  const ok = await go(manager, 'POST', `/b/${B}/moves`, { kind: 'correction', itemId: filter, qty: 9, expected: 4, reason: 'Counted the shelf' });
  is('correct the count (done 9)', ok, 201);
  is('undo it (done 10)', await go(manager, 'POST', `/b/${B}/moves/${ok.b.moveId}/undo`, { reason: 'Mistake' }), 200);
  is('undo it twice (done 10)', await go(manager, 'POST', `/b/${B}/moves/${ok.b.moveId}/undo`, { reason: 'Mistake' }), 409, 'already_undone');
  is('staff can\'t enter a cost', await go(staff, 'POST', `/b/${B}/moves`, { kind: 'received', itemId: filter, qty: 1, cost: 5 }), 403, 'not_allowed');
  is('staff receive', await go(staff, 'POST', `/b/${B}/moves`, { kind: 'received', itemId: filter, qty: 1, note: 'Invoice 7' }), 201);
  const mv = await go(staff, 'GET', `/b/${B}/moves?kinds=sold,undo&limit=2`);
  const mv2 = await go(staff, 'GET', `/b/${B}/moves?kinds=sold,undo&limit=50&${new URLSearchParams(mv.b.next)}`);
  check('moves: filtered, paged, none twice', new Set([...mv.b.moves, ...mv2.b.moves].map((m) => m.id)).size === 5 && mv2.b.next === null, [mv.text, mv2.text]);
  const today = new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);
  check('moves for today in Jamaica', (await go(staff, 'GET', `/b/${B}/moves?from=${today}&to=${today}`)).b.moves.length > 5);
  check('moves before today', (await go(staff, 'GET', `/b/${B}/moves?to=2026-01-01`)).b.moves.length === 0);
}

// 6. Shops and transfers (done 12, 49) --------------------------------------------------------------------------
const shop2 = await go(owner, 'POST', `/b/${B}/shops`, { name: 'Second shop', parish: 'St James' });
is('owner adds a shop', shop2, 201);
{
  const t = await go(manager, 'POST', `/b/${B}/transfers`, { itemId: padsId, toShopId: shop2.b.shopId, qty: 1 });
  check('move one across (done 12)', t.s === 201 && t.b.from.onHand === 1 && t.b.to.onHand === 1, t.text);
  const there = await go(manager, 'GET', `/b/${B}/stock/${t.b.to.itemId}`);
  check('made there with no shelf spot (done 49)', there.b.shelfSpot === null && there.b.sku === 'PADS' && there.b.price === 4500, there.text);
  is('close a shop with stock', await go(owner, 'POST', `/b/${B}/shops/${shop2.b.shopId}/close`, {}), 409, 'location_has_stock');
  const out = (await go(manager, 'GET', `/b/${B}/moves?kinds=transfer_out`)).b.moves[0];
  check('the move names both shops', out.shopId === SHOP && out.otherShopId === shop2.b.shopId, out);
  is('undo the transfer (done 12)', await go(manager, 'POST', `/b/${B}/moves/${out.id}/undo`, { reason: 'Wrong shop' }), 200);
  is('close the empty shop', await go(owner, 'POST', `/b/${B}/shops/${shop2.b.shopId}/close`, {}), 200);
  is('nothing goes into a closed shop', await go(manager, 'POST', `/b/${B}/transfers`, { itemId: padsId, toShopId: shop2.b.shopId, qty: 1 }), 409, 'location_closed');
  const e = await go(owner, 'PATCH', `/b/${B}/shops/${SHOP}`, { phone: '876-555-0199' });
  const s = (await go(staff, 'GET', `/b/${B}/shops`)).b.shops[0];
  check('edit one field, the rest stays', e.s === 200 && s.phone === '876-555-0199' && s.name === 'Main shop' && s.lat === 18.01 && s.hours.mon[0] === '08:00', s);
  is('a pin outside Jamaica', await go(owner, 'PATCH', `/b/${B}/shops/${SHOP}`, { lat: 40, lng: -74 }), 422, 'lat');
}
{
  is('edit a part', await go(manager, 'PATCH', `/b/${B}/stock/${filter}`, { cost: 3222.22, partType: 'aftermarket' }), 200);
  const d = (await go(manager, 'GET', `/b/${B}/stock/${filter}`)).b;
  check('only what was sent changes', d.cost === 3222.22 && d.partType === 'aftermarket' && d.price === 500 && d.condition === 'used', d);
  is('edit to a SKU already used', await go(manager, 'PATCH', `/b/${B}/stock/${filter}`, { sku: 'oil' }), 409, 'duplicate_item');
  is('archive with stock', await go(manager, 'POST', `/b/${B}/stock/${filter}/archive`, {}), 409, 'has_stock');
  const x = (await add(manager, { name: 'Empty' })).b.itemId;
  is('archive an empty one', await go(manager, 'POST', `/b/${B}/stock/${x}/archive`, {}), 200);
  check('it leaves the list and shows under Archived', !(await go(staff, 'GET', `/b/${B}/stock`)).b.items.some((i) => i.id === x) && (await go(staff, 'GET', `/b/${B}/stock?archived=1`)).b.items.some((i) => i.id === x));
  is('restore it', await go(manager, 'POST', `/b/${B}/stock/${x}/restore`, {}), 200);
}

// 7. Stock lists (done 15–18, 51) ----------------------------------------------------------------------------------
async function sendList(who, name, rows, shop = SHOP) {
  const fingerprint = sha(JSON.stringify(rows));
  const start = await go(who, 'POST', `/b/${B}/uploads`, { shopId: shop, fileName: name, fingerprint, rows: rows.length });
  if (start.s !== 201) return { start };
  const id = start.b.batchId;
  const pages = [];
  for (let i = 0; i < rows.length; i += 500) pages.push(rows.slice(i, i + 500).map((cells, j) => ({ rowNo: i + j + 1, cells })));
  for (const p of pages) { const r = await go(who, 'POST', `/b/${B}/uploads/${id}/rows`, { rows: p }); if (r.s !== 200) return { start, id, bad: r }; }
  return { start, id, check: await go(who, 'POST', `/b/${B}/uploads/${id}/check`, {}) };
}
{
  const rows = Array.from({ length: 500 }, (_, i) => ({ name: `Part ${i}`, sku: `UP-${i}`, count: i % 7, price: 'J$1,200', cost: 3111.11, shelfSpot: 'B1', partType: 'Genuine' }));
  for (let i = 0; i < 20; i++) rows[i * 20] = { ...rows[i * 20], ...(i % 2 ? { price: 'ask' } : { partNumber: '1-Mar' }) };
  rows[1] = { name: 'Oil filter', brand: 'toyota', partNumber: 'tc 15601 b2030', count: 3 };
  const u = await sendList(manager, 'stock.csv', rows);
  is('500 rows sent and checked', u.check, 200);
  const look = await go(manager, 'GET', `/b/${B}/uploads/${u.id}?show=skipped&limit=500`);
  check('20 bad rows with reasons (done 15)', look.b.counts.skipped === 20 && look.b.counts.new === 480 && look.b.counts.matched === 1 && look.b.rows.length === 20
    && look.b.rows.every((r) => ['Part number looks like a date', "Price isn't a number"].includes(r.problem)), look.b.counts);
  const before = await go(staff, 'GET', `/b/${B}/home?shop=${SHOP}`);
  check('nothing is in stock before Load', before.b.items === 4, before.text);
  const load = await go(manager, 'POST', `/b/${B}/uploads/${u.id}/load`, {});
  check('480 loaded, 20 skipped (done 15)', load.b.loaded === 480 && load.b.skipped === 20, load.text);
  const again = await sendList(manager, 'stock.csv', rows);
  check('the same file here again (done 16)', again.start.s === 409 && again.start.b.code === 'already_loaded' && Boolean(again.start.b.loadedAt), again.start.text);
  const v2 = await sendList(manager, 'stock2.csv', [{ name: 'Part 1', sku: 'up-1', count: 1, brand: 'TRW' }, { name: 'Part 2', sku: 'UP-2', count: 50 }]);
  const seen = await go(manager, 'GET', `/b/${B}/uploads/${v2.id}`);
  check('an edited list updates by SKU (done 17)', seen.b.counts.updated === 1 && seen.b.counts.new === 1, seen.text);
  is('load it', await go(manager, 'POST', `/b/${B}/uploads/${v2.id}/load`, {}), 200);
  const p2 = (await go(manager, 'GET', `/b/${B}/stock?q=UP-2&sort=name`)).b.items.find((i) => i.sku === 'UP-2');
  check('count changed, empty cells kept (done 17, 51)', p2.onHand === 50 && p2.shelfSpot === 'B1' && p2.cost === 3111.11 && p2.partType === 'genuine', p2);
  const past = await go(manager, 'GET', `/b/${B}/uploads`);
  check('past uploads', past.b.uploads.length === 2 && past.b.uploads[1].loaded === 480 && past.b.uploads[1].who === 'Api Manager', past.text);
  is('5,001 rows', await go(manager, 'POST', `/b/${B}/uploads`, { shopId: SHOP, fileName: 'x.csv', fingerprint: sha('big'), rows: 5001 }), 413, 'too_many_rows');
  const part = await go(manager, 'POST', `/b/${B}/uploads`, { shopId: SHOP, fileName: 'half.csv', fingerprint: sha('half'), rows: 2 });
  await go(manager, 'POST', `/b/${B}/uploads/${part.b.batchId}/rows`, { rows: [{ rowNo: 1, cells: { name: 'A', count: 1 } }] });
  is('a file that only half arrived can\'t be checked', await go(manager, 'POST', `/b/${B}/uploads/${part.b.batchId}/check`, {}), 409, 'rows_missing');
  is('or loaded', await go(manager, 'POST', `/b/${B}/uploads/${part.b.batchId}/load`, {}), 409, 'not_checked');
  const noLink = await sendList(manager, 'links.csv', [{ name: 'Discs', brand: 'Toyota', partNumber: 'TC-43512-B1070', count: 1 }]);
  await go(manager, 'POST', `/b/${B}/uploads/${noLink.id}/load`, { noLinks: [1] });
  check('an unticked match isn\'t linked', (await go(staff, 'GET', `/b/${B}/stock?q=TC-43512`)).b.items[0]?.linked === false);
  const rep = await sendList(manager, 'repeat.csv', [{ name: 'Plug', brand: 'NGK', partNumber: 'BKR-6E', count: 3 }, { name: 'Spark plug', brand: 'ngk', partNumber: 'bkr6e', count: 2 }, { name: 'n'.repeat(1200), count: 1 }]);
  const repSeen = await go(manager, 'GET', `/b/${B}/uploads/${rep.id}`);
  check('no SKU: the same part twice keeps the first row; a very long cell skips only its row', repSeen.b.counts?.new === 1 && repSeen.b.counts.skipped === 2 && repSeen.b.rows[1].problem === 'This part is in the file twice', repSeen.text);
  const big = Array.from({ length: 5000 }, (_, i) => ({ name: `Big ${i}`, partNumber: `BIG-${i}`, count: i % 5 }));
  const t0 = Date.now();
  const b = await sendList(owner, 'big.csv', big);
  const bl = await go(owner, 'POST', `/b/${B}/uploads/${b.id}/load`, {});
  const secs = (Date.now() - t0) / 1000;
  check('5,000 rows send, check and load (done 18)', bl.s === 200 && bl.b.loaded === 5000, bl.text);
  console.log(`      5,000 rows took ${secs.toFixed(1)} s from start to finish`);
}

// 8. Cost never reaches staff or Roam (done 47) -------------------------------------------------------------------------
{
  const paths = ['', '/stock?limit=100', '/stock?q=filter', `/stock/${padsId}`, `/stock/${filter}`, '/moves?limit=100', `/sales/${three.b.saleId}`, '/home', '/shops'];
  const seen = (await Promise.all(paths.map((p) => go(staff, 'GET', `/b/${B}${p}`)))).map((r) => r.text).join('\n');
  check('staff answers never carry a cost', !/cost|3111\.11|3222\.22/i.test(seen + one.text + oneAgain.text + three.text), seen.match(/.{60}(cost|3111\.11|3222\.22).{40}/i)?.[0]);
  const mgr = (await go(manager, 'GET', `/b/${B}/moves?item=${filter}`)).b.moves;
  // Its cost was changed to 3,222.22 after these moves.
  check('a manager does see it, saved as it was that day (done 48)', mgr.length > 0 && mgr.every((m) => m.cost === 3111.11), mgr);
}

// 9. Roam Plug Admin (done 25–30) ---------------------------------------------------------------------------------------------
const adminGets = ['/admin/businesses', `/admin/businesses/${B}`, '/admin/stock?q=front', '/admin/unlinked', `/admin/link?business=${B}&part=${PADS}`, '/admin/log'];
for (const path of adminGets) {
  const label = path.replace(/[0-9a-f-]{36}/g, ':id');
  await each(label, { ...P, roam1, analyst1 }, { roam: 200, analyst: 200, owner: 403, staff: 403, roam1: 403, analyst1: 403, outside: 401 }, (w) => go(w, 'GET', path));
}
is('no second step (done 25)', await go(roam1, 'GET', '/admin/businesses'), 403, 'mfa_required');
const adminPosts = [[`/admin/businesses/${B}/approve`, {}], [`/admin/businesses/${B}/suspend`, { reason: 'x' }], [`/admin/businesses/${B}/reopen`, { reason: 'x' }], ['/admin/link', { businessId: B, partId: PADS, itemIds: [oil] }]];
for (const [path, body] of adminPosts) await each(path.replace(/[0-9a-f-]{36}/g, ':id'), { ...P, roam1 }, { analyst: 403, owner: 403, roam1: 403 }, (w) => go(w, 'POST', path, body));
{
  is('approve (done 27)', await go(roam, 'POST', `/admin/businesses/${B}/approve`, {}), 200);
  is('approve twice', await go(roam, 'POST', `/admin/businesses/${B}/approve`, {}), 409, 'wrong_status');
  check('the store sees it (done 27)', (await go(staff, 'GET', '/me')).b.businesses[0].status === 'approved');
  is('suspend needs a reason', await go(roam, 'POST', `/admin/businesses/${B}/suspend`, { reason: ' ' }), 422, 'invalid');
  is('suspend (done 28)', await go(roam, 'POST', `/admin/businesses/${B}/suspend`, { reason: 'Checking stock' }), 200);
  check('the store sees why (done 28)', (await go(owner, 'GET', '/me')).b.businesses[0].statusReason === 'Checking stock');
  const blocked = [
    ['POST', '/sales', { shopId: SHOP, lines: [{ itemId: padsId, qty: 1 }] }], ['POST', '/moves', { kind: 'received', itemId: padsId, qty: 1 }], ['POST', '/stock', { shopId: SHOP, name: 'X', count: 1 }],
    ['PATCH', `/stock/${oil}`, { price: 1 }], ['POST', '/shops', { name: 'S', parish: 'Kingston' }], ['PATCH', '', { name: 'Y' }], ['POST', '/uploads', upStart], ['POST', '/close', { name: 'Api Test Parts' }],
    ['POST', '/transfers', { itemId: oil, toShopId: shop2.b.shopId, qty: 1 }], ['POST', '/invites', { email: 'new@local.test', role: 'staff' }],
  ];
  for (const [m, path, body] of blocked) is(`suspended: ${m} ${path.replace(/[0-9a-f-]{36}/g, ':id') || '/'} (done 23)`, await go(owner, m, `/b/${B}${path}`, body), 423, 'suspended');
  check('suspended: still readable', (await go(staff, 'GET', `/b/${B}/stock`)).s === 200);
  is('suspended: the owner can still remove a person (done 23)', await go(owner, 'DELETE', `/b/${B}/people/${memberId(staff)}`), 200);
  is('a removed person is told so (done 22)', await go(staff, 'GET', `/b/${B}/stock`), 403, 'removed');
  is('and can\'t sell', await go(staff, 'POST', `/b/${B}/sales`, { shopId: SHOP, lines: [{ itemId: padsId, qty: 1 }] }), 403, 'removed');
  is('reopen (done 28)', await go(roam, 'POST', `/admin/businesses/${B}/reopen`, { reason: 'All good' }), 200);
}
{
  const found = await go(roam, 'GET', `/admin/stock?car=${ROOMY}&q=pad`);
  const stores = new Set(found.b.items.map((i) => i.store));
  check('Find stock across stores (done 29)', stores.has('Api Test Parts') && stores.has('Half Way Tree Auto Supplies'), [...stores]);
  const pg = await go(roam, 'GET', '/admin/stock?limit=1&q=front');
  check('Find stock pages', (await go(roam, 'GET', `/admin/stock?limit=1&q=front&${new URLSearchParams(pg.b.next)}`)).b.items[0].id !== pg.b.items[0].id);
  await go(manager, 'PATCH', `/b/${B}/stock/${padsId}`, { partMasterId: null });
  const prev = await go(roam, 'GET', `/admin/link?business=${B}&part=${PADS}`);
  check('link preview: same maker and number in this store (done 30)', prev.b.items.some((i) => i.id === padsId) && prev.b.items.every((i) => i.brand === 'Toyota'), prev.text);
  const linked = await go(roam, 'POST', '/admin/link', { businessId: B, partId: PADS, itemIds: [padsId] });
  check('link the ticked one (done 30)', linked.b.linked === 1 && (await go(manager, 'GET', `/b/${B}/stock/${padsId}`)).b.linked === true, linked.text);
  const mine = (await go(other, 'GET', '/me')).b.businesses[0].id;
  is('link across two stores', await go(roam, 'POST', '/admin/link', { businessId: mine, partId: PADS, itemIds: [oil] }), 404, 'not_found');
  const log = await go(analyst, 'GET', '/admin/log');
  check('the log has every action (done 27, 30)', ['approve', 'suspend', 'reopen', 'link'].every((a) => log.b.actions.some((x) => x.action === a && x.businessId === B)), log.text);
  const all = (await Promise.all(adminGets.map((p) => go(roam, 'GET', p)))).map((r) => r.text.replace(/"email": ?"[^"]*"/, '')).join('\n') + found.text; // a business's own email is on its page, for Roam to reach it
  const names = ['Api Owner', 'Api Manager', 'Api Staff', owner.email, manager.email, staff.email, 'shop@local.test', 'Paulette', 'Kerry-Ann', 'Devon Clarke', 'testpartner'];
  check('no partner person or cost in any Roam answer (done 29, 47)', !names.some((n) => all.includes(n)) && !/cost|3111\.11/i.test(all), names.filter((n) => all.includes(n)).join() || all.match(/.{40}(cost|3111).{20}/i)?.[0]);
}

// 10. Owners, closing, account deletion (done 21, 28, 34) ------------------------------------------------------------------------
{
  is('the last owner can\'t step down (done 21)', await go(owner, 'PATCH', `/b/${B}/people/${memberId(owner)}`, { role: 'manager' }), 409, 'last_owner');
  is('or leave (done 21)', await go(owner, 'DELETE', `/b/${B}/people/${memberId(owner)}`), 409, 'last_owner');
  const del = await fetch(`${LOCAL_API_URL}/functions/v1/identity/account/deletion-check`, { headers: { apikey: ANON, Authorization: `Bearer ${owner.token}` } });
  const dj = await del.json();
  check('or delete their account (done 21)', dj.canDelete === false && dj.blocker === 'last_partner_owner' && dj.company.name === 'Api Test Parts', dj);
  const full = await fetch(`${LOCAL_API_URL}/functions/v1/fleet-core/make-server-37f42386/admin/users/${owner.id}/full-delete`, { method: 'DELETE', headers: { apikey: ANON, Authorization: `Bearer ${roam.token}` } });
  const fullBody = await full.text();
  check('Dominion full delete stops before removing anything', full.status === 409 && fullBody.includes('last_partner_owner') && (await go(owner, 'GET', '/me')).s === 200, `${full.status} ${fullBody}`);
  is('make the manager an owner (done 21)', await go(owner, 'PATCH', `/b/${B}/people/${memberId(manager)}`, { role: 'owner' }), 200);
  const k = randomUUID();
  is('then the first owner can leave (done 21)', await go(owner, 'DELETE', `/b/${B}/people/${memberId(owner)}`, undefined, k), 200);
  is('leaving sent twice gives the first answer', await go(owner, 'DELETE', `/b/${B}/people/${memberId(owner)}`, undefined, k), 200);
  is('a removed person can be invited back', await go(manager, 'POST', `/b/${B}/invites`, { email: staff.email, role: 'manager' }), 201);
  is('close: the wrong name', await go(manager, 'POST', `/b/${B}/close`, { name: 'Nope' }), 422, 'name_mismatch');
  is('close the business', await go(manager, 'POST', `/b/${B}/close`, { name: ' api test parts ' }), 200);
  is('closed: partners can\'t open it', await go(manager, 'GET', `/b/${B}/stock`), 423, 'closed');
  check('closed: Roam can still see it (done 28)', (await go(roam, 'GET', `/admin/businesses/${B}`)).b.status === 'closed');
  is('Roam reopens it (done 28)', await go(roam, 'POST', `/admin/businesses/${B}/reopen`, { reason: 'Owner asked' }), 200);
  {
    // The only owner closes and then deletes their account: nobody is left to run it.
    const biz = (await go(joiner, 'GET', '/me')).b.businesses[0].id;
    await go(joiner, 'POST', `/b/${biz}/close`, { name: 'Api Test Parts' });
    localSql(`update partners.member set status = 'removed', removed_at = now() where business_id = ${q(biz)}`);
    is('a closed business with no owner can\'t reopen', await go(roam, 'POST', `/admin/businesses/${biz}/reopen`, { reason: 'x' }), 409, 'no_owner');
  }
  check('back to approved', (await go(manager, 'GET', '/me')).b.businesses[0].status === 'approved');
}

// 10b. Sales report, not selling and downloads (plan §16.6; "r4" is scenario 4 there) ---------------------------------------
{
  const boss = await newPerson('Boss'); const clerk = await newPerson('Clerk'); const gone = await newPerson('Gone'); const quick = await newPerson('Quick');
  const j = await go(boss, 'POST', '/join', joinBody); const R = j.b.businessId; const S1 = j.b.shopId;
  localSql(`update partners.business set status = 'approved', approved_at = now() where id = ${q(R)}; update partners.business_section set approved_at = now() where is_on and business_id = ${q(R)};
    insert into partners.member (business_id, user_id, role, status, removed_at, created_by) values (${q(R)}, ${q(clerk.id)}, 'staff', 'active', null, ${q(boss.id)}),
      (${q(R)}, ${q(gone.id)}, 'manager', 'removed', now(), ${q(boss.id)}), (${q(R)}, ${q(quick.id)}, 'manager', 'active', null, ${q(boss.id)});`);
  const S2 = (await go(boss, 'POST', `/b/${R}/shops`, { name: 'Second shop', parish: 'St James' })).b.shopId;
  const item = async (o) => (await go(boss, 'POST', `/b/${R}/stock`, { shopId: S1, name: 'Part', price: 100, count: 100, ...o })).b.itemId;
  /** Moves can't be changed, so only the test copy's own database owner can put one on another day. */
  const moveTo = (ids, at) => localSql(`set session_replication_role = replica; update partners.stock_move set created_at = ${q(at)} where id in (${ids.map(q)});`);
  const lineOf = (sale, itemId) => localSql(`select id from partners.stock_move where sale_id = ${q(sale)} and stock_item_id = ${q(itemId)}`);
  const opening = (itemId, at) => localSql(`set session_replication_role = replica; update partners.stock_move set created_at = ${q(at)} where stock_item_id = ${q(itemId)};`);
  const sell = async (lines, at, shopId = S1) => {
    const r = await go(boss, 'POST', `/b/${R}/sales`, { shopId, lines: lines.map(([itemId, qty, price]) => ({ itemId, qty, price })) });
    if (r.s !== 201) throw new Error(r.text);
    const moves = lines.map(([i]) => lineOf(r.b.saleId, i)); moveTo(moves, at); return { sale: r.b.saleId, moves };
  };
  const giveBack = async (o, at) => {
    const r = await go(boss, 'POST', `/b/${R}/moves`, { kind: 'returned', reason: 'Not needed', sellable: true, ...o }); if (r.s !== 201) throw new Error(r.text);
    moveTo([r.b.moveId], at); return r.b.moveId;
  };
  const rep = async (f, w = boss) => go(w, 'GET', `/b/${R}/reports/sales?${new URLSearchParams(f)}`);
  const totals = async (from, to, more = {}) => (await rep({ from, to, ...more })).b.totals;
  const same = (name, got, want) => check(name, Object.entries(want).every(([k, v]) => JSON.stringify(got?.[k]) === JSON.stringify(v)), JSON.stringify(got));

  // r4: Monday 2 Nov 2026, then Tuesday.
  const good = await item({ name: 'Costed', cost: 3000 }); const bare = await item({ name: 'No cost' });
  const week = await sell([[good, 2, 4500], [bare, 1, 1250.5]], '2026-11-02T15:00:00Z');
  await giveBack({ itemId: good, qty: 1, returnsMoveId: week.moves[0] }, '2026-11-03T15:00:00Z');
  const r4 = (await rep({ from: '2026-11-02', to: '2026-11-08', beforeFrom: '2026-10-26', beforeTo: '2026-11-01' })).b;
  same('r4: the worked example', r4.totals, { sales: 5750.5, profit: 1500, parts: 2, saleCount: 1, returnedParts: 1, returnedMoney: 4500, noCostParts: 1, noCostMoney: 1250.5 });
  check('r4: Monday and Tuesday bars, and 0 for a day with no sales', r4.bars.length === 7 && r4.bars[0].sales === 10250.5 && r4.bars[1].sales === -4500 && r4.bars[2].sales === 0 && r4.bars[0].from === '2026-11-02', r4.bars);
  check('r4: the part with no cost is listed', r4.noCostItems.length === 1 && r4.noCostItems[0].itemId === bare, r4.noCostItems);
  same('r9: nothing sold before is 0, profit unknown', r4.before, { sales: 0, profit: null, parts: 0, saleCount: 0 });

  // r5: a return in a later week lowers that week only.
  await giveBack({ itemId: good, qty: 1, returnsMoveId: week.moves[0] }, '2026-11-10T15:00:00Z');
  same('r5: the week of the sale stays', await totals('2026-11-02', '2026-11-08'), { sales: 5750.5, profit: 1500 });
  same('r5: the later week goes below 0', await totals('2026-11-09', '2026-11-15'), { sales: -4500, profit: -1500, parts: -1, saleCount: 0 });

  // r6: undone counts as nothing, on its own day.
  const two = await sell([[good, 1, 4500], [bare, 2, 100]], '2026-11-17T15:00:00Z');
  const back = await giveBack({ itemId: bare, qty: 1, returnsMoveId: two.moves[1] }, '2026-11-18T15:00:00Z');
  await go(boss, 'POST', `/b/${R}/moves/${back}/undo`, { reason: 'Mistake' });
  same('r6: an undone return', await totals('2026-11-16', '2026-11-22'), { sales: 4700, parts: 3, returnedParts: 0, saleCount: 1 });
  await go(boss, 'POST', `/b/${R}/moves/${two.moves[0]}/undo`, { reason: 'Mistake' });
  same('r6: one part undone', await totals('2026-11-16', '2026-11-22'), { sales: 200, parts: 2, saleCount: 1, profit: null });
  await go(boss, 'POST', `/b/${R}/sales/${two.sale}/undo`, { reason: 'Mistake' });
  same('r6: the whole sale undone', await totals('2026-11-16', '2026-11-22'), { sales: 0, parts: 0, saleCount: 0, noCostParts: 0 });

  // r7: all costs missing, and a cost of 0.
  const free = await item({ name: 'Free gift', cost: 0 });
  await sell([[bare, 3, 100]], '2026-11-24T15:00:00Z');
  same('r7: every cost missing: no profit figure', await totals('2026-11-23', '2026-11-29'), { sales: 300, profit: null, noCostParts: 3 });
  await sell([[free, 1, 50]], '2026-11-25T15:00:00Z');
  same('r7: a cost of 0 is a real 0', await totals('2026-11-23', '2026-11-29'), { sales: 350, profit: 50, noCostParts: 3 });

  // r14: Jamaica midnight is 5:00 in the world clock.
  await sell([[free, 1, 11]], '2026-10-06T04:59:59Z'); await sell([[free, 1, 22]], '2026-10-06T05:00:00Z');
  same('r14: 11:59 pm counts on that day', await totals('2026-10-05', '2026-10-05'), { sales: 11 });
  same('r14: midnight counts on the next', await totals('2026-10-06', '2026-10-06'), { sales: 22 });

  // r10: bars.
  const bars = async (from, to) => (await rep({ from, to })).b.bars;
  const [d31, d32, d92, d93] = await Promise.all([bars('2026-10-01', '2026-10-31'), bars('2026-10-01', '2026-11-01'), bars('2026-09-01', '2026-12-01'), bars('2026-09-01', '2026-12-02')]);
  check('r10: 31 days: a bar a day', d31.length === 31 && d31[4].sales === 11 && d31[5].sales === 22, d31.length);
  check('r10: 32 days: a bar a week, cut to the dates', d32.length === 5 && d32[0].from === '2026-10-01' && d32[0].to === '2026-10-04' && d32[1].from === '2026-10-05' && d32[1].sales === 33 && d32[4].to === '2026-11-01', d32);
  check('r10: 92 days: weeks. 93: months', d92.length === 14 && d93.length === 4 && d93[1].sales === 33 && d93[3].from === '2026-12-01' && d93[3].to === '2026-12-02', d93);
  const sum = d93.reduce((a, b) => a + b.sales, 0); same('r10: the bars add up to the total', await totals('2026-09-01', '2026-12-02'), { sales: sum });

  // r11, r12, r13: best sellers and shops, in September.
  const a1 = await item({ name: 'Alpha', brand: 'KYB' }); const a2 = await item({ name: 'Alpha', brand: 'KYB', shopId: S2 }); const beta = await item({ name: 'Beta', count: 5 });
  await sell([[a1, 1, 1000], [beta, 5, 10]], '2026-09-10T15:00:00Z'); await sell([[a2, 1, 1000]], '2026-09-10T16:00:00Z', S2);
  is('archive a sold-out part', await go(boss, 'POST', `/b/${R}/stock/${beta}/archive`, {}), 200);
  const best = (await rep({ from: '2026-09-01', to: '2026-09-30' })).b;
  check('r11: by money: a tie is two rows, each with its shop', best.bestByMoney.map((x) => x.sales).join() === '1000,1000,50' && new Set(best.bestByMoney.slice(0, 2).map((x) => x.shopId)).size === 2, best.bestByMoney);
  check('r11: by count: the archived part leads', best.bestByCount[0].itemId === beta && best.bestByCount[0].archived === true && best.bestByCount[0].parts === 5, best.bestByCount);
  same('r12: one shop', await totals('2026-09-01', '2026-09-30', { shop: S2 }), { sales: 1000, saleCount: 1 });
  localSql(`set session_replication_role = replica; update partners.location set status = 'closed' where id = ${q(S2)};`);
  same('r13: a closed shop still counts', await totals('2026-09-01', '2026-09-30'), { sales: 2050, saleCount: 2 });
  localSql(`set session_replication_role = replica; update partners.location set status = 'open' where id = ${q(S2)};`);

  // r3: dates.
  for (const [n, f] of Object.entries({ backwards: { from: '2026-11-08', to: '2026-11-02' }, 'not a day': { from: '2026-13-01', to: '2026-13-02' }, 'one missing': { from: '2026-11-02' }, 'half a comparison': { from: '2026-11-02', to: '2026-11-03', beforeFrom: '2026-10-01' }, '367 days': { from: '2025-11-01', to: '2026-11-02' }, 'something extra': { from: '2026-11-02', to: '2026-11-03', x: '1' } })) is(`r3: ${n} is refused`, await rep(f), 422);
  is('r3: 366 days is fine', await rep({ from: '2025-11-02', to: '2026-11-02' }), 200);

  // r16–r19: not selling.
  const ago = (n) => new Date(Date.now() - n * 86400000).toISOString();
  const still = async (days, more = {}) => (await go(boss, 'GET', `/b/${R}/reports/not-selling?${new URLSearchParams({ days, ...more })}`)).b;
  const old = {}; for (const [k, o] of Object.entries({ never: { cost: 10, count: 3 }, sold40: { cost: 20 }, sold70: { cost: 5 }, noCost: {}, fresh: { cost: 1 }, undone: { cost: 1, count: 7 }, empty: { count: 2 }, topped: { cost: 1, count: 1 } })) old[k] = await item({ name: `Shelf ${k}`, price: 50, ...o });
  for (const k of Object.keys(old)) if (k !== 'fresh') opening(old[k], ago(200));
  await sell([[old.sold40, 1, 50]], ago(40)); await sell([[old.sold70, 1, 50]], ago(70)); await sell([[old.empty, 2, 50]], ago(100));
  const u = await sell([[old.undone, 7, 50]], ago(10)); await go(boss, 'POST', `/b/${R}/sales/${u.sale}/undo`, { reason: 'Mistake' });
  await sell([[old.topped, 1, 50]], ago(100)); await go(boss, 'POST', `/b/${R}/moves`, { kind: 'received', itemId: old.topped, qty: 5 });
  const mine = (r) => Object.entries(old).filter(([, i]) => r.items.some((x) => x.itemId === i)).map(([k]) => k).sort().join();
  const [n30, n60, n90] = await Promise.all([still(30), still(60), still(90)]);
  check('r16: 30 days', mine(n30) === 'never,noCost,sold40,sold70,undone', mine(n30));
  check('r16, r17: 60 days leaves out sold in the period, new, out of stock and just back in', mine(n60) === 'never,noCost,sold70,undone', mine(n60));
  check('r16: 90 days', mine(n90) === 'never,noCost,undone', mine(n90));
  const row = (r, k) => r.items.find((x) => x.itemId === old[k]);
  check('r16, r18: never sold, last sold, an undone sale never happened', row(n60, 'never').lastSoldAt === null && row(n60, 'sold70').lastSoldAt?.slice(0, 10) === ago(70).slice(0, 10) && row(n60, 'undone').lastSoldAt === null, n60.items);
  check('r16: money on the shelf, most first, unknown last', row(n60, 'sold70').tiedUp === 495 && row(n60, 'noCost').tiedUp === null && n60.items[0].itemId === old.sold70 && n60.items.at(-1).tiedUp === null, n60.items);
  const mark = async (o) => { const r = await go(boss, 'PATCH', `/b/${R}/stock/${old.noCost}`, o); return r.s; }; await mark({ name: 'Shelf nothing' });
  const archived = await item({ name: 'Shelf archived', count: 0 }); await go(boss, 'POST', `/b/${R}/stock/${archived}/archive`, {});
  check('r17: an archived part is left out', !(await still(30)).items.some((x) => x.itemId === archived));
  const many = await Promise.all(Array.from({ length: 12 }, (_, i) => item({ name: `Many ${i}`, cost: i % 3 ? 2 : undefined, count: 1 }))); for (const i of many) opening(i, ago(200));
  { // No part twice, none missed, whatever the page size.
    const seen = []; let next = null; let t = null;
    do { const r = await still(60, { limit: 5, ...(next ?? {}) }); seen.push(...r.items.map((x) => x.itemId)); next = r.next; t = r.totals; } while (next && seen.length < 200);
    check('r19: pages: each part once', seen.length === t.items && new Set(seen).size === seen.length && many.every((i) => seen.includes(i)), { seen: seen.length, t });
  }
  is('report: 31 February is refused', await go(boss, 'GET', `/b/${R}/reports/sales?from=2026-02-31&to=2026-03-02`), 422);
  is('moves download: 31 February is refused', await go(boss, 'GET', `/b/${R}/download?what=moves&from=2026-02-31`), 422);
  is('not selling: only 30, 60 or 90', await go(boss, 'GET', `/b/${R}/reports/not-selling?days=45`), 422);

  // r20–r22: who may look.
  const all = ['/reports/sales?from=2026-11-02&to=2026-11-08', '/reports/not-selling?days=60', '/download?what=stock', '/download?what=moves'];
  for (const p of all) {
    is(`r20: staff: ${p}`, await go(clerk, 'GET', `/b/${R}${p}`), 403, 'not_allowed'); is(`r21: removed: ${p}`, await go(gone, 'GET', `/b/${R}${p}`), 403, 'removed');
    is(`r21: another business: ${p}`, await go(owner, 'GET', `/b/${R}${p}`), 404, 'not_found'); is(`r21: signed out: ${p}`, await go(null, 'GET', `/b/${R}${p}`), 401);
  }
  localSql(`update partners.business set status = 'suspended', status_reason = 'x' where id = ${q(R)}`);
  for (const p of all) is(`r22: suspended: ${p}`, await go(quick, 'GET', `/b/${R}${p}`), 200);
  localSql(`update partners.business set status = 'approved', status_reason = null where id = ${q(R)}`);

  // r23, r25, r26: downloads.
  const dl = async (f) => go(quick, 'GET', `/b/${R}/download?${new URLSearchParams(f)}`);
  const every = async (f, between) => { const rows = []; let r = (await dl(f)).b; const first = r; rows.push(...r.rows); while (r.next) { await between?.(); r = (await dl({ ...f, ...r.next, ...(first.upTo != null ? { upTo: first.upTo } : {}) })).b; rows.push(...r.rows); } return { rows, total: first.total }; };
  const st = await every({ what: 'stock', shop: S1, limit: 7 });
  const real = Number(localSql(`select count(*) from partners.stock_item where business_id = ${q(R)} and location_id = ${q(S1)} and archived_at is null`));
  check('r23: stock: every part once, by name', st.rows.length === real && st.total === real && new Set(st.rows.map((x) => x.id)).size === real && st.rows.every((x) => !x.archived), { got: st.rows.length, real });
  let added = 0; const before = Number(localSql(`select count(*) from partners.stock_move where business_id = ${q(R)}`));
  const mv = await every({ what: 'moves', limit: 20 }, async () => { if (added++ < 2) await go(boss, 'POST', `/b/${R}/sales`, { shopId: S1, lines: [{ itemId: free, qty: 1, price: 1 }] }); });
  check('r26: moves made meanwhile neither repeat nor drop a row', mv.rows.length === before && mv.total === before && new Set(mv.rows.map((x) => x.id)).size === before, { got: mv.rows.length, before });
  const f25 = { kinds: 'sold', from: '2026-09-01', to: '2026-09-30', shop: S1, q: 'alp' }; const [file, page] = [await every({ what: 'moves', ...f25 }), (await go(boss, 'GET', `/b/${R}/moves?${new URLSearchParams(f25)}`)).b.moves];
  check('r25: the file holds what the page shows', file.rows.length === 1 && file.rows[0].id === page[0].id && file.rows[0].cost === null, file.rows);
  { // done test 5: the file added up by hand gives the report.
    const days = await every({ what: 'moves', from: '2026-11-02', to: '2026-11-30' }); const t = await totals('2026-11-02', '2026-11-30');
    const hand = days.rows.filter((m) => ['sold', 'returned'].includes(m.kind) && !m.undoneAt).reduce((a, m) => ({ sales: a.sales - m.qty * m.price, profit: a.profit - (m.cost == null ? 0 : m.qty * (m.price - m.cost)) }), { sales: 0, profit: 0 });
    check('done 5: the moves file adds up to the report', hand.sales === t.sales && hand.profit === t.profit, { hand, t });
  }

  // r27, r34: 50,001 moves.
  const bulk = await item({ name: 'Bulk', cost: 1 });
  const fill = (n) => localSql(`set session_replication_role = replica; insert into partners.sale (id, business_id, location_id, created_by, created_at) select ('00000000-0000-4000-8000-' || lpad(to_hex(g), 12, '0'))::uuid, ${q(R)}, ${q(S1)}, ${q(boss.id)}, timestamptz '2026-03-01' + g * interval '6 minutes' from generate_series(1, ${n}) g;
    insert into partners.stock_move (business_id, location_id, stock_item_id, kind, bucket, qty_change, unit_price_jmd, unit_cost_jmd, sale_id, created_by, created_at) select business_id, location_id, ${q(bulk)}, 'sold', 'for_sale', -1, 2.5, 1, id, created_by, created_at from partners.sale where id::text like '00000000-0000-4000-8000-%' and business_id = ${q(R)}; analyze partners.stock_move;`);
  const empty = () => localSql(`set session_replication_role = replica; delete from partners.stock_move where stock_item_id = ${q(bulk)} and sale_id is not null; delete from partners.sale where business_id = ${q(R)} and id::text like '00000000-0000-4000-8000-%';`);
  try {
    fill(50000);
    const timed = async (name, p) => { const at = performance.now(); const r = await go(quick, 'GET', `/b/${R}${p}`); const ms = performance.now() - at; check(`r34: ${name} in under 1 second with 50,000 moves`, r.s === 200 && ms < 1000, `${r.s} ${Math.round(ms)} ms`); return r.b; };
    await timed('warm up', '/reports/not-selling?days=60');
    const yr = await timed('a year of sales', '/reports/sales?from=2025-12-02&to=2026-12-02&beforeFrom=2024-12-02&beforeTo=2025-12-01'); check('r34: and it adds up', yr.bestByCount[0].parts === 50000 && yr.bestByCount[0].sales === 125000, yr.bestByCount[0]);
    await timed('not selling', '/reports/not-selling?days=90'); await timed('a page of moves', '/download?what=moves&from=2026-03-01&to=2026-03-31');
    is('r27: too many moves for one file', await dl({ what: 'moves' }), 422, 'too_many_rows');
  } finally { empty(); }

  // r33
  let last = { s: 200 }; let calls = 0;
  while (last.s === 200 && calls < 70) { const rs = await Promise.all(Array.from({ length: 10 }, () => go(boss, 'GET', `/b/${R}/reports/not-selling?days=60`))); calls += 10; last = rs.find((r) => r.s !== 200) ?? rs[0]; }
  check('r33: too many reports in a minute: 429 with Retry-After', last.s === 429 && last.b.message === "You're going very fast. Wait a minute." && Number(last.h.get('retry-after')) > 0, `${last.s} ${last.text}`);
  await go(quick, 'GET', '/me'); localSql(`update partners.business set status = 'closed', closed_at = now() where id = ${q(R)}`);
  is('r22: closed', await go(quick, 'GET', `/b/${R}/reports/sales?from=2026-11-02&to=2026-11-08`), 423, 'closed');
}

// 10c. Time to reorder (plan §16.8; "o3" is scenario 3 there) ----------------------------------------------------------------
{
  const boss = await newPerson('Rboss'); const mgr = await newPerson('Rmgr'); const clerk = await newPerson('Rclerk'); const gone = await newPerson('Rgone'); const quick = await newPerson('Rquick');
  const name = `Reorder ${randomUUID().slice(0, 6)}`; const j = await go(boss, 'POST', '/join', { ...joinBody, business: { ...joinBody.business, name } }); const R = j.b.businessId; const S1 = j.b.shopId;
  localSql(`update partners.business set status = 'approved', approved_at = now() where id = ${q(R)}; update partners.business_section set approved_at = now() where is_on and business_id = ${q(R)};
    insert into partners.member (business_id, user_id, role, status, removed_at, created_by) values ${[[mgr, 'manager'], [clerk, 'staff'], [quick, 'manager']].map(([p, r]) => `(${q(R)}, ${q(p.id)}, '${r}', 'active', null, ${q(boss.id)})`).join()}, (${q(R)}, ${q(gone.id)}, 'manager', 'removed', now(), ${q(boss.id)});`);
  const ago = (n) => new Date(Date.now() - n * 86400000).toISOString();
  const http = async (w, m, p, b, k) => go(w, m, `/b/${R}${p}`, b, k);
  const need = async (...a) => { const r = await http(...a); if (r.s >= 300) throw new Error(`${a[1]} ${a[2]}: ${r.s} ${r.text}`); return r.b; };
  const raw = (sql) => localSql(`set session_replication_role = replica; ${sql}`);
  /** A part whose first delivery was `first` days ago, with sales [days ago, how many]. `left` stay. */
  const part = async (o, { left = 0, first = 200, sales = [] } = {}) => {
    const sold = sales.reduce((a, [, n]) => a + n, 0); const id = (await need(boss, 'POST', '/stock', { shopId: S1, name: 'Part', price: 100, count: left + sold, ...o })).itemId;
    raw(`update partners.stock_move set created_at = ${q(ago(first))} where stock_item_id = ${q(id)}; update partners.stock_item set created_at = ${q(ago(first))} where id = ${q(id)};`);
    for (const [d, n] of sales) { const s = await need(boss, 'POST', '/sales', { shopId: o.shopId ?? S1, lines: [{ itemId: id, qty: n, price: 100 }] }); raw(`update partners.stock_move set created_at = ${q(ago(d))} where sale_id = ${q(s.saleId)};`); }
    return id;
  };
  const list = async (f = {}, w = boss) => (await http(w, 'GET', `/reorder?${new URLSearchParams(f)}`)).b;
  const rowIn = (r, id) => r.items.find((x) => x.itemId === id);
  const same = (n, got, want) => check(n, !!got && Object.entries(want).every(([k, v]) => JSON.stringify(got[k]) === JSON.stringify(v)), JSON.stringify(got));

  const empty = await list(); check('o23: nothing yet, and it says so', empty.items.length === 0 && empty.started === false && empty.total === 0, empty);
  // o15: suppliers.
  const kai = (await need(boss, 'POST', '/suppliers', { name: '  Kingston  Auto Imports ', phone: '876-555-0142', note: 'Closed Saturdays' })).supplierId; const yard = (await need(mgr, 'POST', '/suppliers', { name: 'Yard Battery and Oil', phone: '+1 876 555 0119' })).supplierId;
  const twin = await http(boss, 'POST', '/suppliers', { name: 'KINGSTON auto imports' }); check('o15: the same name in other capitals', twin.s === 409 && twin.b.message === 'You already have this supplier.' && twin.b.supplierId === kai, twin.text);
  is('o15: renamed to a taken name', await http(boss, 'PATCH', `/suppliers/${yard}`, { name: 'Kingston Auto Imports' }), 409, 'duplicate_supplier');
  is('o15: a phone that can’t be one', await http(boss, 'POST', '/suppliers', { name: 'X', phone: '12345' }), 422);
  is('o15: change only the note', await http(boss, 'PATCH', `/suppliers/${kai}`, { note: 'Closed Sundays' }), 200);
  const race = await Promise.all([1, 2, 3].map(() => http(boss, 'POST', '/suppliers', { name: 'Race Parts' }))); check('o15: three at once: one is made', race.filter((r) => r.s === 201).length === 1 && race.filter((r) => r.s === 409).length === 2, race.map((r) => r.s));
  { const k = randomUUID(); const two = [await http(boss, 'POST', '/suppliers', { name: 'Twice' }, k), await http(boss, 'POST', '/suppliers', { name: 'Twice' }, k)]; check('o15: the same tap twice makes one', two[0].s === 201 && two[1].b.supplierId === two[0].b.supplierId, two.map((x) => x.text)); }

  // o2: the worked example.
  const pads = await part({ name: 'Front brake pads', brand: 'Toyota', partNumber: '04465-52260', cost: 3000, lowStockAt: 5, supplierId: kai }, { left: 3, sales: [[10, 45]] });
  const plug = await part({ name: 'Spark plug', brand: 'NGK', partNumber: 'BKR6E', cost: 550, lowStockAt: 8, supplierId: kai }, { left: 4, sales: [[80, 50], [5, 40]] });
  const batt = await part({ name: 'Car battery 55B24L', brand: 'Yuasa', cost: 13600, lowStockAt: 2, supplierId: yard }, { left: 0, sales: [[3, 9]] });
  const oil = await part({ name: 'Engine oil 5W-30, 4 L', brand: 'Castrol', cost: 4700, lowStockAt: 4, supplierId: yard }, { left: 2, sales: [[4, 27]] });
  const wiper = await part({ name: 'Wiper blade 22 in', brand: 'Bosch', cost: 900 }, { left: 0, sales: [[2, 18]] });
  const ex = await list();
  for (const [id, w] of [[pads, { sold: 45, onHand: 3, state: 'low', daysLeft: 6, suggest: 17, cost: 3000, supplierId: kai, partNumber: '04465-52260' }], [plug, { sold: 90, onHand: 4, daysLeft: 4, suggest: 34 }], [batt, { sold: 9, state: 'out', suggest: 5 }], [oil, { sold: 27, daysLeft: 6, suggest: 11 }], [wiper, { sold: 18, state: 'out', suggest: 6, supplierId: null }]]) same(`o2: ${rowIn(ex, id)?.name}`, rowIn(ex, id), w);
  check('o2: 5 parts, J$194,800', ex.total === 5 && ex.items.reduce((a, i) => a + i.cost * i.suggest, 0) === 194800, ex.total);
  check('o2: out first, then the fewest days', ex.items.map((i) => i.itemId).join() === [batt, wiper, plug, oil, pads].join(), ex.items.map((i) => i.name));
  check('o2: suppliers by name, with the phone', ex.suppliers.map((s) => s.name).join() === 'Kingston Auto Imports,Yard Battery and Oil' && ex.suppliers[0].phone === '876-555-0142', ex.suppliers);
  // o6
  const [w2, m2] = [await list({ cover: 14 }), await list({ cover: 60 })]; check('o6: 2 weeks and 2 months', rowIn(w2, pads).suggest === 9 && rowIn(m2, pads).suggest === 32 && rowIn(w2, wiper).suggest === 3 && rowIn(m2, wiper).suggest === 12, [rowIn(w2, pads), rowIn(m2, pads)]);
  is('o6: any other length is refused', await http(boss, 'GET', '/reorder?cover=45'), 422);

  // o3, o4, o5.
  const T = {};
  const make = async (k, o, s) => { T[k] = await part({ name: `T ${k}`, ...o }, s); };
  await Promise.all([
    make('atLevel', { lowStockAt: 5 }, { left: 5 }), make('overLevel', { lowStockAt: 5 }, { left: 6 }), make('days14', {}, { left: 14, sales: [[1, 90]] }), make('days15', {}, { left: 15, sales: [[1, 90]] }),
    make('oneSold', {}, { left: 1, first: 5, sales: [[1, 1]] }), make('twoSold', {}, { left: 2, first: 5, sales: [[1, 2]] }), make('outLevel', { lowStockAt: 1 }, {}), make('outZero', { lowStockAt: 0 }, {}), make('outNever', {}, {}),
    make('out178', {}, { first: 300, sales: [[178, 1]] }), make('out182', {}, { first: 300, sales: [[182, 1]] }), make('off', { lowStockAt: 5, reorder: false }, { left: 1 }), make('gone', { lowStockAt: 5 }, {}),
    make('new', {}, { left: 1, first: 2, sales: [[1, 7]] }), make('slowOut', {}, { sales: [[60, 30]] }), make('third', {}, { sales: [[0, 30]] }), make('backs', { lowStockAt: 3 }, { left: 1, sales: [[9, 10]] }), make('moreBack', { lowStockAt: 90 }, { left: 1, sales: [[9, 2]] }), make('undone', { lowStockAt: 20 }, { left: 2 }), make('fixed', { lowStockAt: 9 }, { left: 8 }),
  ]);
  await need(boss, 'POST', `/stock/${T.gone}/archive`, {});
  await need(boss, 'POST', '/moves', { kind: 'returned', itemId: T.backs, qty: 4, reason: 'Not needed', sellable: false }); await need(boss, 'POST', '/moves', { kind: 'returned', itemId: T.moreBack, qty: 5, reason: 'Not needed', sellable: true });
  { const s = await need(boss, 'POST', '/sales', { shopId: S1, lines: [{ itemId: T.undone, qty: 2, price: 1 }] }); await need(boss, 'POST', `/sales/${s.saleId}/undo`, { reason: 'Mistake' }); }
  await need(boss, 'POST', '/moves', { kind: 'correction', itemId: T.fixed, qty: 3, expected: 8, reason: 'Lost' });
  const t = await list({ cover: 60 }); const on = (k) => !!rowIn(t, T[k]);
  for (const [k, want] of Object.entries({ atLevel: true, overLevel: false, days14: true, days15: false, oneSold: false, twoSold: true, outLevel: true, outZero: false, outNever: false, out178: true, out182: false, off: false, gone: false })) check(`o3, o4: ${k} is ${want ? 'on the list' : 'left out'}`, on(k) === want, rowIn(t, T[k]));
  same('o3: running out', rowIn(t, T.days14), { state: 'running_out', daysLeft: 14 }); same('o3: low', rowIn(t, T.atLevel), { state: 'low', daysLeft: null, sold: 0, suggest: 1 });
  same('o5: 2 days old counts as 14 days', rowIn(await list(), T.new), { sold: 7, daysLeft: 2, suggest: 14 });
  same('o5: out for 60 days: its speed from before', rowIn(await list(), T.slowOut), { sold: 30, suggest: 10 }); same('o5: a third a day for 60 days is 20, not 21', rowIn(t, T.third), { suggest: 20 });
  same('o5: returns come off, kept faulty or not', rowIn(t, T.backs), { sold: 6 }); same('o5: more back than sold is 0', rowIn(t, T.moreBack), { sold: 0, daysLeft: null }); same('o5: an undone sale never happened', rowIn(t, T.undone), { sold: 0, onHand: 2 }); same('edge: a correction isn’t a sale', rowIn(t, T.fixed), { sold: 0, onHand: 3 });

  // o11, o12, o13: ordered.
  const ordered = async (f = {}) => (await http(boss, 'GET', `/reorder/ordered?${new URLSearchParams(f)}`)).b; const state = (i) => localSql(`select coalesce(ordered_qty::text, '-') || '|' || on_hand from partners.stock_item where id = ${q(i)}`);
  const key = randomUUID(); const items = [{ itemId: pads, qty: 17 }, { itemId: plug, qty: 34 }];
  is('o11: mark two', await http(boss, 'POST', '/reorder/ordered', { items }, key), 201); is('o11: the same tap twice', await http(boss, 'POST', '/reorder/ordered', { items }, key), 201);
  const late = await http(mgr, 'POST', '/reorder/ordered', { items: [...items, { itemId: oil, qty: 11 }] }); check('o11: someone else first: 409, both named, nothing marked', late.s === 409 && late.b.message === '2 parts were already ordered by someone else.' && late.b.lines.length === 2 && state(oil) === '-|2', late.text);
  { const r = await Promise.all([boss, mgr].map((w) => http(w, 'POST', '/reorder/ordered', { items: [{ itemId: oil, qty: 11 }] }))); check('o11: two managers at once: one wins', r.map((x) => x.s).sort().join() === '201,409', r.map((x) => x.text)); }
  is('o11: an archived part', await http(boss, 'POST', '/reorder/ordered', { items: [{ itemId: T.gone, qty: 1 }] }), 409, 'archived'); is('o11: the same part twice in one list', await http(boss, 'POST', '/reorder/ordered', { items: [{ itemId: batt, qty: 1 }, { itemId: batt, qty: 2 }] }), 422);
  const afterMark = await list(); check('o4, o11: ordered parts leave the list and are counted', !rowIn(afterMark, pads) && !rowIn(afterMark, plug) && afterMark.ordered === 3, afterMark.ordered);
  const o1 = await ordered(); same('o11: the Ordered tab', o1.items.find((x) => x.itemId === pads), { qty: 17, onHand: 3, supplierId: kai, supplier: 'Kingston Auto Imports', name: 'Front brake pads' });
  { const seen = []; let next = {}; do { const r = await ordered({ limit: 2, ...next }); seen.push(...r.items.map((x) => x.itemId)); next = r.next; } while (next); check('o11: pages: each once', seen.length === 3 && new Set(seen).size === 3, seen); }
  const some = await need(clerk, 'POST', '/moves', { kind: 'received', itemId: pads, qty: 10 }); check('o12: part of it: 7 still on the way', state(pads) === '7|13', state(pads));
  await need(boss, 'POST', `/moves/${some.moveId}/undo`, { reason: 'Mistake' }); check('o12: undoing the delivery doesn’t bring the amount back', state(pads) === '7|3', state(pads));
  await need(boss, 'POST', '/moves', { kind: 'correction', itemId: pads, qty: 4, expected: 3, reason: 'Counted the shelf' }); await need(boss, 'POST', '/moves', { kind: 'returned', itemId: pads, qty: 1, reason: 'x', sellable: true }); check('o12: a count fix or a return doesn’t change it', state(pads) === '7|5', state(pads));
  await need(boss, 'POST', '/moves', { kind: 'received', itemId: pads, qty: 7 }); check('o12: the rest: the mark goes', state(pads) === '-|12', state(pads)); await need(boss, 'POST', '/moves', { kind: 'received', itemId: plug, qty: 50 }); check('o12: more than ordered', state(plug) === '-|54', state(plug));
  is('o13: not coming', await http(boss, 'DELETE', `/reorder/ordered/${oil}`), 200); check('o13: back on the list', !!rowIn(await list(), oil)); is('o13: twice is fine', await http(boss, 'DELETE', `/reorder/ordered/${oil}`), 200);
  // o14
  await need(boss, 'PATCH', `/stock/${oil}`, { reorder: false }); check('o14: don’t reorder', !rowIn(await list(), oil) && (await need(boss, 'GET', `/stock/${oil}`)).reorder === false); await need(boss, 'PATCH', `/stock/${oil}`, { reorder: true }); check('o14: and back', !!rowIn(await list(), oil));

  // o16, o17, o18, o30.
  await need(boss, 'POST', '/reorder/supplier', { itemIds: [wiper, T.twoSold], supplierId: yard }); check('o16: one supplier for several parts', [wiper, T.twoSold].every((i) => localSql(`select supplier_id from partners.stock_item where id = ${q(i)}`) === yard));
  is('o16: and none', await http(boss, 'POST', '/reorder/supplier', { itemIds: [T.twoSold], supplierId: null }), 200);
  const from = await need(clerk, 'POST', '/moves', { kind: 'received', itemId: wiper, qty: 1, supplierId: kai }); const wi = await need(clerk, 'GET', `/stock/${wiper}`); check('o17: staff receive with a supplier: the part follows', wi.supplier?.id === kai && wi.supplier.name === 'Kingston Auto Imports' && !('cost' in wi), wi);
  await need(boss, 'POST', '/moves', { kind: 'received', itemId: wiper, qty: 1 }); check('o17, o30: a delivery without one leaves it', (await need(boss, 'GET', `/stock/${wiper}`)).supplier?.id === kai);
  await need(boss, 'POST', `/moves/${from.moveId}/undo`, { reason: 'Mistake' }); check('rule P1-23: undo doesn’t change it back', (await need(boss, 'GET', `/stock/${wiper}`)).supplier?.id === kai);
  const theirs = localSql(`insert into partners.supplier (business_id, name, created_by) values ((select business_id from partners.location where id = '9a27e000-0000-4000-8000-000000000013'), 'Not yours ${randomUUID().slice(0, 6)}', ${q(boss.id)}) returning id`).split('\n')[0];
  for (const [n, r] of [['receiving', await http(boss, 'POST', '/moves', { kind: 'received', itemId: wiper, qty: 1, supplierId: theirs })], ['editing', await http(boss, 'PATCH', `/stock/${wiper}`, { supplierId: theirs })], ['adding', await http(boss, 'POST', '/stock', { shopId: S1, name: 'Z', price: 1, count: 1, supplierId: theirs })], ['picking', await http(boss, 'POST', '/reorder/supplier', { itemIds: [wiper], supplierId: theirs })]]) check(`o21: another business’s supplier: ${n}`, r.s === 422 && r.b.message === 'Pick a supplier from the list.', r.text);
  const far = localSql(`select id from partners.stock_item where business_id = '9a27e000-0000-4000-8000-000000000001' limit 1`);
  is('o21: another business’s part: mark', await http(boss, 'POST', '/reorder/ordered', { items: [{ itemId: far, qty: 1 }] }), 404); is('o21: another business’s part: supplier', await http(boss, 'POST', '/reorder/supplier', { itemIds: [far], supplierId: kai }), 404); is('o21: another business’s part: not coming', await http(boss, 'DELETE', `/reorder/ordered/${far}`), 404); is('o21: another business’s supplier: change', await http(boss, 'PATCH', `/suppliers/${theirs}`, { name: 'Mine' }), 404); is('o21: another business’s supplier: remove', await http(boss, 'DELETE', `/suppliers/${theirs}`), 404);
  is('o21: another business’s shop', { ...(await http(boss, 'GET', '/reorder?shop=9a27e000-0000-4000-8000-000000000011')), s: (await list({ shop: '9a27e000-0000-4000-8000-000000000011' })).total === 0 ? 200 : 500 }, 200);
  const supp = (await need(boss, 'GET', '/suppliers')).suppliers.find((s) => s.id === kai); check('o15: how many parts and the last delivery (an undone one isn’t one)', supp.parts >= 3 && supp.lastDelivery && supp.note === 'Closed Sundays', supp);
  await need(boss, 'DELETE', `/suppliers/${kai}`); const old = (await need(boss, 'GET', `/moves?item=${wiper}`)).moves.find((m) => m.id === from.moveId);
  check('o18: removed: old deliveries keep the name, parts lose it', old.supplier?.name === 'Kingston Auto Imports' && (await need(boss, 'GET', `/stock/${wiper}`)).supplier === null && !(await need(boss, 'GET', '/suppliers')).suppliers.some((s) => s.id === kai), old);
  is('o17: a removed supplier while Receive was open', await http(clerk, 'POST', '/moves', { kind: 'received', itemId: wiper, qty: 1, supplierId: kai }), 422); is('o15: the name is free again', await http(boss, 'POST', '/suppliers', { name: 'Kingston Auto Imports' }), 201);
  { const have = Number(localSql(`select count(*) from partners.supplier where business_id = ${q(R)} and removed_at is null`)); localSql(`insert into partners.supplier (business_id, name, created_by) select ${q(R)}, 'Bulk supplier ' || g, ${q(boss.id)} from generate_series(1, ${300 - have}) g`); is('o15: 300 at most', await http(boss, 'POST', '/suppliers', { name: 'One more' }), 422, 'too_many_suppliers'); localSql(`delete from partners.supplier where business_id = ${q(R)} and name like 'Bulk supplier %'`); }

  // o19: two shops.
  const S2 = (await need(boss, 'POST', '/shops', { name: 'Spanish Town', parish: 'St Catherine' })).shopId; const twoA = await part({ name: 'Both shops', lowStockAt: 5 }, { left: 1, sales: [[5, 9]] }); const twoB = await part({ name: 'Both shops', lowStockAt: 5, shopId: S2 }, { left: 2 });
  const both = await list(); check('o19: two rows, each its own', rowIn(both, twoA).sold === 9 && rowIn(both, twoB).sold === 0 && rowIn(both, twoB).shopId === S2); const second = await list({ shop: S2 }); check('o19: one shop', second.total === 1 && second.items[0].itemId === twoB, second.items);
  { const r = await need(boss, 'POST', '/transfers', { itemId: wiper, toShopId: S2, qty: 1 }); check('o12: a transfer keeps the supplier with the part', !!r); }

  // o20, o21: who.
  const calls = [['GET', '/reorder'], ['GET', '/reorder/ordered'], ['POST', '/reorder/ordered', { items: [{ itemId: oil, qty: 1 }] }], ['DELETE', `/reorder/ordered/${oil}`], ['POST', '/reorder/supplier', { itemIds: [oil], supplierId: null }], ['POST', '/suppliers', { name: 'N' }], ['PATCH', `/suppliers/${yard}`, { name: 'N' }], ['DELETE', `/suppliers/${yard}`], ['GET', '/morning-email'], ['PATCH', '/morning-email', { on: true }], ['GET', '/morning-alerts'], ['PATCH', '/morning-alerts', { push: true }]];
  for (const [m, p, b] of calls) { is(`o20: staff: ${m} ${p.split('/')[1]}`, await http(clerk, m, p, b), 403, 'not_allowed'); is(`o21: removed: ${m} ${p.split('/')[1]}`, await http(gone, m, p, b), 403, 'removed'); is(`o21: another business: ${m} ${p.split('/')[1]}`, await http(owner, m, p, b), 404, 'not_found'); is(`o21: signed out: ${m} ${p.split('/')[1]}`, await http(null, m, p, b), 401); }
  const names = await http(clerk, 'GET', '/suppliers'); check('o20: staff get only the names', names.s === 200 && names.b.suppliers.every((s) => Object.keys(s).sort().join() === 'id,name'), names.text.slice(0, 200));

  // o24–o28: the morning email. The timers are held while this runs.
  const jobs = (on) => localSql(`select cron.alter_job(jobid, active := ${on}) from cron.job where jobname like 'partners-morning-%'`); check('the three timers are set', localSql(`select string_agg(jobname || ' ' || schedule, ', ' order by jobname) from cron.job where jobname like 'partners-morning-%'`) === 'partners-morning-email */5 * * * *, partners-morning-list 0 12 * * *, partners-morning-push */5 * * * *'); jobs(false);
  try {
    const mails = () => localSql(`select coalesce(string_agg(u.email || ':' || e.new_items || ':' || e.status, ',' order by u.email), '') from partners.morning_email e join partners.member m on m.id = e.member_id join auth.users u on u.id = m.user_id where e.business_id = ${q(R)}`);
    const fresh = () => localSql(`delete from partners.morning_email; delete from partners.rate_count where key like 'morning-emails:%';`); const prepare = () => Number(localSql('select partners.prepare_morning_emails()'));
    const take = (n = 100) => JSON.parse(localSql(`select partners.take_morning_emails(${n})`)); const mineOf = (r) => r.emails.filter((e) => e.business === name); const morning = () => { fresh(); raw(`update partners.reorder_seen set since = since - interval '1 day';`); prepare(); };
    const settings = async (w, on) => need(w, 'PATCH', '/morning-email', { on });
    check('o25: on for owners, off for managers at first', (await need(boss, 'GET', '/morning-email')).on === true && (await need(mgr, 'GET', '/morning-email')).on === false);
    fresh(); localSql(`delete from partners.reorder_seen`); prepare(); const total = (await list()).total; check('o24: the first morning: everything is new, to the owner only', mails() === `${boss.email}:${total}:waiting`, mails());
    check('o26: run twice in a day: nothing more', prepare() === 0 && mails() === `${boss.email}:${total}:waiting`);
    const got = mineOf(take())[0]; check('o27: ten parts at most, new ones, no cost, price or phone', got.items.length === 10 && got.total === total && got.new === total && got.role === 'owner' && got.email === boss.email && got.businessId === R && !/cost|price|phone|876/.test(JSON.stringify({ ...got, id: 0, businessId: 0, email: 0, business: 0 })), got); check('o27: two shops: each names its shop', got.items.every((i) => i.shop));
    check('o26: taken once: never handed over again', mineOf(take()).length === 0 && mails().endsWith(':sending'));
    morning(); check('o24: the same list as yesterday: no email', mails() === '', mails());
    await need(boss, 'POST', '/sales', { shopId: S1, lines: [{ itemId: oil, qty: 2, price: 1 }] }); morning(); check('o24: low to out is news', mails() === `${boss.email}:1:waiting`, mails()); { const e = mineOf(take())[0]; check('o24: and only that part is named', e.new === 1 && e.items.length === 1 && e.items[0].state === 'out' && e.total === total, e); }
    await need(boss, 'POST', '/moves', { kind: 'received', itemId: oil, qty: 200 }); morning(); check('o24: only good news: no email', mails() === '');
    const low = async () => { const i = await part({ name: `News ${randomUUID().slice(0, 4)}`, lowStockAt: 2 }, { left: 1 }); return i; };
    await settings(boss, false); await settings(mgr, true); await low(); morning(); check('o25: owner off, manager on', mails() === `${mgr.email}:1:waiting`, mails()); check('o27: a manager’s says so', mineOf(take())[0]?.role === 'manager');
    await settings(boss, true); const late2 = await low(); morning(); localSql(`update partners.member set role = 'staff' where user_id = ${q(mgr.id)} and business_id = ${q(R)}`); { const e = mineOf(take()); check('o25: made staff before it went: only the owner', e.length === 1 && e[0].email === boss.email, e); } localSql(`update partners.member set role = 'manager' where user_id = ${q(mgr.id)} and business_id = ${q(R)}`);
    await low(); morning(); localSql(`update partners.member set status = 'removed', removed_at = now() where user_id = ${q(mgr.id)} and business_id = ${q(R)}`); check('o25: removed before it went', mineOf(take()).every((e) => e.email === boss.email)); localSql(`update partners.member set status = 'active', removed_at = null where user_id = ${q(mgr.id)} and business_id = ${q(R)}`); await settings(mgr, false);
    const late3 = await low(); morning(); await need(boss, 'POST', '/reorder/ordered', { items: [{ itemId: late3, qty: 1 }] }); check('ordered before it went: nothing new left, so nothing is sent', mineOf(take()).length === 0 && mails() === '', mails()); check('late2 still listed', !!rowIn(await list(), late2));
    await low(); localSql(`update partners.business set status = 'suspended', status_reason = 'x' where id = ${q(R)}`); morning(); check('o25: suspended: none', mails() === ''); is('o28: the switch works while suspended', await http(boss, 'PATCH', '/morning-email', { on: true }), 200); localSql(`update partners.business set status = 'approved', status_reason = null where id = ${q(R)}`);
    { const n2 = `${name} two`; const second2 = await go(boss, 'POST', '/join', { ...joinBody, business: { ...joinBody.business, name: n2 } }); await go(boss, 'POST', `/b/${second2.b.businessId}/stock`, { shopId: second2.b.shopId, name: 'Only one', price: 1, count: 1, lowStockAt: 3 }); await low(); morning(); const e = take().emails.filter((x) => x.email === boss.email); check('o25: two businesses: one each; one shop isn’t named', e.length === 2 && e.find((x) => x.business === n2).items[0].shop === null, e); }
    // o26: the server's side of the job. The test copy has no mail settings, so every send is a clear refusal.
    const secret = keyOf('FLEET_CRON_SECRET'); const run = (h = {}) => fetch(`${API}/jobs/morning-email`, { method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json', ...h }, body: '{}' }).then(async (r) => ({ s: r.status, text: await r.text() }));
    is('o26: no secret', await run(), 403); is('o26: a wrong secret', await run({ 'X-Fleet-Cron-Secret': 'x'.repeat(secret.length || 20) }), 403); is('o26: a signed-in owner isn’t the timer', await run({ Authorization: `Bearer ${boss.token}` }), 403);
    if (secret) {
      await low(); morning(); localSql(`delete from partners.morning_email where business_id <> ${q(R)}`); const st = () => localSql(`select status || '|' || attempts || '|' || round(extract(epoch from next_try_at - now()) / 60) from partners.morning_email where business_id = ${q(R)}`); const due = () => localSql(`update partners.morning_email set next_try_at = now() where business_id = ${q(R)}`);
      const a = await run({ 'X-Fleet-Cron-Secret': secret }); check('o26: refused: again in 10 minutes', a.s === 200 && JSON.parse(a.text).refused === 1 && st() === 'waiting|1|10', `${a.text} ${st()}`);
      await run({ 'X-Fleet-Cron-Secret': secret }); check('o26: not before its time', st().startsWith('waiting|1|')); due(); await run({ 'X-Fleet-Cron-Secret': secret }); check('o26: then in an hour', st() === 'waiting|2|60', st()); due(); await run({ 'X-Fleet-Cron-Secret': secret }); check('o26: then never', st().startsWith('failed|3|'), st());
      check('o26: the timer only calls when one is waiting', localSql('select private.invoke_partners_morning_email() is null') === 't');
    } else check('o26: the test copy has the timer’s secret', false, 'FLEET_CRON_SECRET missing');
    await low(); morning(); localSql(`insert into partners.rate_count (key, window_start, count) values ('morning-emails:sent', partners.day_start(partners.today()), 500) on conflict (key, window_start) do update set count = 500`); const cap = take(); check('o26: 500 a day: the rest wait for tomorrow 7:00 am', cap.emails.length === 0 && cap.held >= 1 && localSql(`select bool_and(next_try_at = partners.day_start(partners.today() + 1) + interval '7 hours') from partners.morning_email where status = 'waiting'`) === 't', cap);
    localSql(`update partners.morning_email set created_at = now() - interval '31 days' where business_id = ${q(R)}; select partners.clean_up();`); check('old rows go after 30 days', mails() === ''); fresh();
    await phoneAlerts();
  } finally { jobs(true); }

  /** Slice 10: the phones, the switch, and every reason not to send. The test copy has no Google key, so a send says "failed". */
  async function phoneAlerts() {
    const bare = async (w, m, p, b, h = {}) => { const r = await fetch(`${API}${p}`, { method: m, headers: { apikey: ANON, 'Content-Type': 'application/json', ...(w ? { Authorization: `Bearer ${w.token ?? w}` } : {}), ...h }, body: b === undefined ? undefined : JSON.stringify(b) }); const text = await r.text(); let j = {}; try { j = JSON.parse(text); } catch { /* not json */ } return { s: r.status, b: j, text }; };
    const tok = (n) => `check-${n}-${name.replace(/\W/g, '')}-${'x'.repeat(30)}`; const [t1, t2, t3] = [tok('one'), tok('two'), tok('three')]; const sid = (w) => JSON.parse(Buffer.from((w.token ?? w).split('.')[1], 'base64url')).session_id;
    const signIn = async (w) => { const id = randomUUID(); localSql(`insert into auth.sessions (id, user_id, created_at, updated_at) values (${q(id)}, ${q(w.id)}, now(), now())`); return id; };
    const saveAs = (w, session, token) => localSql(`select partners.save_phone(${q(w.id)}, ${q(session)}, ${q(token)}, 3)`);
    const phones = () => localSql(`select coalesce(string_agg(split_part(p.token, '-', 2) || ':' || u.email, ',' order by p.token), '') from partners.phone p join auth.users u on u.id = p.user_id where p.token like 'check-%-${name.replace(/\W/g, '')}-%'`);
    const rows = () => localSql(`select coalesce(string_agg(split_part(p.token, '-', 2) || ':' || x.status || ':' || x.attempts, ',' order by p.token), '') from partners.morning_push x join partners.phone p on p.id = x.phone_id join partners.member m on m.id = x.member_id where m.business_id = ${q(R)}`);
    const low = () => part({ name: `Alert ${randomUUID().slice(0, 4)}`, lowStockAt: 2 }, { left: 1 });
    const again = () => { localSql(`delete from partners.morning_email; delete from partners.morning_push; delete from partners.rate_count where key like 'write:%' or key like 'morning-emails:%';`); raw(`update partners.reorder_seen set since = since - interval '1 day';`); localSql('select partners.prepare_morning_emails()'); localSql(`update partners.morning_push set ends_at = now() + interval '1 hour'`); };
    const take = () => JSON.parse(localSql('select partners.take_morning_pushes()')).filter((x) => x.businessId === R); const sw = (w, on) => need(w, 'PATCH', '/morning-alerts', { push: on });

    // Saving a phone.
    is('phone: signed out', await bare(null, 'POST', '/phones', { token: t1, version: 3 }), 401); is('phone: a word that is no token', await bare(boss, 'POST', '/phones', { token: 'short', version: 3 }), 422); is('phone: an extra field', await bare(boss, 'POST', '/phones', { token: t1, version: 3, userId: mgr.id }), 422);
    is('phone: saved', await bare(boss, 'POST', '/phones', { token: t1, version: 3 }), 200); is('phone: saved twice', await bare(boss, 'POST', '/phones', { token: t1, version: 4 }), 200); check('phone: one row, this sign-in', phones() === `one:${boss.email}` && localSql(`select session_id || '|' || app_version from partners.phone where token = ${q(t1)}`) === `${sid(boss)}|4`, phones());
    is('phone: a new token for the same sign-in', await bare(boss, 'POST', '/phones', { token: t2, version: 4 }), 200); check('phone: takes the old one’s place', phones() === `two:${boss.email}`, phones());
    is('phone: someone else on it', await bare(mgr, 'POST', '/phones', { token: t2, version: 4 }), 200); check('phone: it is theirs now', phones() === `two:${mgr.email}`, phones()); is('phone: back again', await bare(boss, 'POST', '/phones', { token: t2, version: 4 }), 200); check('phone: and back', phones() === `two:${boss.email}`, phones());
    // The switch.
    const got = await need(boss, 'GET', '/morning-alerts'); check('alerts: off at first, one phone, email as it was', got.push === false && got.phones === 1 && got.email === true && Object.keys(got).sort().join() === 'email,phones,push', got); const none = await need(mgr, 'GET', '/morning-alerts'); check('alerts: a manager without a phone', none.push === false && none.phones === 0, none);
    await low(); again(); check('alerts: switched off: none', rows() === '', rows()); await sw(boss, true); check('alerts: on, the email unchanged', (await need(boss, 'GET', '/morning-alerts')).push === true && (await need(boss, 'GET', '/morning-email')).on === true); is('alerts: a word is no switch', await http(boss, 'PATCH', '/morning-alerts', { push: 'yes' }), 422);
    // One message a phone.
    const s3 = await signIn(boss); saveAs(boss, s3, t3); await low(); await low(); again(); check('morning: one for each phone', rows() === 'three:waiting:0,two:waiting:0', rows()); localSql('select partners.prepare_morning_emails()'); check('morning: run again: no more', rows() === 'three:waiting:0,two:waiting:0');
    const a = take(); check('morning: how many, the business’s name, no part', a.length === 2 && a.every((x) => x.new === 2 && x.business === name && Object.keys(x).sort().join() === 'business,businessId,id,new,token'), a); check('morning: taken once', take().length === 0 && rows() === 'three:sending:1,two:sending:1', rows());
    const done = (x, r) => localSql(`select partners.finish_morning_push(${q(x.id)}, ${q(r)})`); const [three, two] = [a.find((x) => x.token === t3), a.find((x) => x.token === t2)]; done(two, 'sent'); done(three, 'failed'); check('morning: sent; failed waits 5 minutes', rows() === 'three:waiting:1,two:sent:1' && localSql(`select round(extract(epoch from next_try_at - now()) / 60) from partners.morning_push where id = ${q(three.id)}`) === '5', rows());
    done(two, 'failed'); check('morning: a sent one stays sent', rows().endsWith('two:sent:1')); const due = () => localSql(`update partners.morning_push set next_try_at = now() where id = ${q(three.id)}`);
    due(); take(); done(three, 'failed'); check('morning: then 15 minutes', localSql(`select round(extract(epoch from next_try_at - now()) / 60) from partners.morning_push where id = ${q(three.id)}`) === '15'); due(); take(); done(three, 'failed'); check('morning: then never', rows().startsWith('three:failed:3'), rows());
    // Stopped halfway, late, gone.
    await low(); again(); take(); localSql(`update partners.morning_push set taken_at = now() - interval '11 minutes'`); check('stopped halfway: the timer calls again', /t/.test(localSql('begin; select private.invoke_partners_morning_push() is not null; rollback;').replace(/BEGIN|ROLLBACK/g, ''))); // rolled back: nothing is really called check('stopped halfway: taken again', take().length === 2 && rows() === 'three:sending:2,two:sending:2', rows());
    await low(); again(); localSql(`update partners.morning_push set ends_at = now()`); check('after 10:00 am: none', take().length === 0 && rows() === 'three:failed:0,two:failed:0', rows()); check('it ends at 10:00 am in Jamaica', (localSql(`delete from partners.morning_push; delete from partners.rate_count where key like 'morning-emails:%'; update partners.reorder_seen set state = 'low' where state = 'out'; delete from partners.reorder_seen; select partners.prepare_morning_emails();`), localSql(`select bool_and(ends_at = partners.day_start(partners.today()) + interval '10 hours') from partners.morning_push`)) === 't');
    await low(); again(); { const g = take().find((x) => x.token === t3); done(g, 'gone'); check('Google doesn’t know it: the phone goes', phones() === `two:${boss.email}`, phones()); } saveAs(boss, s3, t3);
    // Between 7:00 and sending.
    const between = async (what, doIt, undo, left = 0) => { await low(); again(); const n = rows().split(',').filter(Boolean).length; await doIt(); const r = take(); check(`between: ${what}`, n === 2 && r.length === left, [n, r.length, rows()]); await undo?.(); };
    await between('nothing changed', () => undefined, null, 2); await between('switched off', () => sw(boss, false), () => sw(boss, true));
    await between('signed out on one phone', () => localSql(`delete from auth.sessions where id = ${q(s3)}`), () => undefined, 1); const s4 = await signIn(boss); saveAs(boss, s4, t3);
    await between('that sign-in ran out', () => localSql(`update auth.sessions set not_after = now() - interval '1 minute' where id = ${q(s4)}`), () => localSql(`update auth.sessions set not_after = null where id = ${q(s4)}`), 1);
    const member = (set) => localSql(`update partners.member set ${set} where user_id = ${q(boss.id)} and business_id = ${q(R)}`); localSql(`update partners.member set role = 'owner' where user_id = ${q(mgr.id)} and business_id = ${q(R)}`);
    await between('now staff', () => member("role = 'staff'"), () => member("role = 'owner'")); await between('removed', () => member("status = 'removed', removed_at = now()"), () => member("status = 'active', removed_at = null")); localSql(`update partners.member set role = 'manager' where user_id = ${q(mgr.id)} and business_id = ${q(R)}`);
    const biz = (s) => localSql(`update partners.business set status = '${s}', status_reason = ${s === 'approved' ? 'null' : "'x'"} where id = ${q(R)}`); await between('suspended', () => biz('suspended'), async () => { is('alerts: the switch works while suspended', await http(boss, 'PATCH', '/morning-alerts', { push: true }), 200); biz('approved'); });
    await between('someone else’s phone now', () => saveAs(mgr, sid(mgr), t3), () => saveAs(boss, s4, t3), 1);
    { await low(); again(); const l = await list(); await need(boss, 'POST', '/reorder/ordered', { items: l.items.map((i) => ({ itemId: i.itemId, qty: 1 })) }); check('between: all of it ordered', take().length === 0 && rows() === '', rows()); for (const i of l.items) await need(boss, 'DELETE', `/reorder/ordered/${i.itemId}`); }
    // The server's side: words and the timer's secret.
    const secret = keyOf('FLEET_CRON_SECRET'); is('job: no secret', await bare(null, 'POST', '/jobs/morning-push', {}), 403); is('job: a signed-in owner isn’t the timer', await bare(boss, 'POST', '/jobs/morning-push', {}), 403);
    await low(); again(); localSql(`delete from partners.morning_push x using partners.member m where m.id = x.member_id and m.business_id <> ${q(R)}`); { const [r, r2] = await Promise.all([bare(null, 'POST', '/jobs/morning-push', {}, { 'X-Fleet-Cron-Secret': secret }), bare(null, 'POST', '/jobs/morning-push', {}, { 'X-Fleet-Cron-Secret': secret })]); check('job: two at once: each phone once', r.s === 200 && r2.s === 200 && r.b.failed + r2.b.failed === 2 && rows() === 'three:waiting:1,two:waiting:1' && !/check-/.test(r.text + r2.text), `${r.text} ${r2.text} ${rows()}`); }
    check('job: the timer only calls when one is waiting', localSql('select private.invoke_partners_morning_push() is null') === 't');
    // A test message, only to a phone of one's own.
    is('test: their own phone, no key here', await bare(boss, 'POST', '/phones/test', { token: t2 }), 503, 'try_again'); is('test: another person’s phone', await bare(mgr, 'POST', '/phones/test', { token: t2 }), 404); is('test: staff', await bare(clerk, 'POST', '/phones/test', { token: t2 }), 403); is('test: signed out', await bare(null, 'POST', '/phones/test', { token: t2 }), 401);
    for (let i = 0; i < 4; i++) await bare(boss, 'POST', '/phones/test', { token: t2 }); { const r = await bare(boss, 'POST', '/phones/test', { token: t2 }); check('test: the sixth in an hour', r.s === 429 && r.b.message === 'You sent 5 tests.' && r.b.retryAfter > 60, r.text); }
    // Leaving.
    is('forget: no sign-in needed', await bare(null, 'POST', '/phones/forget', { token: t2 }), 200); is('forget: the same answer when it isn’t there', await bare(null, 'POST', '/phones/forget', { token: t2 }), 200); check('forget: gone', phones() === `three:${boss.email}`, phones());
    localSql(`update partners.phone set seen_at = now() - interval '91 days' where token = ${q(t3)}`); again(); check('not opened for 90 days: gone', phones() === '', phones()); for (let i = 0; i < 12; i++) saveAs(boss, await signIn(boss), tok(`m${i}`)); check('ten phones at most', phones().split(',').length === 10); localSql(`delete from partners.phone where user_id = ${q(boss.id)}`);
    // Too old, and closed to everyone.
    check('app: too old', (await bare(boss, 'GET', '/me?app=0')).b.update === true); check('app: new enough, and the website', (await bare(boss, 'GET', '/me?app=1')).b.update === undefined && (await bare(boss, 'GET', '/me')).b.update === undefined && (await bare(boss, 'GET', '/me?app=x')).b.update === undefined);
    check('tables and functions: only the server', localSql(`select bool_and(not has_table_privilege(r, t, 'select,insert,update,delete')) from unnest(array['anon','authenticated','service_role']) r, unnest(array['partners.phone','partners.morning_push']) t`) === 't' && localSql(`select bool_and(not has_function_privilege(r, p.oid, 'execute')) from unnest(array['anon','authenticated']) r, pg_proc p where p.pronamespace = 'partners'::regnamespace and p.proname in ('save_phone','forget_phone','my_phone','get_morning_alerts','set_morning_push','take_morning_pushes','finish_morning_push','signed_in','wants_morning_push')`) === 't');
    await sw(boss, false); localSql('delete from partners.morning_push; delete from partners.morning_email;');
  }

  // o22, o32.
  localSql(`update partners.business set status = 'suspended', status_reason = 'x' where id = ${q(R)}`);
  is('o22: suspended: look', await http(quick, 'GET', '/reorder'), 200); is('o22: suspended: ordered', await http(quick, 'GET', '/reorder/ordered'), 200); is('o22: suspended: suppliers', await http(quick, 'GET', '/suppliers'), 200); is('o22: suspended: mark', await http(quick, 'POST', '/reorder/ordered', { items: [{ itemId: batt, qty: 1 }] }), 423); is('o22: suspended: add a supplier', await http(quick, 'POST', '/suppliers', { name: 'N' }), 423);
  localSql(`update partners.business set status = 'approved', status_reason = null where id = ${q(R)}`);
  const big = [1, 2, 3, 4].map(() => randomUUID()); // a sale holds a part once
   raw(`insert into partners.sale (id, business_id, location_id, created_by) values ${big.map((b) => `(${q(b)}, ${q(R)}, ${q(S1)}, ${q(boss.id)})`).join()}; insert into partners.stock_item (business_id, location_id, name, condition, price_jmd, cost_jmd, sku, on_hand, low_stock_at, created_by, created_at) select ${q(R)}, ${q(S1)}, 'Speed part ' || g, 'new', 10, 1, 'SP-' || g, 3, case when g <= 5000 then 5 end, ${q(boss.id)}, now() - interval '200 days' from generate_series(1, 10000) g;
    insert into partners.stock_move (business_id, location_id, stock_item_id, kind, bucket, qty_change, unit_price_jmd, sale_id, created_by, created_at) select i.business_id, i.location_id, i.id, case when n = 1 then 'received' else 'sold' end, 'for_sale', case when n = 1 then 7 else -1 end, 10, (array[null, ${big.map(q)}]::uuid[])[n], i.created_by, now() - (100 - n * 15) * interval '1 day' from partners.stock_item i, generate_series(1, 5) n where i.business_id = ${q(R)} and i.sku like 'SP-%'; analyze partners.stock_move; analyze partners.stock_item;`);
  try {
    await list({}, quick); const times = []; let r; for (let i = 0; i < 3; i++) { const at = performance.now(); r = await list({}, quick); times.push(Math.round(performance.now() - at)); }
    check('o32: 10,000 parts and 50,000 moves in under 1 second', r.items.length === 200 && r.total > 5000 && Math.min(...times) < 1000, `${times} ms, ${r.total}`); console.log(`      reorder with 10,000 parts: ${times.join(', ')} ms`);
    const at = performance.now(); localSql(`delete from partners.rate_count where key = 'morning-emails:prepared'; select partners.prepare_morning_emails();`); console.log(`      the morning run: ${Math.round(performance.now() - at)} ms`);
  } finally { raw(`delete from partners.morning_email where business_id = ${q(R)}; delete from partners.reorder_seen where stock_item_id in (select id from partners.stock_item where business_id = ${q(R)}); delete from partners.stock_move where stock_item_id in (select id from partners.stock_item where business_id = ${q(R)} and sku like 'SP-%'); delete from partners.sale where id in (${big.map(q)}); delete from partners.stock_item where business_id = ${q(R)} and sku like 'SP-%';`); }
  localSql(`update partners.business set status = 'closed', closed_at = now() where id = ${q(R)}`); is('o22: closed', await http(quick, 'GET', '/reorder'), 423, 'closed');
}

// 10d. Labels and shelf count (plan §16.10; "c21" is scenario 21 there) ---------------------------------------------------------
{
  const [boss, mgr, clerk, clerk2, quick, stranger] = await Promise.all(['Cboss', 'Cmgr', 'Cclerk', 'Cclerk2', 'Cquick', 'Cstranger'].map(newPerson));
  const made = async (n) => (await go(boss, 'POST', '/join', { ...joinBody, business: { ...joinBody.business, name: n } })).b;
  const tag = randomUUID().slice(0, 6); const { businessId: R, shopId: S1 } = await made(`Count ${tag}`);
  localSql(`update partners.business set status = 'approved', approved_at = now() where id = ${q(R)}; update partners.business_section set approved_at = now() where is_on and business_id = ${q(R)};
    insert into partners.member (business_id, user_id, role, created_by) values ${[[mgr, 'manager'], [clerk, 'staff'], [clerk2, 'staff'], [quick, 'manager']].map(([p, r]) => `(${q(R)}, ${q(p.id)}, '${r}', ${q(boss.id)})`).join()};`);
  const http = (w, m, p, b, k) => go(w, m, `/b/${R}${p}`, b, k);
  const need = async (...a) => { const r = await http(...a); if (r.s >= 300) throw new Error(`${a[1]} ${a[2]}: ${r.s} ${r.text}`); return r.b; };
  const raw = (sql) => localSql(`set session_replication_role = replica; ${sql}`);
  const S2 = (await need(boss, 'POST', '/shops', { name: 'Second', parish: 'Kingston' })).shopId;
  const part = async (name, count, o = {}) => (await need(boss, 'POST', '/stock', { shopId: S1, name, price: 100, count, ...o })).itemId;
  const left = (id) => Number(localSql(`select on_hand from partners.stock_item where id = ${q(id)}`));
  const labels = (f, w = clerk) => http(w, 'GET', `/labels?${new URLSearchParams({ shop: S1, ...f })}`);
  const codeOf = async (id) => (await labels({ ids: id })).b.labels[0].code;

  is('c34: a shop with no stock', await http(boss, 'POST', '/counts', { shopId: S1 }), 422, 'no_stock');

  // c8, c30, c31: labels.
  const a = await part('Label A', 3, { sku: 'LB-1', barcode: '4006381333931', cost: 77, brand: 'Bosch', partNumber: 'X-1', shelfSpot: 'Aisle 1, Bin 2' });
  const b = await part('Label B', 2, { sku: 'LB-2', shelfSpot: 'aisle 1,  bin 2' }); await part('Label C', 1, { sku: 'LB-3', shelfSpot: 'Aisle 1, Bin 10' });
  check('c2: a barcode wins, else the SKU', (await codeOf(a)) === '4006381333931' && (await codeOf(b)) === 'LB-2');
  { const r = await labels({ ids: a }); check('c6: a label row has no cost', JSON.stringify(Object.keys(r.b.labels[0]).sort()) === '["brand","code","itemId","name","onHand","partNumber","price"]', r.text); }
  const d = await part('Label D', 1, { sku: '4006381333931', barcode: 'D-OWN' }); check('c8: a barcode another part uses as its SKU: the SKU instead', (await codeOf(a)) === 'LB-1' && (await codeOf(d)) === 'D-OWN');
  const e = await part('Label E', 1, { sku: 'D-OWN', barcode: 'LB-1' }); check('c8: both clash: no code', (await codeOf(a)) === null && (await codeOf(e)) === null);
  { const none = await labels({ noBarcode: '1' }); check('c2: only parts with no barcode', none.b.total === 2 && none.b.labels.every((l) => !l.name.match(/ [ADE]$/)), none.text); }
  { const s = await labels({ shelf: 'AISLE 1, bin 2' }); check('c13: a shelf in other capitals and spaces', s.b.total === 2, s.text); const n = await labels({ noShelf: '1' }); check('c13: parts with no shelf spot', n.b.total === 2, n.text); }
  { const s = (await http(clerk, 'GET', `/shelves?shop=${S1}`)).b; check('c13: Bin 2 before Bin 10, no shelf spot last', JSON.stringify(s.shelves.map((x) => [x.shelf, x.parts])) === '[["Aisle 1, Bin 2",2],["Aisle 1, Bin 10",1],[null,2]]' && s.noBarcode === 2, s); }
  is('labels: nothing picked', await labels({}), 422); is('labels: two ways at once', await labels({ noBarcode: '1', shelf: 'x' }), 422); is('labels: 101 ids', await labels({ ids: Array.from({ length: 101 }, () => randomUUID()).join() }), 422);
  check('c31: a part of another business isn’t given', (await labels({ ids: padsId })).b.total === 0); check('c31: nor from another shop', (await http(clerk, 'GET', `/labels?shop=${S2}&ids=${a}`)).b.total === 0);

  // c21: the worked example, 48 parts of which 43 are counted.
  for (const s of [S1]) raw(`delete from partners.stock_move where location_id = ${q(s)}; delete from partners.stock_item where location_id = ${q(s)}`);
  raw(`insert into partners.stock_item (business_id, location_id, name, condition, price_jmd, cost_jmd, sku, created_by) select ${q(R)}, ${q(S1)}, 'Same ' || lpad(g::text, 2, '0'), 'new', 100, 10, 'CN-' || g, ${q(boss.id)} from generate_series(1, 43) g`);
  const pads = await part('Front brake pads', 14, { cost: 3000, shelfSpot: 'A1' }); const plug = await part('Spark plug', 44, { cost: 550, shelfSpot: 'A1' }); const wiper = await part('Wiper blade', 2, { cost: 900, shelfSpot: 'A1' });
  const bulb = await part('Headlight bulb', 5, { cost: 800, shelfSpot: 'A2' }); const oil = await part('Oil filter', 9, { cost: 700, shelfSpot: 'A2' });
  for (const [who, code] of [[clerk, 403], [stranger, 404], [outside, 401]]) is(`c30: start: ${code}`, await go(who, 'POST', `/b/${R}/counts`, { shopId: S1 }), code);
  const startKey = randomUUID(); const C = (await need(mgr, 'POST', '/counts', { shopId: S1 }, startKey)).countId;
  check('c11: the same tap twice is one count', (await need(mgr, 'POST', '/counts', { shopId: S1 }, startKey)).countId === C);
  { const r = await http(boss, 'POST', '/counts', { shopId: S1 }); check('c11: a second one in this shop', r.s === 409 && r.b.code === 'already_counting' && r.b.countId === C, r.text); }
  is('c31: another business’s shop', await http(boss, 'POST', '/counts', { shopId: SHOP }), 404);
  const put = (id, body, w = clerk, k = undefined, c = C) => http(w, 'PUT', `/counts/${c}/parts/${id}`, { was: null, ...body }, k);
  const parts = async (f = {}, w = clerk, c = C) => (await need(w, 'GET', `/counts/${c}/parts?${new URLSearchParams(f)}`));
  const checkPage = async (show = 'different', w = boss, c = C) => need(w, 'GET', `/counts/${c}/check?show=${show}`);
  is('c24: nothing counted yet', await http(boss, 'POST', `/counts/${C}/finish`, { asOf: (await checkPage()).asOf }), 422, 'nothing_counted');
  const sameIds = localSql(`select string_agg(id::text, ',') from partners.stock_item where location_id = ${q(S1)} and sku like 'CN-%' and sku not in ('CN-1', 'CN-2', 'CN-3', 'CN-4', 'CN-5')`).split(',');
  const none = await need(clerk, 'POST', `/counts/${C}/none`, { items: sameIds }); check('c17: none left sets 0 for 38', none.set === 38 && none.skipped === 0, none);
  { const again = await need(clerk2, 'POST', `/counts/${C}/none`, { items: sameIds.slice(0, 3) }); check('c17: counted meanwhile are skipped', again.set === 0 && again.skipped === 3, again); }
  { const r = await put(pads, { set: 12 }); check('c14: saved, and the answer has no app number', r.s === 200 && JSON.stringify(r.b) === JSON.stringify({ itemId: pads, qty: 12 }) || (r.s === 200 && Object.keys(r.b).length === 2), r.text); }
  for (const [id, n] of [[plug, 40], [bulb, 6], [oil, 8]]) await need(clerk, 'PUT', `/counts/${C}/parts/${id}`, { set: n, was: null });
  await need(clerk, 'POST', `/counts/${C}/none`, { items: [wiper] });
  await need(clerk, 'POST', '/sales', { shopId: S1, lines: [{ itemId: pads, qty: 1, price: 1 }] });
  await need(mgr, 'POST', '/moves', { kind: 'correction', itemId: oil, qty: 8, expected: 9, reason: 'Wrong count' });
  const page = await checkPage();
  check('c21: the totals', page.missing.parts === 8 && page.missing.cost === 10000 && page.extra.parts === 1 && page.extra.cost === 800 && page.same === 38 && page.notCounted === 5 && page.different === 4 && page.again === 1 && page.missing.noCost === 0, page);
  check('c21: the list, largest J$ first', JSON.stringify(page.items.map((i) => [i.itemId, i.had, i.qty, i.diff, i.willBe, i.cost])) === JSON.stringify([[pads, 14, 12, -2, 11, 6000], [plug, 44, 40, -4, 40, 2200], [wiper, 2, 0, -2, 0, 1800], [bulb, 5, 6, 1, 6, 800]]), page.items);
  check('c21: 1 sold since', JSON.stringify(page.items[0].since) === '{"sold": 1}' || page.items[0].since?.sold === 1, page.items[0]);
  { const g = await checkPage('again'); check('c23: corrected after counting: count again', g.items.length === 1 && g.items[0].itemId === oil, g.items); const n = await checkPage('notCounted'); check('c21: the five not counted', n.items.length === 5 && n.items.every((i) => i.name.startsWith('Same')), n.items); }
  // c30: staff see no app number, difference or cost, anywhere.
  for (const [p, m, bd] of [[`/counts/${C}/check`, 'GET'], [`/counts/${C}/finish`, 'POST', { asOf: page.asOf }], [`/counts/${C}`, 'DELETE']]) { is(`c30: staff: ${m} ${p.split('/').pop().slice(0, 8)}`, await http(clerk, m, p, bd), 403); is(`c31: a stranger: ${m}`, await go(stranger, m, `/b/${R}${p}`, bd), 404); }
  for (const p of [`/counts/${C}`, `/counts/${C}/parts`, `/counts?shop=${S1}`]) { for (const w of [clerk, boss]) { const r = await http(w, 'GET', p); check(`c30: no app number or cost in ${p.split('?')[0].slice(0, 12)}`, r.s === 200 && !/expected|onHand|cost|diff"|"had"/i.test(r.text), r.text.slice(0, 200)); } is('c31: a stranger', await go(stranger, 'GET', `/b/${R}${p}`), 404); }
  check('c31: a count under another business', (await go(manager, 'GET', `/b/${B}/counts/${C}`)).s === 404); is('c31: another business’s part', await put(padsId, { set: 1 }), 404);
  // c26: someone counts after the check page opened.
  const one = localSql(`select id from partners.stock_item where location_id = ${q(S1)} and sku = 'CN-1'`); await need(clerk, 'PUT', `/counts/${C}/parts/${one}`, { set: 0, was: null });
  is('c26: counted since: 409', await http(boss, 'POST', `/counts/${C}/finish`, { asOf: page.asOf }), 409, 'counted_since');
  await need(clerk, 'DELETE', `/counts/${C}/parts/${one}`); check('c14: back to not counted', (await parts({ item: one })).items[0].qty === null);
  const finalPage = await checkPage(); const moves0 = Number(localSql(`select count(*) from partners.stock_move where location_id = ${q(S1)}`)); const fk = randomUUID();
  const done = await need(boss, 'POST', `/counts/${C}/finish`, { asOf: finalPage.asOf }, fk); check('c24: 4 changed', done.changed === 4, done);
  check('c24: exactly 4 moves', Number(localSql(`select count(*) from partners.stock_move where location_id = ${q(S1)}`)) === moves0 + 4);
  check('c24: the counts after', JSON.stringify([pads, plug, wiper, bulb, oil].map(left)) === '[11,40,0,6,8]', [pads, plug, wiper, bulb, oil].map(left));
  check('c25: the same tap again gives the first answer', (await need(boss, 'POST', `/counts/${C}/finish`, { asOf: finalPage.asOf }, fk)).changed === 4);
  is('c25: finished twice', await http(mgr, 'POST', `/counts/${C}/finish`, { asOf: finalPage.asOf }), 409, 'count_ended'); is('c25: a number after the end', await put(one, { set: 1 }), 409, 'count_ended'); is('c28: thrown away after the end', await http(boss, 'DELETE', `/counts/${C}`), 409, 'count_ended');
  // c27, c29: a finished count, and undoing one of its corrections.
  { const f = await checkPage(); check('c29: a finished count still shows what it did', f.status === 'finished' && f.different === 4 && f.again === 1 && f.missing.cost === 10000 && f.extra.cost === 800 && f.notCounted === 5 && f.same === 38, f);
    const m = (await need(boss, 'GET', `/moves?item=${wiper}`)).moves.find((x) => x.countId === C); check('c29: the move says which count', !!m && m.reason === 'Shelf count' && m.kind === 'correction', m);
    const sm = (await need(clerk, 'GET', `/moves?item=${wiper}`)); check('c30: staff’s moves don’t have the cost or the count', !/"cost"|countId/.test(JSON.stringify(sm)), sm);
    await need(mgr, 'POST', `/moves/${m.id}/undo`, { reason: 'Found them' }); check('c27: one correction undone', left(wiper) === 2); check('c27: and the count says so', !!(await checkPage()).items.find((i) => i.itemId === wiper).undoneAt); }
  { const l = (await need(clerk, 'GET', `/counts?shop=${S1}`)); check('c29: earlier counts; staff don’t get how many were different', l.running === null && l.counts.length === 1 && l.counts[0].counted === 43 && !('different' in l.counts[0]), l); check('c29: managers do', (await need(boss, 'GET', `/counts?shop=${S1}`)).counts[0].different === 4); }

  // c16, c18, c22, c23, c33: the second count.
  const D = (await need(boss, 'POST', '/counts', { shopId: S1 })).countId; const pd = (id, body, w, k) => put(id, body, w, k, D);
  const two = (await need(boss, 'POST', '/counts', { shopId: S1 === S2 ? S1 : (await need(boss, 'POST', '/stock', { shopId: S2, name: 'Elsewhere', price: 1, count: 1 }), S2) })).countId; check('c11: another shop can count at the same time', two !== D);
  is('c31: a part of the other shop', await http(clerk, 'PUT', `/counts/${two}/parts/${pads}`, { set: 1, was: null }), 404);
  await need(clerk, 'PUT', `/counts/${D}/parts/${bulb}`, { set: 4, was: null });
  { const r = await pd(bulb, { set: 5 }, clerk2); check('c18: counted already, with the number', r.s === 409 && r.b.code === 'counted_already' && r.b.qty === 4 && r.b.message === 'Someone counted this one already: 4.', r.text); }
  is('c18: the same number is no argument', await pd(bulb, { set: 4 }, clerk2), 200); is('c18: replace it knowingly', await pd(bulb, { set: 3, was: 4 }, clerk2), 200);
  { const k = randomUUID(); await pd(bulb, { add: 3, was: 3 }, clerk, k); const r = await pd(bulb, { add: 3, was: 3 }, clerk, k); check('c16: add once, however often it is sent', r.b.qty === 6 && (await parts({ item: bulb }, clerk, D)).items[0].qty === 6, r.text); }
  await need(clerk, 'POST', '/sales', { shopId: S1, lines: [{ itemId: bulb, qty: 1, price: 1 }] }); is('c16: add after a sale', await pd(bulb, { add: 1, was: 6 }), 409, 'stock_moved');
  // c20: counted before the sale just now, but only sent after it.
  { const late = (body, ago, k) => http(clerk, 'PUT', `/counts/${D}/parts/${bulb}?ago=${ago}`, body, k); const r = await late({ set: 6, was: 6 }, 600); check('c20: a late number after a sale', r.s === 409 && r.b.code === 'stock_moved' && r.b.qty === 6, r.text);
    is('c20: how late: not a number', await late({ set: 6, was: 6 }, 'x'), 422); is('c20: below 0', await late({ set: 6, was: 6 }, -1), 422);
    const [quiet] = localSql(`select string_agg(id::text, ',') from partners.stock_item where location_id = ${q(S1)} and sku = 'CN-2'`).split(','); const k = randomUUID(); const lateQuiet = (ago) => http(clerk, 'PUT', `/counts/${D}/parts/${quiet}?ago=${ago}`, { add: 2, was: null }, k);
    is('c20: late, and nothing moved', await lateQuiet(600), 200); check('c20: tried again later is the same request', (await lateQuiet(900)).b.qty === 2 && (await parts({ item: quiet }, clerk, D)).items[0].qty === 2); await need(clerk, 'DELETE', `/counts/${D}/parts/${quiet}`); }
  is('c14: too many', await pd(bulb, { set: 10000001, was: 6 }), 422); is('c14: below 0', await pd(bulb, { set: -1, was: 6 }), 422); is('c14: both', await pd(bulb, { set: 1, add: 1, was: 6 }), 422); is('c14: neither', await pd(bulb, {}), 422); is('c14: half a part', await pd(bulb, { set: 1.5 }), 422);
  is('c31: a made-up count', await http(clerk, 'PUT', `/counts/${randomUUID()}/parts/${bulb}`, { set: 1, was: null }), 404); is('c17: another business’s part in none', await http(clerk, 'POST', `/counts/${D}/none`, { items: [padsId] }), 404);
  // c22: 14 parts, one of each thing that can happen after counting. All counted 1 short.
  const kinds = {}; for (const k of ['sold', 'received', 'returned', 'out', 'faulty', 'undone', 'low', 'nocost', 'big']) kinds[k] = await part(`After ${k === 'nocost' ? 'bare' : k}`, k === 'low' ? 5 : 10, k === 'nocost' ? {} : k === 'big' ? { cost: 1 } : { cost: 10 });
  const sold1 = await need(boss, 'POST', '/sales', { shopId: S1, lines: ['returned', 'faulty', 'undone'].map((k) => ({ itemId: kinds[k], qty: 2, price: 5 })) });
  const moveOf = (k) => localSql(`select id from partners.stock_move where stock_item_id = ${q(kinds[k])} and kind = 'sold'`);
  for (const [k, n] of Object.entries({ sold: 9, received: 9, returned: 7, out: 9, faulty: 7, undone: 7, low: 1, nocost: 9, big: 211 })) await need(mgr, 'PUT', `/counts/${D}/parts/${kinds[k]}`, { set: n, was: null });
  await need(boss, 'POST', '/sales', { shopId: S1, lines: [{ itemId: kinds.sold, qty: 4, price: 5 }, { itemId: kinds.low, qty: 3, price: 5 }] });
  await need(boss, 'POST', '/moves', { kind: 'received', itemId: kinds.received, qty: 10 }); await need(boss, 'POST', '/moves', { kind: 'returned', itemId: kinds.returned, qty: 1, reason: 'Not needed', sellable: true, returnsMoveId: moveOf('returned') });
  await need(boss, 'POST', '/moves', { kind: 'returned', itemId: kinds.faulty, qty: 1, reason: 'Faulty', sellable: false, returnsMoveId: moveOf('faulty') }); await need(boss, 'POST', '/transfers', { itemId: kinds.out, toShopId: S2, qty: 2 });
  await need(boss, 'POST', `/moves/${moveOf('undone')}/undo`, { reason: 'x' });
  { const p = await checkPage('different', boss, D); const g = await checkPage('again', boss, D); const by = Object.fromEntries([...p.items, ...g.items].map((i) => [i.name.replace('After ', ''), i]));
    check('c22: sale, delivery, return, transfer and faulty return are kept', ['sold', 'received', 'returned', 'out', 'faulty'].every((k) => by[k].diff === -1 && p.items.includes(by[k])), p.items); check('c22: what each will be', by.sold.willBe === 5 && by.received.willBe === 19 && by.returned.willBe === 8 && by.out.willBe === 7 && by.faulty.willBe === 7, p.items);
    check('c23: undone after, or below 0: count again', JSON.stringify(g.items.map((i) => i.name).sort()) === '["After low","After undone"]', g.items); check('c33: 1 with no cost, never 0', p.missing.noCost === 1 && by.bare.cost === null, p.missing); check('a big difference is first and marked', p.items[0].itemId === kinds.big && p.items[0].big === true && p.items[1].big === false, p.items.slice(0, 2)); }
  // c25: together. Finish against finish, numbers and sales.
  await need(mgr, 'DELETE', `/counts/${D}/parts/${kinds.low}`);
  { const p = await checkPage('different', boss, D); const rs = await Promise.all([http(boss, 'POST', `/counts/${D}/finish`, { asOf: p.asOf }), http(mgr, 'POST', `/counts/${D}/finish`, { asOf: p.asOf }), http(clerk, 'POST', '/sales', { shopId: S1, lines: [{ itemId: kinds.sold, qty: 1, price: 5 }] })]);
    check('c25: two finish at once: one wins, the sale goes through', rs.slice(0, 2).map((r) => r.s).sort().join() === '200,409' && rs[2].s === 201, rs.map((r) => r.text)); check('c25: both are right after', left(kinds.sold) === 4 && left(kinds.undone) === 10, [left(kinds.sold), left(kinds.undone)]); }
  // c28, c32.
  is('c28: throw away', await http(boss, 'DELETE', `/counts/${two}`), 200); check('c28: it changed nothing', left(bulb) === 5 || left(bulb) === 6, left(bulb)); is('c28: its check page', await http(boss, 'GET', `/counts/${two}/check`), 409, 'count_ended');
  const E = (await need(boss, 'POST', '/counts', { shopId: S2 })).countId; const elsewhere = localSql(`select id from partners.stock_item where location_id = ${q(S2)} and name = 'Elsewhere'`);
  await need(clerk, 'PUT', `/counts/${E}/parts/${elsewhere}`, { set: 5, was: null }); localSql(`update partners.business set status = 'suspended', status_reason = 'x' where id = ${q(R)}`);
  is('c32: suspended: labels', await http(quick, 'GET', `/labels?shop=${S2}&noBarcode=1`), 200); is('c32: suspended: look at the count', await http(quick, 'GET', `/counts/${E}`), 200); is('c32: suspended: the check page', await http(quick, 'GET', `/counts/${E}/check`), 200);
  for (const [m, p, bd] of [['PUT', `/counts/${E}/parts/${elsewhere}`, { set: 1, was: 5 }], ['POST', '/counts', { shopId: S1 }], ['POST', `/counts/${E}/none`, { items: [elsewhere] }], ['DELETE', `/counts/${E}`], ['DELETE', `/counts/${E}/parts/${elsewhere}`], ['POST', `/counts/${E}/finish`, { asOf: 'a'.repeat(32) }]]) is(`c32: suspended: ${m} ${p.slice(0, 8)}`, await http(quick, m, p, bd), 423);
  localSql(`update partners.business set status = 'approved', status_reason = null where id = ${q(R)}`);
  for (const id of localSql(`select string_agg(id || ':' || on_hand, ',') from partners.stock_item where location_id = ${q(S2)} and on_hand > 0`).split(',')) { const [i, n] = id.split(':'); await need(boss, 'POST', '/moves', { kind: 'correction', itemId: i, qty: 0, expected: Number(n), reason: 'Closing' }); }
  is('c32: closing a shop with a count running', await http(boss, 'POST', `/shops/${S2}/close`, {}), 200); { const g = await need(boss, 'GET', `/counts/${E}`); check('c32: its count is thrown away', g.status === 'thrown_away', g); } is('c32: no new count in a closed shop', await http(boss, 'POST', '/counts', { shopId: S2 }), 409);
  localSql(`update partners.stock_count set ended_at = now() - interval '31 days', started_at = now() - interval '32 days' where id = ${q(E)}; select partners.clean_up()`); check('a thrown-away count’s numbers go after 30 days', localSql(`select count(*) from partners.stock_count_line where count_id = ${q(E)}`) === '0');
  check('c35: Home has everything it had, and the count', ((h) => 'count' in h && h.count === null && Object.keys(h).length > 3)(await need(clerk, 'GET', `/home?shop=${S1}`)));
  check('c24: counts and moves agree', localSql(`select count(*) from partners.check_on_hand(${q(R)})`) === '0', localSql(`select * from partners.check_on_hand(${q(R)})`));

  // c36: 10,000 parts, all counted, 2,000 different.
  raw(`insert into partners.stock_item (business_id, location_id, name, condition, price_jmd, cost_jmd, sku, on_hand, shelf_spot, created_by) select ${q(R)}, ${q(S1)}, 'Speed ' || g, 'new', 10, 5, 'SC-' || g, 7, 'Bin ' || g % 300, ${q(boss.id)} from generate_series(1, 10000) g;
    insert into partners.stock_move (business_id, location_id, stock_item_id, kind, bucket, qty_change, created_by) select business_id, location_id, id, 'received', 'for_sale', 7, created_by from partners.stock_item where business_id = ${q(R)} and sku like 'SC-%'`);
  const F = (await need(quick, 'POST', '/counts', { shopId: S1 })).countId;
  raw(`insert into partners.stock_count_line (count_id, stock_item_id, location_id, business_id, qty, expected, after_seq, counted_by) select ${q(F)}, i.id, i.location_id, i.business_id, case when substr(i.sku, 4)::int <= 2000 then 6 else 7 end, 7, (select max(seq) from partners.stock_move m where m.stock_item_id = i.id), ${q(quick.id)} from partners.stock_item i where i.business_id = ${q(R)} and i.sku like 'SC-%'; analyze partners.stock_move; analyze partners.stock_item; analyze partners.stock_count_line;`);
  try {
    const time = async (f) => { const ts = []; let r; for (let i = 0; i < 3; i++) { const at = performance.now(); r = await f(); ts.push(Math.round(performance.now() - at)); } return [Math.min(...ts), r]; };
    const [t1, p] = await time(() => checkPage('different', quick, F)); check('c36: the check page in under 1 second', t1 < 1000 && p.different === 2000 && p.counted === 10000, `${t1} ms ${p.different}`);
    const [t2] = await time(() => need(quick, 'GET', `/counts/${F}`)); check('c36: the shelves in under 1 second', t2 < 1000, `${t2} ms`); const [t4] = await time(() => labels({ noBarcode: '1' }, quick)); check('c36: labels in under 1 second', t4 < 1000, `${t4} ms`);
    const at = performance.now(); const f = await need(quick, 'POST', `/counts/${F}/finish`, { asOf: p.asOf }); const t3 = Math.round(performance.now() - at); check('c36: finishing in under 10 seconds', t3 < 10000 && f.changed === 2000, `${t3} ms`);
    console.log(`      10,000 parts: check ${t1} ms, shelves ${t2} ms, labels ${t4} ms, finish ${t3} ms`);
  } finally { raw(`delete from partners.stock_count_line where count_id = ${q(F)}; delete from partners.stock_move where business_id = ${q(R)} and stock_item_id in (select id from partners.stock_item where business_id = ${q(R)} and sku like 'SC-%'); delete from partners.stock_item where business_id = ${q(R)} and sku like 'SC-%'; analyze partners.stock_move; analyze partners.stock_item;`); }
}

// 10e. Prices (plan §16.12; "n9" is scenario 9 there) ---------------------------------------------------------------------------
{
  const [boss, mgr, clerk, quick, stranger] = await Promise.all(['Nboss', 'Nmgr', 'Nclerk', 'Nquick', 'Nstranger'].map(newPerson));
  const made = async (p, n) => (await go(p, 'POST', '/join', { ...joinBody, business: { ...joinBody.business, name: n } })).b;
  const tag = randomUUID().slice(0, 6); const { businessId: R, shopId: S1 } = await made(boss, `Prices ${tag}`); const O = await made(stranger, `Prices other ${tag}`);
  localSql(`update partners.business set status = 'approved', approved_at = now() where id = ${q(R)}; update partners.business_section set approved_at = now() where is_on and business_id = ${q(R)};
    insert into partners.member (business_id, user_id, role, created_by) values ${[[mgr, 'manager'], [clerk, 'staff'], [quick, 'manager']].map(([p, r]) => `(${q(R)}, ${q(p.id)}, '${r}', ${q(boss.id)})`).join()};`);
  const http = (w, m, p, b, k) => go(w, m, `/b/${R}${p}`, b, k);
  const need = async (...a) => { const r = await http(...a); if (r.s >= 300) throw new Error(`${a[1]} ${a[2]}: ${r.s} ${r.text}`); return r.b; };
  const S2 = (await need(boss, 'POST', '/shops', { name: 'Second', parish: 'Kingston' })).shopId;
  const shaw = (await need(boss, 'POST', '/suppliers', { name: 'Shaw Imports' })).supplierId ?? localSql(`select id from partners.supplier where business_id = ${q(R)}`);
  const part = async (name, price, cost, o = {}) => (await need(boss, 'POST', '/stock', { shopId: S1, name, price, cost, count: 5, ...o })).itemId;
  const price = (id) => { const v = localSql(`select price_jmd from partners.stock_item where id = ${q(id)}`); return v === '' ? null : Number(v); };
  const six = []; for (const [n, p, c] of [['Front brake pads', 4500, 3000], ['Spark plug', 850, 550], ['Car battery', 17000, 13600], ['Engine oil', 6200, 4700], ['Wiper blade', 900, 980], ['Fuse 10A', 40, 25]]) six.push(await part(n, p, c, { supplierId: shaw }));
  const [pads, plug, batt, oilN, wiper, fuse] = six; const far = await part('Far away part', 100, null, { shopId: S2 }); const none = await part('Priceless', null, 5, { condition: 'used' });
  const list = (b, w = mgr) => http(w, 'POST', '/prices/parts', b); const save = (items, o = {}, w = mgr, k) => http(w, 'POST', '/prices', { how: 'raise', percent: 8, amount: null, round: 10, items, ...o }, k);
  const it = (id, was, to) => ({ id, was, price: to });

  // n2, n3: what's picked.
  { const r = await list({ ids: six }); check('n1: the six parts with price and cost, by name', r.s === 200 && r.b.total === 6 && r.b.parts[0].name === 'Car battery' && r.b.parts[0].cost === 13600 && JSON.stringify(Object.keys(r.b.parts[0]).sort()) === '["brand","cost","id","name","partNumber","price","shopId"]', r.text); }
  check('n2: one supplier', (await list({ filter: { supplier: shaw } })).b.total === 6); check('n2: the Stock list too', (await need(clerk, 'GET', `/stock?supplier=${shaw}&shop=${S1}`)).items.length === 6);
  { const f = { shop: S1, q: 'p' }; const r = await list({ filter: f }); const s = await need(mgr, 'GET', `/stock?shop=${S1}&q=p&limit=100`); check('n2: Pick all is what Stock shows', JSON.stringify([...r.b.ids].sort()) === JSON.stringify(s.items.map((x) => x.id).sort()), r.text); }
  check('n2: used only', (await list({ filter: { condition: 'used' } })).b.ids.join() === none); check('n2: every shop', (await list({ filter: {} })).b.total === 8);
  // n18
  check('n18: another business’s part isn’t given', (await list({ ids: [padsId, pads] })).b.total === 1); check('n18: another business’s supplier finds nothing', (await go(stranger, 'POST', `/b/${O.businessId}/prices/parts`, { filter: { supplier: shaw } })).b.total === 0);
  is('n18: nor can it be changed', await save([it(padsId, null, 5)]), 404); is('n18: a made-up part', await save([it(randomUUID(), 1, 5)]), 404);

  // n1, n10: the worked example.
  const up = [it(pads, 4500, 4860), it(plug, 850, 920), it(batt, 17000, 18360), it(oilN, 6200, 6700), it(wiper, 900, 970)]; const k1 = randomUUID();
  const one = await save(up, {}, mgr, k1); check('n1: five prices changed', one.s === 201 && one.b.parts === 5 && six.map(price).join() === '4860,920,18360,6700,970,40', `${one.text} ${six.map(price)}`);
  { const r = await save(up, {}, mgr, k1); check('n10: the same request again: the same answer, once', r.b.id === one.b.id && localSql(`select count(*) from partners.price_change where business_id = ${q(R)}`) === '1', r.text); }
  is('n10: the same key with other prices', await save([it(fuse, 40, 50)], {}, mgr, k1), 409, 'request_changed'); check('n10: changed nothing', price(fuse) === 40);
  is('n5: a price that isn’t new', await save([it(fuse, 40, 40)]), 422); is('n5: the same part twice', await save([it(fuse, 40, 50), it(fuse, 40, 60)]), 422); is('n7: 3 decimals', await save([it(fuse, 40, 50.125)]), 422);
  // n9
  { const r = await save([it(fuse, 40, 50), it(plug, 850, 1000), it(pads, 4500, 5000)]); check('n9: moved: nothing saved, and how many', r.s === 409 && r.b.code === 'prices_moved' && r.b.moved === 2 && r.b.gone === 0 && r.b.message === '2 prices changed since you opened this. Check the list.' && price(fuse) === 40, r.text); }
  await need(boss, 'POST', '/moves', { kind: 'correction', itemId: fuse, qty: 0, expected: 5, reason: 'Lost' }); await need(boss, 'POST', `/stock/${fuse}/archive`, {});
  { const r = await save([it(fuse, 40, 50), it(plug, 920, 1000)]); check('n9: archived meanwhile', r.s === 409 && r.b.gone === 1 && r.b.message === '1 part is no longer in stock. Check the list.' && price(plug) === 920, r.text); check('n9: and it leaves the list', (await list({ ids: six })).b.total === 5); }
  await need(boss, 'POST', `/stock/${fuse}/restore`, {});

  // n12, n14
  { const g = await need(mgr, 'GET', `/prices/${one.b.id}`); const p = g.items.find((x) => x.itemId === plug); check('n12: the change: how, who, old, new and now', g.how === 'raise' && g.percent === 8 && g.round === 10 && g.parts === 5 && g.items.length === 5 && p.old === 850 && p.new === 920 && p.now === 920 && g.undone === null && g.who && g.shops.join() === S1 && g.next === null, g); }
  { const l = await need(clerk, 'GET', `/labels?shop=${S1}&change=${one.b.id}`); check('n14: labels for just those five', l.total === 5 && l.labels.every((x) => !('cost' in x)), l); check('n14: another shop has none', (await need(clerk, 'GET', `/labels?shop=${S2}&change=${one.b.id}`)).total === 0); check('n18: another business’s change gives none', (await go(stranger, 'GET', `/b/${O.businessId}/labels?shop=${O.shopId}&change=${one.b.id}`)).b.total === 0); }
  // n11
  await need(boss, 'PATCH', `/stock/${plug}`, { price: 999 }); { const g = await need(mgr, 'GET', `/prices/${one.b.id}`); check('n12: today’s price when it changed since', g.items.find((x) => x.itemId === plug).now === 999); }
  const ku = randomUUID(); const un = await http(mgr, 'POST', `/prices/${one.b.id}/undo`, {}, ku); check('n11: four put back, one kept', un.s === 200 && un.b.back === 4 && un.b.kept === 1 && six.map(price).join() === '4500,999,17000,6200,900,40', `${un.text} ${six.map(price)}`);
  check('n11: the answer again', (await http(mgr, 'POST', `/prices/${one.b.id}/undo`, {}, ku)).b.id === un.b.id); is('n11: twice', await http(mgr, 'POST', `/prices/${one.b.id}/undo`, {}), 409, 'already_undone'); is('n11: an undo', await http(mgr, 'POST', `/prices/${un.b.id}/undo`, {}), 409, 'is_an_undo');
  { const l = await need(mgr, 'GET', '/prices'); check('n12: past changes, newest first', l.changes.length === 2 && l.changes[0].how === 'undo' && l.changes[0].undoes.id === one.b.id && l.changes[1].undone.parts === 4 && l.next === null, l); }
  { const t = await save([it(fuse, 40, 0)], { how: 'typed', percent: null, round: null }); check('n7: 0 by hand is allowed', t.s === 201 && price(fuse) === 0, t.text); await need(boss, 'PATCH', `/stock/${fuse}`, { price: 41 }); is('n11: all changed since', await http(mgr, 'POST', `/prices/${t.b.id}/undo`, {}), 409, 'all_moved'); }
  // n13, n6
  { const t = await save([it(none, null, 12.5), it(far, 100, 90)], { how: 'lower', percent: null, amount: 10, round: 1 }); check('n15: two shops, and a part with no price', t.s === 201 && price(none) === 12.5 && price(far) === 90, t.text); const g = await need(mgr, 'GET', `/prices/${t.b.id}`); check('n15: both shops are named', g.shops.length === 2, g.shops);
    const h = await need(mgr, 'GET', `/stock/${none}/prices`); check('n13: its history says with 1 other', h.prices.length === 1 && h.prices[0].old === null && h.prices[0].new === 12.5 && h.prices[0].source === 'bulk' && h.prices[0].others === 1 && h.prices[0].changeId === t.b.id, h); }
  { const sku = localSql(`select sku from partners.stock_item where id = ${q(fuse)}`); const rows = [{ name: 'Fuse 10A', sku, count: 5, price: 45 }, { name: 'New by list', sku: `NB-${tag}`, count: 1, price: 5 }]; const u = (await need(mgr, 'POST', '/uploads', { shopId: S1, fileName: 'p.csv', fingerprint: sha(tag), rows: 2 })).batchId;
    await need(mgr, 'POST', `/uploads/${u}/rows`, { rows: rows.map((cells, i) => ({ rowNo: i + 1, cells })) }); await need(mgr, 'POST', `/uploads/${u}/check`, {}); await need(mgr, 'POST', `/uploads/${u}/load`, {});
    const h = await need(mgr, 'GET', `/stock/${fuse}/prices`); check('n13: by hand, by bulk and by stock list, newest first', h.prices.map((p) => `${p.source} ${p.old} ${p.new}`).join() === 'upload 41 45,edit 0 41,bulk 40 0' && h.next === null, h);
    const nb = localSql(`select id from partners.stock_item where business_id = ${q(R)} and sku = 'NB-${tag}'`); check('n13: a new part has none', (await need(mgr, 'GET', `/stock/${nb}/prices`)).prices.length === 0); }
  localSql(`insert into partners.price_log (business_id, location_id, stock_item_id, old_jmd, new_jmd, source, created_by) select ${q(R)}, ${q(S1)}, ${q(pads)}, g, g + 1, 'edit', ${q(boss.id)} from generate_series(1, 60) g`);
  { const h = await need(mgr, 'GET', `/stock/${pads}/prices`); const h2 = await need(mgr, 'GET', `/stock/${pads}/prices?before=${h.next}`); check('n13: 50 at a time', h.prices.length === 50 && h2.prices.length === 12 && h2.next === null && !h.prices.some((p) => h2.prices.some((x) => x.id === p.id)), [h.next, h2.prices.length]); }
  // n20: old sales keep their price.
  { const s = await need(clerk, 'POST', '/sales', { shopId: S1, lines: [{ itemId: batt, qty: 1 }] }); await save([it(batt, 17000, 20000)]); const g = await need(clerk, 'GET', `/sales/${s.saleId}`); check('n20: a sale keeps its price', g.total === 17000 && price(batt) === 20000, g); }

  // n16, n17
  for (const [m, p, b] of [['POST', '/prices/parts', { ids: [pads] }], ['GET', '/prices'], ['POST', '/prices', { how: 'typed', percent: null, amount: null, round: null, items: [it(pads, 4500, 1)] }], ['GET', `/prices/${one.b.id}`], ['POST', `/prices/${one.b.id}/undo`, {}], ['GET', `/stock/${pads}/prices`]]) {
    is(`n16: staff: ${m} ${p}`, await http(clerk, m, p, b), 403); is(`n18: a stranger: ${m} ${p}`, await http(stranger, m, p, b), 404); }
  is('n18: another business’s change', await go(stranger, 'GET', `/b/${O.businessId}/prices/${one.b.id}`), 404); is('n18: undo it', await go(stranger, 'POST', `/b/${O.businessId}/prices/${one.b.id}/undo`, {}), 404); is('n18: another business’s history', await go(stranger, 'GET', `/b/${O.businessId}/stock/${pads}/prices`), 404);
  localSql(`update partners.business set status = 'suspended', status_reason = 'x' where id = ${q(R)}`);
  is('n17: suspended: past changes', await http(quick, 'GET', '/prices'), 200); is('n17: suspended: one change', await http(quick, 'GET', `/prices/${one.b.id}`), 200); is('n17: suspended: history', await http(quick, 'GET', `/stock/${pads}/prices`), 200);
  is('n17: suspended: change', await save([it(pads, 4500, 5000)], {}, quick), 423); is('n17: suspended: undo', await http(quick, 'POST', `/prices/${one.b.id}/undo`, {}), 423);
  localSql(`update partners.business set status = 'approved', status_reason = null where id = ${q(R)}`);
  // n9: a shop closed meanwhile.
  { const t = await save([it(far, 90, 95), it(pads, 4500, 4600)], {}, quick); await need(boss, 'POST', '/moves', { kind: 'correction', itemId: far, qty: 0, expected: 5, reason: 'Closing' }); await need(boss, 'POST', `/shops/${S2}/close`, {});
    const has = async (p) => (await need(quick, 'GET', p)).items.some((x) => x.id === far); check('n9: a closed shop’s parts aren’t there to pick', await has('/stock?limit=100') && !(await has('/stock?limit=100&openOnly=1')));
    const r = await save([it(far, 95, 99)], {}, quick); check('n9: its shop closed', r.s === 409 && r.b.gone === 1, r.text); const u = await http(quick, 'POST', `/prices/${t.b.id}/undo`, {}); check('n11: a closed shop’s part is kept', u.b.back === 1 && u.b.kept === 1 && price(far) === 95 && price(pads) === 4500, u.text); }

  // n3, n22: 5,000 and more.
  const raw = (sql) => localSql(`set session_replication_role = replica; ${sql}`);
  raw(`insert into partners.stock_item (business_id, location_id, name, condition, price_jmd, cost_jmd, sku, on_hand, created_by) select ${q(R)}, ${q(S1)}, 'Speed ' || lpad(g::text, 5, '0'), 'new', 100, 50, 'PS-' || g, 0, ${q(boss.id)} from generate_series(1, 5200) g`);
  try {
    let at = performance.now(); const r = await list({ filter: { q: 'speed' } }, quick); const t1 = Math.round(performance.now() - at); check('n3: 5,000 of 5,200 come, and it says so', r.b.ids.length === 5000 && r.b.total === 5200, `${r.b.ids?.length} ${r.b.total}`); const all = (await list({ ids: r.b.ids }, quick)).b.parts; check('n3: then their names and prices', all.length === 5000 && all[0].name === 'Speed 00001');
    at = performance.now(); const s = await save(all.map((p) => it(p.id, p.price, 108)), {}, quick); const t2 = Math.round(performance.now() - at); check('n22: 5,000 prices in under 3 seconds', s.s === 201 && s.b.parts === 5000 && t2 < 3000, `${t2} ms ${s.text.slice(0, 200)}`);
    const seen = new Set(); let after = 0; let pages = 0; while (after !== null && pages < 60) { const g = await http(quick, 'GET', `/prices/${s.b.id}?after=${after}`); g.b.items.forEach((x) => seen.add(x.itemId)); after = g.b.next; pages++; if (pages === 3) after = after === null ? null : 4900; } check('n12: a big change, page by page', seen.size === 400 && after === null, `${seen.size}`);
    at = performance.now(); const u = await http(quick, 'POST', `/prices/${s.b.id}/undo`, {}); const t3 = Math.round(performance.now() - at); check('n22: and put back in under 3 seconds', u.b.back === 5000 && t3 < 3000, `${t3} ms`);
    is('n3: 5,001 at once', await save([...all.map((p) => it(p.id, 100, 108)), it(pads, 4500, 5000)], {}, quick), 422); console.log(`      5,000 prices: list ${t1} ms, save ${t2} ms, undo ${t3} ms`);
  } finally { raw(`delete from partners.price_log where stock_item_id in (select id from partners.stock_item where business_id = ${q(R)} and sku like 'PS-%'); delete from partners.stock_item where business_id = ${q(R)} and sku like 'PS-%'`); }
  localSql(`update partners.business set status = 'closed', closed_at = now() where id = ${q(R)}`); is('n17: closed', await http(quick, 'GET', '/prices'), 423, 'closed');
}

// 10f. Holds (plan §16.14; "h9" is scenario 9 there) ---------------------------------------------------------------------------
{
  const [boss, mgr, clerk, quick, stranger] = await Promise.all(['Hboss', 'Hmgr', 'Hclerk', 'Hquick', 'Hstranger'].map(newPerson));
  const made = async (p, n) => (await go(p, 'POST', '/join', { ...joinBody, business: { ...joinBody.business, name: n } })).b;
  const tag = randomUUID().slice(0, 6); const { businessId: R, shopId: S1 } = await made(boss, `Holds ${tag}`); const O = await made(stranger, `Holds other ${tag}`);
  localSql(`update partners.business set status = 'approved', approved_at = now() where id = ${q(R)}; update partners.business_section set approved_at = now() where is_on and business_id = ${q(R)};
    insert into partners.member (business_id, user_id, role, created_by) values ${[[mgr, 'manager'], [clerk, 'staff'], [quick, 'staff']].map(([p, r]) => `(${q(R)}, ${q(p.id)}, '${r}', ${q(boss.id)})`).join()};`);
  const http = (w, m, p, b, k) => go(w, m, `/b/${R}${p}`, b, k);
  const need = async (...a) => { const r = await http(...a); if (r.s >= 300) throw new Error(`${a[1]} ${a[2]}: ${r.s} ${r.text}`); return r.b; };
  const S2 = (await need(boss, 'POST', '/shops', { name: 'Second', parish: 'Kingston' })).shopId;
  const part = async (name, price, n, o = {}) => (await need(boss, 'POST', '/stock', { shopId: S1, name, price, count: n, ...o })).itemId;
  const day = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Jamaica' }).format(Date.now() + n * 86400000);
  const hold = (itemId, qty = 1, o = {}, w = clerk, k) => http(w, 'POST', '/holds', { itemId, qty, name: 'Andre Brown', phone: '876 555 0142', ...('hours' in o ? {} : { day: day(1) }), ...o }, k);
  const list = async (p = '', w = clerk) => (await need(w, 'GET', `/holds${p}`)).holds; const item = async (id) => need(clerk, 'GET', `/stock/${id}`);
  const sell = (lines, w = clerk, k) => http(w, 'POST', '/sales', { shopId: S1, lines }, k); const total = async (r) => (await need(clerk, 'GET', `/sales/${r.b.saleId}`)).total;

  // h1: the worked example.
  const pads = await part('Front brake pads', 4500, 3, { brand: 'Toyota', lowStockAt: 1 });
  const k1 = randomUUID(); const a = await hold(pads, 2, {}, clerk, k1); check('h1: 2 of 3 held; the count stays', a.s === 201 && a.b.onHand === 3 && a.b.held === 2 && a.b.holdId, a.text); check('h20: the answer has no customer', !/Andre|555.?0142/.test(a.text), a.text);
  check('h21: the answer again', (await hold(pads, 2, {}, clerk, k1)).b.holdId === a.b.holdId && (await list()).length === 1); is('h21: the same key with another body', await hold(pads, 1, {}, clerk, k1), 409, 'request_changed');
  { const [h] = await list(); check('h1: what a hold has', h.name === 'Front brake pads' && h.brand === 'Toyota' && h.qty === 2 && h.price === 4500 && h.customer === 'Andre Brown' && h.phone === '876 555 0142' && !h.ranOut && h.onHand === 3 && h.held === 2 && h.who && !('cost' in h), h);
    check('h2: until the end of tomorrow in Jamaica', new Date(h.until).toISOString() === `${day(2)}T05:00:00.000Z`, h.until); }
  check('h1: stock, the part and Home know', (await item(pads)).held === 2 && (await need(clerk, 'GET', `/stock?shop=${S1}`)).items[0].held === 2); { const m = await need(clerk, 'GET', `/home?shop=${S1}`); check('h1: Home', m.holds.held === 1 && m.holds.missing === 0 && m.holds.ranOut === 0 && m.low === 0, m); }
  { const r = await sell([{ itemId: pads, qty: 2 }]); check('h5: held parts can’t be sold to someone else', r.s === 409 && r.b.code === 'below_zero' && r.b.message === '1 free to sell. 2 held for customers.' && r.b.lines[0].free === 1, r.text); }
  await need(boss, 'PATCH', `/stock/${pads}`, { price: 4860 });
  { const r = await sell([{ itemId: pads, qty: 2, holdId: a.b.holdId }]); check('h6: sold from the hold at the price kept', r.s === 201 && r.b.items[0].onHand === 1 && r.b.items[0].held === 0 && (await total(r)) === 9000, r.text); check('h1: gone from Holds', (await list()).length === 0);
    const all = localSql(`select count(*) from partners.hold h where h.business_id = ${q(R)} and (customer_name is not null or customer_phone is not null)`); const kept = localSql(`select count(*) from partners.request_log where result::text like '%Andre%' or request_key like '%Andre%'`); check('h20: the customer is nowhere', all === '0' && kept === '0', [all, kept]);
    is('h10: sold again', await sell([{ itemId: pads, qty: 1, holdId: a.b.holdId }]), 409, 'hold_ended'); is('h10: change it', await http(clerk, 'PATCH', `/holds/${a.b.holdId}`, { qty: 1 }), 409, 'hold_ended'); is('h10: let it go', await http(clerk, 'DELETE', `/holds/${a.b.holdId}`), 409, 'hold_ended');
    const v = await http(mgr, 'POST', `/sales/${r.b.saleId}/undo`, { reason: 'Mistake' }); check('h17: undoing the sale: free, and no hold', v.s < 300 && (await item(pads)).onHand === 3 && (await item(pads)).held === 0 && (await list()).length === 0, v.text); }

  // h2, h3, h4: what's allowed.
  const plug = await part('Spark plug', 850, 10);
  for (const [n, o] of [['yesterday', { day: day(-1) }], ['31 days', { day: day(31) }], ['no such day', { day: '2026-02-30' }], ['both', { day: day(1), hours: 2 }], ['no hours', { hours: 0 }], ['no name', { name: '' }], ['spaces', { name: '   ' }], ['81 letters', { name: 'x'.repeat(81) }], ['a bad phone', { phone: 'call me' }], ['no parts', { qty: 0 }], ['a price', { price: 5 }]]) is(`h2, h3: ${n}`, await hold(plug, 1, o), 422);
  is('h2: no end', await http(clerk, 'POST', '/holds', { itemId: plug, qty: 1, name: 'A', phone: null }), 422);
  const made2 = {}; for (const [n, o] of [['2 hours', { hours: 2 }], ['today', { day: day(0) }], ['30 days', { day: day(30) }], ['no phone', { phone: null }], ['80 letters', { name: 'é'.repeat(80) }]]) { const r = await hold(plug, 1, o); made2[n] = r.b?.holdId; check(`h2, h3: ${n} is fine`, r.s === 201, r.text); }
  { const l = await list(`?item=${plug}`); const two = l.find((h) => h.id === made2['2 hours']); check('h2: 2 hours', Math.abs(new Date(two.until) - Date.now() - 7200000) < 60000, two.until); check('h1: the soonest to end first', l.every((h, i) => !i || l[i - 1].until <= h.until), l.map((h) => h.until)); }
  { const r = await hold(plug, 6); check('h4: more than are free', r.s === 409 && r.b.code === 'not_free' && r.b.free === 5 && r.b.message === 'Only 5 free to hold.', r.text); const all = await hold(plug, 5); check('h4: all of them', all.s === 201); const none = await hold(plug, 1); check('h4: none left', none.b.message === 'None are free to hold.', none.text);
    // h9, h10
    const id = all.b.holdId; check('h9: smaller', (await http(clerk, 'PATCH', `/holds/${id}`, { qty: 3 })).b.held === 8 && (await list()).find((h) => h.id === id).phone === '876 555 0142'); check('h9: bigger, up to what’s free', (await http(clerk, 'PATCH', `/holds/${id}`, { qty: 5 })).s === 200); is('h9: too big', await http(clerk, 'PATCH', `/holds/${id}`, { qty: 6 }), 409, 'not_free');
    const was = (await list()).find((h) => h.id === id); await need(clerk, 'PATCH', `/holds/${id}`, { name: 'Simone Grant', phone: null }); const now = (await list()).find((h) => h.id === id); check('h9: name and phone; the rest stays', now.customer === 'Simone Grant' && now.phone === null && now.until === was.until && now.qty === 5, now);
    await need(clerk, 'PATCH', `/holds/${id}`, { day: day(3) }); check('h9: the end', (await list()).find((h) => h.id === id).until > was.until); is('h9: nothing to change', await http(clerk, 'PATCH', `/holds/${id}`, {}), 422);
    const kd = randomUUID(); const g = await http(mgr, 'DELETE', `/holds/${id}`, undefined, kd); check('h10: let go: free again', g.s === 200 && g.b.held === 5, g.text); check('h21: let go, the answer again', (await http(mgr, 'DELETE', `/holds/${id}`, undefined, kd)).s === 200); is('h10: twice', await http(clerk, 'DELETE', `/holds/${id}`), 409, 'hold_ended'); }

  // h6, h7: fewer, more, two holds, held and free together.
  const batt = await part('Car battery', 17000, 5); const h1 = (await hold(batt, 2)).b.holdId; const h2 = (await hold(batt, 1, { name: 'Kerry-Ann Hall' })).b.holdId;
  is('h6: more than its own and the free ones', await sell([{ itemId: batt, qty: 5, holdId: h1 }]), 409, 'below_zero'); { const r = await sell([{ itemId: batt, qty: 1, holdId: h1 }]); check('h6: fewer: the rest are free', r.b.items[0].onHand === 4 && r.b.items[0].held === 1, r.text); }
  { const r = await sell([{ itemId: batt, qty: 3, holdId: h2, price: 16000 }, { itemId: pads, qty: 1 }]); check('h6, h7: more, another price, and a free part in one sale', r.s === 201 && r.b.items.find((x) => x.itemId === batt).onHand === 1 && (await total(r)) === 52860, r.text); }
  { const h = (await hold(plug, 1)).b.holdId; is('h7: a hold of another part', await sell([{ itemId: batt, qty: 1, holdId: h }]), 409, 'hold_ended'); const r = await sell([{ itemId: plug, qty: 1, holdId: h }, { itemId: batt, qty: 9 }]); check('h7: all or nothing', r.s === 409 && (await list()).some((x) => x.id === h)); await need(clerk, 'DELETE', `/holds/${h}`); }

  // h8: ran out.
  const oilN = await part('Engine oil', 6200, 2); const ro = (await hold(oilN, 2)).b.holdId; const back = (h, hours) => localSql(`update partners.hold set until = now() - interval '${hours} hours' where id = ${q(h)}`);
  back(ro, 1); { const [h] = await list(`?item=${oilN}`); check('h8: ran out: shown so, and free', h.ranOut && h.held === 0 && (await item(oilN)).held === 0 && (await need(clerk, 'GET', '/home')).holds.ranOut === 1, h); }
  check('h8: change the name of one that ran out', (await http(clerk, 'PATCH', `/holds/${ro}`, { name: 'Paul Reid' })).s === 200); { const r = await http(clerk, 'PATCH', `/holds/${ro}`, { hours: 2 }); check('h8: hold again', r.s === 200 && r.b.held === 2, r.text); } back(ro, 1);
  { const other = (await hold(oilN, 1)).b.holdId; is('h8: hold again when one is taken', await http(clerk, 'PATCH', `/holds/${ro}`, { hours: 2 }), 409, 'not_free'); is('h8: sell it when one is taken', await sell([{ itemId: oilN, qty: 2, holdId: ro }]), 409, 'below_zero'); await need(clerk, 'DELETE', `/holds/${other}`); const r = await sell([{ itemId: oilN, qty: 1, holdId: ro }]); check('h8: sell one that ran out', r.s === 201 && (await list(`?item=${oilN}`)).length === 0, r.text); }
  { const h = (await hold(oilN, 1)).b.holdId; back(h, 25); check('h8: gone after a day', !(await list()).some((x) => x.id === h)); is('h8: and can’t be held again', await http(clerk, 'PATCH', `/holds/${h}`, { hours: 2 }), 409, 'hold_ended'); localSql('select partners.clean_up()'); check('h20: the tidy-up erases it', localSql(`select status || coalesce(customer_name, '') || coalesce(customer_phone, '') from partners.hold where id = ${q(h)}`) === 'ran_out'); }

  // h11, h12, h16, h24.
  const belt = await part('Timing belt kit', 9800, 4, { lowStockAt: 3 }); const b1 = (await hold(belt, 2)).b.holdId; const b2 = (await hold(belt, 1)).b.holdId;
  check('h24: low stock goes by the count', (await item(belt)).onHand === 4 && (await need(mgr, 'GET', `/reorder?shop=${S1}`).catch(() => null)) !== undefined && !(await need(clerk, 'GET', `/stock?shop=${S1}&low=1`)).items.some((x) => x.id === belt));
  is('h11: held parts can’t go to another shop', await http(mgr, 'POST', '/transfers', { itemId: belt, toShopId: S2, qty: 2 }), 409, 'held'); { const r = await http(mgr, 'POST', '/transfers', { itemId: belt, toShopId: S2, qty: 1 }); check('h11: the free one can', r.s < 300, r.text); }
  { const z = await part('Gone', 10, 1); const zh = (await hold(z, 1)).b.holdId; await need(mgr, 'POST', '/moves', { kind: 'correction', itemId: z, qty: 0, expected: 1, reason: 'Lost' }); is('h16: archive with a hold', await http(mgr, 'POST', `/stock/${z}/archive`, {}), 409, 'has_holds'); await need(clerk, 'DELETE', `/holds/${zh}`); is('h16: archive once it is let go', await http(mgr, 'POST', `/stock/${z}/archive`, {}), 200); }
  { const r = await http(mgr, 'POST', '/moves', { kind: 'correction', itemId: belt, qty: 2, expected: 3, reason: 'Lost' }); check('h12: a count below what’s held is saved', r.s < 300 && r.b.onHand === 2 && r.b.held === 3, r.text); const m = await need(clerk, 'GET', '/home'); check('h12: Home says how many are short', m.holds.missing === 2, m.holds); check('h12: Holds has both numbers', (await list(`?item=${belt}`)).every((h) => h.onHand === 2 && h.held === 3));
    is('h12: none is free then', await sell([{ itemId: belt, qty: 1 }]), 409, 'below_zero'); is('h12: nor to hold', await hold(belt, 1), 409, 'not_free'); check('h12: a short hold can still get a new end', (await http(clerk, 'PATCH', `/holds/${b2}`, { day: day(5) })).s === 200);
    const s = await sell([{ itemId: belt, qty: 2, holdId: b1 }]); check('h12: one of the two is sold', s.s === 201 && s.b.items[0].onHand === 0 && s.b.items[0].held === 1, s.text); is('h12: the other waits', await sell([{ itemId: belt, qty: 1, holdId: b2 }]), 409, 'below_zero'); await need(clerk, 'DELETE', `/holds/${b2}`); }

  // h15, h18, h19.
  const far = (await need(boss, 'POST', '/stock', { shopId: S2, name: 'Far away part', price: 100, count: 5 })).itemId; const fh = (await hold(far, 1)).b.holdId;
  check('h15: one shop or all', (await list(`?shop=${S1}`)).every((h) => h.shopId === S1) && (await list(`?shop=${S2}`)).map((h) => h.id).join() === fh && (await list()).some((h) => h.id === fh));
  for (const [m, p, b] of [['GET', '/holds'], ['POST', '/holds', { itemId: far, qty: 1, name: 'A', phone: null, hours: 2 }], ['PATCH', `/holds/${fh}`, { qty: 1 }], ['DELETE', `/holds/${fh}`]]) { is(`h19: a stranger: ${m}`, await http(stranger, m, p, b), 404); is(`h19: not signed in: ${m}`, await http(outside, m, p, b), 401); is(`h19: Roam: ${m}`, await http(roam, m, p, b), 404); }
  const inO = (m, p, b) => go(stranger, m, `/b/${O.businessId}${p}`, b); is('h19: hold another business’s part', await inO('POST', '/holds', { itemId: far, qty: 1, name: 'A', phone: null, hours: 2 }), 404); is('h19: change its hold', await inO('PATCH', `/holds/${fh}`, { qty: 1 }), 404); is('h19: let it go', await inO('DELETE', `/holds/${fh}`), 404); check('h19: its list is its own', (await inO('GET', `/holds?item=${far}`)).b.holds.length === 0);
  { const texts = []; for (const p of ['/moves', '/sales', '/stock', '/home']) texts.push((await http(mgr, 'GET', p)).text); for (const p of [`/admin/businesses/${R}`, '/admin/stock?q=far', '/admin/log']) texts.push((await go(roam, 'GET', p)).text); check('h20: no customer in moves, sales, stock or Roam’s pages', texts.every((t) => t && !/Andre|Kerry|555 0142/.test(t))); }
  localSql(`update partners.business set status = 'suspended', status_reason = 'x' where id = ${q(R)}`); is('h18: suspended: look', await http(clerk, 'GET', '/holds'), 200); is('h18: suspended: hold', await hold(far), 423); is('h18: suspended: change', await http(clerk, 'PATCH', `/holds/${fh}`, { qty: 2 }), 423); is('h18: suspended: let go', await http(clerk, 'DELETE', `/holds/${fh}`), 423);
  localSql(`update partners.business set status = 'approved', status_reason = null where id = ${q(R)}`);

  // h25: 500 at once, and a big stock.
  const raw = (sql) => localSql(`set session_replication_role = replica; ${sql}`);
  raw(`insert into partners.stock_item (business_id, location_id, name, condition, price_jmd, sku, on_hand, created_by) select ${q(R)}, ${q(S1)}, 'Speed ' || lpad(g::text, 5, '0'), 'new', 100, 'HS-' || g, 5, ${q(boss.id)} from generate_series(1, 10000) g;
    insert into partners.hold (business_id, location_id, stock_item_id, qty, customer_name, until, created_by) select ${q(R)}, ${q(S1)}, i.id, 1, 'Speed Customer', now() + interval '1 day', ${q(boss.id)} from (select id from partners.stock_item where business_id = ${q(R)} and sku like 'HS-%' order by sku limit 499) i`);
  try {
    is('h25: 501 holds', await hold(far, 1, {}, quick), 409, 'too_many_holds'); let at = performance.now(); const l = await list('', quick); const t1 = Math.round(performance.now() - at); check('h25: all 500 come at once, quickly', l.length >= 500 && t1 < 1500, `${l.length} ${t1} ms`);
    at = performance.now(); await need(quick, 'GET', `/stock?shop=${S1}&limit=100`); const t2 = Math.round(performance.now() - at); at = performance.now(); await need(quick, 'GET', `/home?shop=${S1}`); const t3 = Math.round(performance.now() - at); check('h25: Stock and Home stay quick with 10,000 parts', t2 < 1000 && t3 < 1000, `${t2} ${t3} ms`); console.log(`      500 holds ${t1} ms, stock ${t2} ms, home ${t3} ms`);
  } finally { raw(`delete from partners.hold where customer_name = 'Speed Customer'; delete from partners.stock_item where business_id = ${q(R)} and sku like 'HS-%'`); }
  localSql(`update partners.business set status = 'closed', closed_at = now() where id = ${q(R)}`); is('h18: closed', await http(quick, 'GET', '/holds'), 423, 'closed'); localSql('select partners.clean_up()'); check('h20: a closed business’s customers are erased', localSql(`select count(*) from partners.hold where business_id = ${q(R)} and customer_name is not null`) === '0');
}

// 10g. Photos (plan §16.16; "f9" is scenario 9 there) ---------------------------------------------------------------------------
{
  const [boss, mgr, clerk, quick, stranger] = await Promise.all(['Fboss', 'Fmgr', 'Fclerk', 'Fquick', 'Fstranger'].map(newPerson));
  const made = async (p, n) => (await go(p, 'POST', '/join', { ...joinBody, business: { ...joinBody.business, name: n } })).b;
  const tag = randomUUID().slice(0, 6); const { businessId: R, shopId: S1 } = await made(boss, `Photos ${tag}`); const O = await made(stranger, `Photos other ${tag}`);
  localSql(`update partners.business set status = 'approved', approved_at = now() where id = ${q(R)}; update partners.business_section set approved_at = now() where is_on and business_id = ${q(R)};
    insert into partners.member (business_id, user_id, role, created_by) values ${[[mgr, 'manager'], [clerk, 'staff'], [quick, 'manager']].map(([p, r]) => `(${q(R)}, ${q(p.id)}, '${r}', ${q(boss.id)})`).join()};`);
  const http = (w, m, p, b, k) => go(w, m, `/b/${R}${p}`, b, k);
  const need = async (...a) => { const r = await http(...a); if (r.s >= 300) throw new Error(`${a[1]} ${a[2]}: ${r.s} ${r.text}`); return r.b; };
  const S2 = (await need(boss, 'POST', '/shops', { name: 'Second', parish: 'Kingston' })).shopId;
  const part = async (name, n = 3, o = {}) => (await need(boss, 'POST', '/stock', { shopId: S1, name, price: 4500, count: n, ...o })).itemId;
  const FILES = `http://127.0.0.1:${SLOT.filesPort}`; const file = async (k) => { const r = await fetch(`${FILES}/roam-public/${k}`); return r.ok ? Buffer.from(await r.arrayBuffer()) : null; }; const fail = (on, w) => fetch(`${FILES}/${on ? 'fail' : 'ok'}`, { method: 'POST', body: w });
  const pic = (w, h, colour = '#c84', type = 'webp') => sharp({ create: { width: w, height: h, channels: 3, background: colour } })[type]().toBuffer();
  const pack = (big, small) => { const l = Buffer.alloc(4); l.writeUInt32BE(big.length); return Buffer.concat([l, big, small]); };
  const post = async (w, item, bytes, k = randomUUID(), biz = R, type = 'application/octet-stream') => { const r = await fetch(`${API}/b/${biz}/stock/${item}/photos`, { method: 'POST', headers: { apikey: ANON, ...(w ? { Authorization: `Bearer ${w.token}` } : {}), 'Content-Type': type, 'Idempotency-Key': k }, body: bytes }); const text = await r.text(); let b = null; try { b = JSON.parse(text); } catch { /* not JSON */ } return { s: r.status, b, text, h: r.headers }; };
  const small = await pic(320, 320); const good = async (colour = '#c84') => pack(await pic(1600, 1200, colour), small); const seen = async (id, w = clerk) => need(w, 'GET', `/stock/${id}`); const row = async (id, p = '') => (await need(clerk, 'GET', `/stock?shop=${S1}${p}`)).items.find((i) => i.id === id);

  // f1, f5, f6, f12: add, repeat, make main, delete.
  const pads = await part('Front brake pads'); check('f8: none: no picture', (await seen(pads)).photo === null && (await seen(pads)).photos.length === 0 && (await row(pads)).photo === null);
  const k1 = randomUUID(); const one = await good(); const a = await post(mgr, pads, one, k1); check('f1: on the part', a.s === 201 && a.b.photos.length === 1 && a.b.photos[0].width === 1600 && a.b.photos[0].height === 1200, a.text);
  { const p = a.b.photos[0]; check('f1: both files stored as sent', Buffer.compare(await file(p.key), one.subarray(4, one.length - small.length)) === 0 && Buffer.compare(await file(p.small), small) === 0); check('f1: in Stock too', (await row(pads)).photo.key === p.small && (await row(pads)).photo.example === false); check('f23: names, not addresses', !/https?:/.test(a.text) && p.key === `partner-parts/${R}/${p.id}.webp`, a.text); }
  { const again = await post(mgr, pads, one, k1); check('f12: the same request again: one photo', again.s === 201 && again.b.photos.length === 1, again.text); is('f12: the same key, another picture', await post(mgr, pads, await good('#111'), k1), 409, 'request_key_reused'); }
  const two = (await post(boss, pads, await good('#222'))).b.photos; const [P1, P2] = two.map((p) => p.id); const order = (ids, w = mgr, k) => http(w, 'PATCH', `/stock/${pads}/photos`, { order: ids }, k);
  { const r = await order([P2, P1]); check('f5: make main: lists change', r.s === 200 && r.b.photos[0].id === P2 && (await row(pads)).photo.key.includes(P2), r.text); }
  is('f5: a short list', await order([P1]), 409, 'photos_changed'); is('f5: an empty list', await order([]), 422); is('f5: five', await order([P1, P2, P1, P2, P1]), 422); is('f5: extra fields', await http(mgr, 'PATCH', `/stock/${pads}/photos`, { order: [P1, P2], x: 1 }), 422);
  for (const c of ['#333', '#444']) await post(mgr, pads, await good(c)); is('f3: a 5th', await post(mgr, pads, await good('#555')), 409, 'too_many_photos');
  const kd = randomUUID(); const d = await http(mgr, 'DELETE', `/stock/${pads}/photos/${P2}`, undefined, kd); check('f6: delete the main one: the next is main', d.s === 200 && d.b.photos.length === 3 && d.b.photos[0].id === P1, d.text); check('f12: delete, the same request again', (await http(mgr, 'DELETE', `/stock/${pads}/photos/${P2}`, undefined, kd)).b.photos.length === 3); is('f6: delete it twice', await http(mgr, 'DELETE', `/stock/${pads}/photos/${P2}`), 409, 'photos_changed');

  // f9, f10: what's inside the file counts.
  const bad = await part('Bad files'); const raw = (b, s = small) => post(mgr, bad, pack(b, s)); const jpg = await pic(400, 300, '#c84', 'jpeg'); const exif = { IFD0: { Make: 'PhoneMaker' }, IFD3: { GPSLatitude: '18/1 0/1 0/1', GPSLatitudeRef: 'N' } };
  const noted = await Promise.all(['jpeg', 'png', 'webp'].map((t) => sharp({ create: { width: 400, height: 300, channels: 3, background: '#c84' } }).withExif(exif)[t]().toBuffer()));
  for (const [i, t] of ['JPG', 'PNG', 'WebP'].entries()) is(`f10: a ${t} that says where it was taken`, await raw(noted[i]), 422, 'photo_has_notes'); is('f10: the small one too', await raw(await pic(400, 300), await sharp({ create: { width: 90, height: 90, channels: 3, background: '#c84' } }).withExif(exif).jpeg().toBuffer()), 422, 'photo_has_notes'); is('f10: notes after the end', await raw(Buffer.concat([await pic(400, 300, '#c84', 'png'), Buffer.from('Kingston')])), 422);
  is('f9: words', await raw(Buffer.from('this is not a picture at all, sorry')), 422, 'not_a_picture'); is('f9: an SVG', await raw(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>')), 422, 'not_a_picture'); is('f9: a GIF', await raw(await pic(40, 30, '#c84', 'gif')), 422, 'not_a_picture'); is('f9: HEIC', await raw(Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic0000mif1heic')])), 422, 'not_a_picture');
  is('f9: cut short', await raw(jpg.subarray(0, 200)), 422, 'not_a_picture'); is('f9: empty', await post(mgr, bad, Buffer.alloc(0)), 422, 'not_a_picture'); is('f9: no small one', await post(mgr, bad, pack(jpg, Buffer.alloc(0))), 422, 'not_a_picture'); is('f9: a wrong length', await post(mgr, bad, Buffer.concat([Buffer.from([255, 255, 255, 255]), jpg])), 422, 'not_a_picture');
  is('f9: 1,601 px', await raw(await pic(1601, 10)), 413, 'photo_too_big'); is('f9: a small one of 321 px', await raw(jpg, await pic(321, 321)), 413, 'photo_too_big'); { const noise = await sharp({ create: { width: 1350, height: 1350, channels: 3, background: '#000', noise: { type: 'gaussian', mean: 128, sigma: 60 } } }).jpeg({ quality: 95 }).toBuffer(); check('(a big one to try)', noise.length > 1.5 * 1024 * 1024 && noise.length < 2 * 1024 * 1024, String(noise.length)); is('f9: over 1.5 MB', await raw(noise), 413, 'photo_too_big'); }
  { const r = await post(mgr, bad, Buffer.alloc(2.2 * 1024 * 1024)); check('f9: over 2 MB: refused without reading it (the gateway may word it its own way)', r.s === 413 || r.s === 502, `${r.s} ${r.text}`); } is('f9: nothing of it stayed', { s: (await seen(bad)).photos.length, text: '' }, 0); check('f9: nor a row', localSql(`select count(*) from partners.photo p where p.business_id = ${q(R)} and p.stored_at is null`) === '0'); check('f9: JPG and PNG are fine', (await raw(jpg)).s === 201 && (await raw(await pic(300, 400, '#c84', 'png'))).s === 201);

  // f13, f12: storage down.
  const down = await part('Storage down'); const kf = randomUUID(); const pd = await good('#777'); await fail(true, R); try { is('f13: storage down', await post(mgr, down, pd, kf), 503, 'photos_down'); check('f13: nothing half-done', (await seen(down)).photos.length === 0); check('f13: the rest works', (await http(clerk, 'GET', '/stock')).s === 200); } finally { await fail(false, R); }
  { const r = await post(mgr, down, pd, kf); check('f12: Try again: one photo', r.s === 201 && r.b.photos.length === 1 && !!(await file(r.b.photos[0].key)), r.text); }

  // f7: Roam's picture.
  const [g, pm] = [randomUUID(), randomUUID()]; localSql(`insert into public.part_interchange_group (id, code, label, fit_scope) values (${q(g)}, ${q(`PHC-${tag}`)}, 'Photo check', 'chassis'); insert into public.part_master (id, category_id, name, oem_part_number, manufacturer, evidence_url, catalog_decision, interchange_group_id) select ${q(pm)}, category_id, 'Photo check', ${q(`PHC-${tag}`)}, 'Chk', 'https://example.test/x', 'confirmed', ${q(g)} from public.part_master limit 1; insert into public.part_picture (interchange_group_id, manufacturer, part_number, part_name, status, r2_key, made_at) values (${q(g)}, 'Chk', 'P', 'P', 'ready', 'part-pictures/check-${tag}.webp', now());`);
  try {
    const l = await part('Linked part', 2, { partMasterId: pm }); const ex = await seen(l); check('f7: Roam’s picture, marked', ex.photo.example === true && ex.photo.key === `part-pictures/check-${tag}.webp` && ex.photos.length === 0 && (await row(l)).photo.example === true, ex); check('f17: still has no photo', !!(await row(l, '&noPhoto=1')));
    const p = (await post(mgr, l, await good('#888'))).b.photos[0]; check('f7: a real one replaces it', (await seen(l)).photo.key === p.small && !(await row(l, '&noPhoto=1'))); await need(mgr, 'DELETE', `/stock/${l}/photos/${p.id}`); check('f7: and it comes back', (await seen(l)).photo.example === true);
    localSql(`update public.part_picture set status = 'hidden' where interchange_group_id = ${q(g)}`); check('f7: a hidden one never shows', (await seen(l)).photo === null);
  } finally { localSql(`update partners.stock_item set part_master_id = null where part_master_id = ${q(pm)}; delete from public.part_picture where interchange_group_id = ${q(g)}; delete from public.part_master where id = ${q(pm)}; delete from public.part_interchange_group where id = ${q(g)}`); }

  // f17: the filter, in Stock and in Change prices.
  { const all = (await need(clerk, 'GET', '/stock?noPhoto=1&limit=100')).items; const want = localSql(`select count(*) from partners.stock_item i where i.business_id = ${q(R)} and not exists (select 1 from partners.item_photo ip where ip.stock_item_id = i.id)`); check('f17: only those without', all.every((i) => !i.photo || i.photo.example) && String(all.length) === want && all.length > 0, `${all.length} ${want}`); const pr = await need(mgr, 'POST', '/prices/parts', { filter: { noPhoto: true } }); check('f17: the same ones in Change prices', String(pr.total) === want && pr.ids.slice().sort().join() === all.map((i) => i.id).sort().join(), pr); check('f17: with another filter', (await need(clerk, 'GET', '/stock?noPhoto=1&out=1')).items.length === 0); is('f17: a wrong value', await http(clerk, 'GET', '/stock?noPhoto=yes'), 422); }

  // f18: counts and holds.
  { const c = (await need(mgr, 'POST', '/counts', { shopId: S1 })).countId; const it = (await need(clerk, 'GET', `/counts/${c}/parts`)).items.find((i) => i.itemId === pads); check('f18: Shelf count: the picture, not the count', it.photo.key.includes(P1) && !('onHand' in it), it); await need(mgr, 'DELETE', `/counts/${c}`).catch(() => null); await need(clerk, 'POST', '/holds', { itemId: pads, qty: 1, name: 'A', phone: null, hours: 2 }); check('f18: Holds', (await need(clerk, 'GET', '/holds')).holds[0].photo.key.includes(P1)); }

  // f15: moving to another shop.
  { const m = await need(mgr, 'POST', '/transfers', { itemId: pads, toShopId: S2, qty: 1 }); const there = m.to.itemId; check('f15: the same photos there', (await seen(there)).photos.map((p) => p.id).join() === (await seen(pads)).photos.map((p) => p.id).join()); await need(mgr, 'DELETE', `/stock/${there}/photos/${P1}`); check('f15: deleting it there keeps it here', (await seen(pads)).photos.length === 3 && (await seen(there)).photos.length === 2 && !!(await file(`partner-parts/${R}/${P1}.webp`))); }

  // f16: archived.
  { const z = await part('Old part', 0); await post(mgr, z, await good('#999')); await need(mgr, 'POST', `/stock/${z}/archive`, {}); const p = (await seen(z)).photos; check('f16: archived: they stay', p.length === 1); is('f16: no new ones', await post(mgr, z, one), 409); is('f16: no deleting', await http(mgr, 'DELETE', `/stock/${z}/photos/${p[0].id}`), 409); }

  // f19, f20: who.
  const mine = `/stock/${pads}/photos`; is('f19: staff add', await post(clerk, pads, one), 403); is('f19: staff order', await order([P1], clerk), 403); is('f19: staff delete', await http(clerk, 'DELETE', `${mine}/${P1}`), 403); check('f19: staff look', (await seen(pads, clerk)).photos.length === 3);
  is('f20: a stranger adds', await post(stranger, pads, one), 404); is('f20: a stranger deletes', await http(stranger, 'DELETE', `${mine}/${P1}`), 404); is('f20: another business’s part', await post(stranger, pads, one, randomUUID(), O.businessId), 404); is('f20: another business’s photo', await go(stranger, 'DELETE', `/b/${O.businessId}${mine}/${P1}`), 404); is('f20: a photo of another part', await http(mgr, 'DELETE', `/stock/${down}/photos/${P1}`), 409, 'photos_changed'); is('f20: not signed in', await post(null, pads, one), 401);
  localSql(`update partners.business set status = 'suspended', status_reason = 'x' where id = ${q(R)}`); is('f19: suspended: look', await http(clerk, 'GET', `/stock/${pads}`), 200); is('f19: suspended: add', await post(mgr, pads, one), 423); is('f19: suspended: delete', await http(mgr, 'DELETE', `${mine}/${P1}`), 423); localSql(`update partners.business set status = 'approved', status_reason = null where id = ${q(R)}`);

  // f22: more than 60 in 10 minutes.
  { const tiny = pack(await pic(9, 9), await pic(9, 9)); localSql(`delete from partners.rate_count where key like 'photo:${quick.id}%'`); let last; for (let i = 0; i < 61; i++) { last = await post(quick, bad, tiny.subarray(0, 20)); if (last.s === 429) { check('f22: after 60', i === 60, String(i)); break; } } check('f22: too many, and when to try again', last.s === 429 && Number(last.h.get('retry-after')) > 0, `${last.s} ${last.text}`); }

  // f21, done 1: the night clean-up.
  const timer = async (secret) => { const r = await fetch(`${API}/jobs/photo-clean-up`, { method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json', ...(secret ? { 'X-Fleet-Cron-Secret': secret } : {}) }, body: '{}' }); return { s: r.status, b: await r.json(), text: '' }; };
  is('f21: not the timer', await timer(''), 403); is('f21: a wrong secret', await timer('nope-nope-nope'), 403);
  { const secret = keyOf('FLEET_CRON_SECRET'); check('(the timer secret is set)', !!secret); const done1 = await part('Done test'); const ps = []; for (const c of ['#0a0', '#0b0']) ps.push((await post(mgr, done1, await good(c))).b.photos.at(-1)); for (const p of ps) await need(mgr, 'DELETE', `/stock/${done1}/photos/${p.id}`); const keys = ps.flatMap((p) => [p.key, p.small]); check('done 1: the icon is back, the files still there', (await seen(done1)).photo === null && (await Promise.all(keys.map(file))).every(Boolean));
    await timer(secret); check('f21: not on the first day', (await Promise.all(keys.map(file))).every(Boolean)); localSql(`update partners.photo set created_at = now() - interval '25 hours', clean_tried_at = null where business_id = ${q(R)}`); await fail(true, ps[0].id); let r; try { r = await timer(secret); } finally { await fail(false, ps[0].id); } check('f21: one failed, the others went', r.b.failed === 1 && r.b.deleted >= 2 && !(await file(ps[1].key)) && !!(await file(ps[0].key)), r.b); check('f21: the used ones stay', !!(await file(`partner-parts/${R}/${P1}.webp`)) && (await seen(pads)).photos.length === 3);
    localSql(`update partners.photo set clean_tried_at = now() - interval '23 hours' where id = ${q(ps[0].id)}`); await timer(secret); check('done 1: the storage holds none of the 4 files', (await Promise.all(keys.map(file))).every((x) => x === null)); check('f21: and no row', localSql(`select count(*) from partners.photo where id in (${ps.map((p) => q(p.id))})`) === '0'); }

  // f24: a big stock.
  const rawSql = (sql) => localSql(`set session_replication_role = replica; ${sql}`);
  rawSql(`insert into partners.stock_item (business_id, location_id, name, condition, price_jmd, sku, on_hand, created_by) select ${q(R)}, ${q(S1)}, 'Speed ' || lpad(g::text, 5, '0'), 'new', 100, 'FS-' || g, 5, ${q(boss.id)} from generate_series(1, 10000) g;
    insert into partners.photo (id, business_id, big_key, small_key, width, height, bytes, request_key, request_print, created_by, stored_at) select i.id, ${q(R)}, 'partner-parts/' || ${q(R)} || '/' || i.id || '.webp', 'partner-parts/' || ${q(R)} || '/' || i.id || '-s.webp', 10, 10, 10, i.id::text, 'x', ${q(boss.id)}, now() from partners.stock_item i where i.business_id = ${q(R)} and i.sku like 'FS-%' and i.sku not like '%7';
    insert into partners.item_photo (stock_item_id, photo_id, business_id, place) select p.id, p.id, p.business_id, 1 from partners.photo p where p.business_id = ${q(R)} and p.request_print = 'x'; analyze partners.item_photo; analyze partners.photo;`);
  try { const time = async (p) => { const t = []; for (let i = 0; i < 3; i++) { const at = performance.now(); await need(quick, 'GET', p); t.push(Math.round(performance.now() - at)); } return Math.min(...t); }; const t1 = await time(`/stock?shop=${S1}&limit=100`); const t2 = await time(`/stock?shop=${S1}&limit=100&noPhoto=1`); check('f24: 10,000 parts with photos in under half a second', t1 < 500 && t2 < 500, `${t1} ${t2} ms`); console.log(`      10,000 parts with photos: stock ${t1} ms, no photo ${t2} ms`); }
  finally { rawSql(`delete from partners.item_photo where photo_id in (select id from partners.photo where business_id = ${q(R)} and request_print = 'x'); delete from partners.photo where business_id = ${q(R)} and request_print = 'x'; delete from partners.stock_item where business_id = ${q(R)} and sku like 'FS-%'`); }
  localSql(`update partners.business set status = 'closed', closed_at = now() where id = ${q(R)}`); is('f19: closed', await post(boss, pads, one), 423, 'closed');
}

// 10h. Ask Roam (plan §16.18; "k9" is scenario 9 there) ------------------------------------------------------------------------
{
  const [boss, mgr, clerk, stranger] = await Promise.all(['Kboss', 'Kmgr', 'Kclerk', 'Kstranger'].map(newPerson)); const tag = randomUUID().slice(0, 6).toUpperCase();
  const made = async (p, n) => (await go(p, 'POST', '/join', { ...joinBody, business: { ...joinBody.business, name: n } })).b;
  const { businessId: R, shopId: S1 } = await made(boss, `Askers ${tag}`); const O = await made(stranger, `Others ${tag}`); localSql(`update partners.business set status = 'approved', approved_at = now() where id in (${q(R)}, ${q(O.businessId)}); update partners.business_section set approved_at = now() where is_on and business_id in (${q(R)}, ${q(O.businessId)});
    insert into partners.member (business_id, user_id, role, created_by) values (${q(R)}, ${q(mgr.id)}, 'manager', ${q(boss.id)}), (${q(R)}, ${q(clerk.id)}, 'staff', ${q(boss.id)});`);
  const http = (w, m, p, b, k) => go(w, m, `/b/${R}${p}`, b, k); const need = async (...a) => { const r = await http(...a); if (r.s >= 300) throw new Error(`${a[1]} ${a[2]}: ${r.s} ${r.text}`); return r.b; };
  const part = async (name, o = {}, w = boss, biz = R, shop = S1) => (await go(w, 'POST', `/b/${biz}/stock`, { shopId: shop, name, price: 100, count: 1, ...o })).b.itemId;
  const ask = (item, o = {}, w = mgr, k) => http(w, 'POST', `/stock/${item}/ask`, { name: 'Fan belt', maker: `Mk${tag}`, partNumber: `B-${tag}-1`, car: null, ...o }, k); const list = async () => (await need(mgr, 'GET', '/asks')).asks;
  const belt = await part('Fan belt'); const k1 = randomUUID(); const a = await ask(belt, { car: ' Nissan AD 2012 ' }, mgr, k1);
  check('k1: asked', a.s === 201 && a.b.ask.state === 'waiting' && a.b.ask.car === 'Nissan AD 2012' && a.b.ask.itemId === belt, a.text); check('k1: the same request again', (await ask(belt, { car: ' Nissan AD 2012 ' }, mgr, k1)).s === 201 && (await list()).length === 1); is('k1: the same key, other words', await ask(belt, { name: 'X' }, mgr, k1), 409, 'request_changed');
  check('k1: on the part, for managers', (await need(mgr, 'GET', `/stock/${belt}`)).ask.state === 'waiting' && !('ask' in (await need(clerk, 'GET', `/stock/${belt}`)))); check('k1: Home has nothing to say yet', (await need(mgr, 'GET', '/home')).added === 0 && !('added' in (await need(clerk, 'GET', '/home'))));
  for (const [w, o] of [['no maker', { maker: ' ' }], ['no part', { name: '' }], ['no number', { partNumber: '' }], ['words as a number', { partNumber: 'none' }], ['too long', { name: 'x'.repeat(161) }], ['extra fields', { shop: S1 }]]) is(`k2: ${w}`, await ask(belt, o), 422);
  for (const [f, v] of [['name', `Belt from askers ${tag}`], ['maker', 'me@shop.com'], ['car', 'call 876 555 0142'], ['name', 'see www.shop.com'], ['partNumber', '(876) 555-0142']]) is(`k3: ${f}: ${v}`, await ask(belt, { [f]: v }), 422, f);
  is('k13: staff ask', await ask(belt, {}, clerk), 403); is('k13: staff look', await http(clerk, 'GET', '/asks'), 403); is('k13: staff take back', await http(clerk, 'DELETE', `/stock/${belt}/ask`), 403);
  is('k13: a stranger asks', await ask(belt, {}, stranger), 404); is('k13: a stranger looks', await http(stranger, 'GET', '/asks'), 404); is('k13: another business’s part', await go(stranger, 'POST', `/b/${O.businessId}/stock/${belt}/ask`, { name: 'x', maker: 'y', partNumber: '123' }), 404); is('k13: takes back another’s: nothing happens', await go(stranger, 'DELETE', `/b/${O.businessId}/stock/${belt}/ask`), 200); check('k13: still asked', (await list()).length === 1);
  const theirs = await part('Belt', {}, stranger, O.businessId, O.shopId); await go(stranger, 'POST', `/b/${O.businessId}/stock/${theirs}/ask`, { name: 'Their words', maker: `MK${tag}`, partNumber: `b${tag}1` }); const row = () => localSql(`select id from public.shop_part_request where maker_norm = ${q(`MK${tag}`)}`); check('k4: two shops, one request', row().split('\n').length === 1 && row().length === 36, row());
  // What Roam's side can see, as text: no shop, no person, no id of either.
  { const seen = localSql(`select public.shop_part_requests('waiting', 200)::text || (select row_to_json(r)::text from public.shop_part_request r where r.id = ${q(row())})`); const bad = [R, S1, O.businessId, O.shopId, boss.id, mgr.id, stranger.id, belt, theirs, 'Askers', 'Others', 'Kmgr', '@local.test'].filter((x) => seen.includes(x)); check('k14: nothing about the shops at Roam', bad.length === 0 && seen.includes('"shops": 2'), bad); }
  // Added, linked in one tap.
  const pm = randomUUID(); localSql(`insert into public.part_master (id, category_id, name, oem_part_number, manufacturer, evidence_url, catalog_decision) select ${q(pm)}, category_id, 'Fan belt', ${q(`B${tag}-1`)}, ${q(`Mk${tag}`)}, 'https://example.test/x', 'confirmed' from public.part_master limit 1`);
  try {
    const [n] = await list(); check('k7: added by itself', n.state === 'added' && n.part.id === pm && (await need(mgr, 'GET', '/home')).added === 1, n); is('k7: link', await http(mgr, 'PATCH', `/stock/${belt}`, { partMasterId: n.part.id }), 200); check('k7: nothing left to do', (await list()).length === 0 && (await need(mgr, 'GET', '/home')).added === 0 && (await need(mgr, 'GET', `/stock/${belt}`)).ask === undefined); is('k11: ask when linked', await ask(belt), 409, 'already_linked');
  } finally { localSql(`update partners.stock_item set part_master_id = null where part_master_id = ${q(pm)}; delete from public.part_master where id = ${q(pm)}`); }
  const kd = randomUUID(); check('k6: take back', (await http(mgr, 'DELETE', `/stock/${belt}/ask`, undefined, kd)).s === 200 && (await list()).length === 0); is('k6: the same again', await http(mgr, 'DELETE', `/stock/${belt}/ask`, undefined, kd), 200);
  await need(mgr, 'POST', '/moves', { kind: 'correction', itemId: belt, qty: 0, expected: 1, reason: 'Lost' }); await need(mgr, 'POST', `/stock/${belt}/archive`, {}); is('k12: ask for an archived part', await ask(belt), 409, 'archived');
  const many = await part('Many'); localSql(`update partners.rate_count set count = 59 where key = ${q(`ask:${R}:86400`)}`); is('k17: the 60th in a day', await ask(many, { partNumber: `R-${tag}-1` }), 201); await need(mgr, 'DELETE', `/stock/${many}/ask`); { const r = await ask(many, { partNumber: `R-${tag}-2` }); is('k17: the 61st', r, 429); check('k17: and it says so', r.text.includes('60 parts today'), r.text); } check('k17: and nothing half-done', (await list()).length === 0);
  localSql(`update partners.business set status = 'suspended', status_reason = 'x' where id = ${q(R)}`); is('k13: suspended: look', await http(mgr, 'GET', '/asks'), 200); is('k13: suspended: ask', await ask(many), 423); is('k13: suspended: take back', await http(mgr, 'DELETE', `/stock/${many}/ask`), 423); localSql(`update partners.business set status = 'closed', closed_at = now() where id = ${q(R)}`); is('k13: closed', await http(mgr, 'GET', '/asks'), 423, 'closed');
}

// 10i. Offline sales (plan §16.20; "q9" is scenario 9 there) -------------------------------------------------------------------
{
  const [boss, mgr, clerk, stranger] = await Promise.all(['Qboss', 'Qmgr', 'Qclerk', 'Qstranger'].map(newPerson)); const tag = randomUUID().slice(0, 6).toUpperCase();
  const made = async (p, n) => (await go(p, 'POST', '/join', { ...joinBody, business: { ...joinBody.business, name: n } })).b;
  const { businessId: R, shopId: S1 } = await made(boss, `Offline ${tag}`); const O = await made(stranger, `Others ${tag}`); localSql(`update partners.business set status = 'approved', approved_at = now() where id in (${q(R)}, ${q(O.businessId)}); update partners.business_section set approved_at = now() where is_on and business_id in (${q(R)}, ${q(O.businessId)});
    insert into partners.member (business_id, user_id, role, created_by) values (${q(R)}, ${q(mgr.id)}, 'manager', ${q(boss.id)}), (${q(R)}, ${q(clerk.id)}, 'staff', ${q(boss.id)});`);
  const http = (w, m, p, b, k) => go(w, m, `/b/${R}${p}`, b, k); const need = async (...a) => { const r = await http(...a); if (r.s >= 300) throw new Error(`${a[1]} ${a[2]}: ${r.s} ${r.text}`); return r.b; };
  const part = async (name, count, o = {}) => (await need(boss, 'POST', '/stock', { shopId: S1, name, price: 100, cost: 61.25, count, ...o })).itemId; const has = (i) => Number(localSql(`select on_hand from partners.stock_item where id = ${q(i)}`));
  const sold = (w, lines, ago, k, shop = S1, note = null) => http(w, 'POST', `/sales${ago === null ? '' : `?ago=${ago}`}`, { shopId: shop, lines, note }, k); const late = async () => (await need(clerk, 'GET', '/late-sales')).sales;
  const day = (ago) => new Date(Date.now() - ago * 1000 - 5 * 3600000).toISOString().slice(0, 10);

  const supplier = (await need(boss, 'POST', '/suppliers', { name: `Secret supplier ${tag}` })).id; const belt = await part('Belt', 5, { barcode: `Q${tag}`, sku: `SK${tag}`, ...(supplier ? { supplierId: supplier } : {}) }); const k1 = randomUUID(); const two = [{ itemId: belt, qty: 2, price: 90 }];
  const a = await sold(clerk, two, 2 * 86400, k1, S1, 'For Mr B'); check('q1: sold 2 days ago, sent now', a.s === 201 && !!a.b.saleId && a.b.total === 180 && has(belt) === 3, a.text);
  const sale = await need(clerk, 'GET', `/sales/${a.b.saleId}`); check('q1: dated when it was sold; says when it was sent; keeps its note', Math.abs(Date.now() - Date.parse(sale.at) - 172800e3) < 60000 && Math.abs(Date.now() - Date.parse(sale.sentAt)) < 60000 && sale.note === 'For Mr B' && !('cost' in sale.lines[0]), JSON.stringify(sale));
  check('q7: sent again, later: the same answer, once', (await sold(clerk, two, 2 * 86400 + 30, k1, S1, 'For Mr B')).b.saleId === a.b.saleId && has(belt) === 3); is('q7: the same key with something else in it', await sold(clerk, [{ itemId: belt, qty: 1, price: 90 }], 5, k1), 409, 'request_changed');
  localSql(`delete from partners.request_log where request_key = ${q(k1)}`); check('q7: 8 days later the log is gone, the sale isn’t doubled', (await sold(clerk, two, 8 * 86400, k1, S1, 'For Mr B')).b.saleId === a.b.saleId && has(belt) === 3);
  { const k = randomUUID(); const live = await sold(clerk, [{ itemId: belt, qty: 1, price: 100 }], null, k); const again = await sold(clerk, [{ itemId: belt, qty: 1, price: 100 }], 14, k); check('q6: its answer was lost, sent again from the device: once', live.s === 201 && again.b.saleId === live.b.saleId && has(belt) === 2, again.text); check('q6: and it isn’t an offline sale', (await need(clerk, 'GET', `/sales/${live.b.saleId}`)).sentAt === null); }
  { const r = await need(mgr, 'GET', `/reports/sales?from=${day(172800)}&to=${day(172800)}`); check('q17: in the report of that day', JSON.stringify(r).includes('180'), JSON.stringify(r).slice(0, 300)); const m = await need(clerk, 'GET', `/moves?from=${day(172800)}&to=${day(172800)}&kinds=sold`); check('q17: and in its moves', m.moves.length === 1 && m.moves[0].saleId === a.b.saleId); }
  for (const x of ['-1', 'abc', '31536001', '']) is(`q1: ago=${x}`, await sold(clerk, two, x), x === '' ? 201 : 422); check('q1: ago= is now', has(belt) === 0);

  // Doesn't fit: waits, and the count never goes below 0.
  const w1 = await sold(clerk, [{ itemId: belt, qty: 1, price: 100 }], 600); check('q8: the last one was gone', w1.s === 201 && w1.b.saleId === null && !!w1.b.lateId && has(belt) === 0, w1.text); const [n1] = await late();
  check('q8: staff see it, as it is now', n1.id === w1.b.lateId && n1.who === 'Api Qclerk' && n1.total === 100 && n1.lines[0].missing === 1 && n1.lines[0].onHand === 0 && !JSON.stringify(n1).includes('61.25'), JSON.stringify(n1)); check('q8: Home counts it', (await need(clerk, 'GET', '/home')).late === 1 && (await need(boss, 'GET', `/home?shop=${S1}`)).late === 1);
  const rec = (w, id, k) => http(w, 'POST', `/late-sales/${id}/record`, {}, k); const rem = (w, id, reason = 'Mistake', k) => http(w, 'POST', `/late-sales/${id}/remove`, { reason }, k);
  is('q18: staff record', await rec(clerk, n1.id), 403, 'not_allowed'); is('q18: staff remove', await rem(clerk, n1.id), 403, 'not_allowed'); is('q18: a stranger looks', await http(stranger, 'GET', '/late-sales'), 404); is('q18: a stranger records', await rec(stranger, n1.id), 404); is('q18: from their own business', await go(stranger, 'POST', `/b/${O.businessId}/late-sales/${n1.id}/record`, {}), 404); is('q18: a made-up one', await rec(mgr, randomUUID()), 404); is('q18: not an id', await rec(mgr, 'x'), 404); is('q18: signed out', await go(outside, 'GET', `/b/${R}/late-sales`), 401);
  is('q11: no reason', await rem(mgr, n1.id, ' '), 422); is('q9: something extra', await http(mgr, 'POST', `/late-sales/${n1.id}/record`, { force: true }), 422);
  const kr = randomUUID(); const done = await rec(mgr, n1.id, kr); check('q9: recorded: the missing one added and sold', done.s === 200 && !!done.b.saleId && has(belt) === 0 && (await late()).length === 0, done.text); check('q9: pressed twice', (await rec(mgr, n1.id, kr)).b.saleId === done.b.saleId); is('q9: someone else after', await rec(boss, n1.id), 409, 'late_done'); is('q9: nor removed', await rem(boss, n1.id), 409, 'late_done');
  const its = (await need(mgr, 'GET', `/moves?item=${belt}`)).moves; const fix = its.find((m) => m.lateSaleId === done.b.saleId); check('q9: its correction', fix?.qty === 1 && fix.kind === 'correction' && fix.reason === 'Missing from the count', JSON.stringify(fix));
  is('q16: the correction alone', await http(mgr, 'POST', `/moves/${fix.id}/undo`, { reason: 'x' }), 409, 'with_sale'); is('q16: the sale', await http(mgr, 'POST', `/sales/${done.b.saleId}/undo`, { reason: 'x' }), 200); check('q16: both undone', has(belt) === 0 && (await need(mgr, 'GET', `/moves?item=${belt}`)).moves.find((m) => m.id === fix.id).undoneAt !== null);
  // Delivered first, held, archived, counted.
  const w2 = (await sold(clerk, [{ itemId: belt, qty: 3, price: 100 }], 60)).b.lateId; await need(clerk, 'POST', '/moves', { kind: 'received', itemId: belt, qty: 10 }); check('q10: nothing missing now', (await late())[0].lines[0].missing === 0); const r2 = await rec(mgr, w2); check('q10: recorded, nothing added', has(belt) === 7 && !(await need(mgr, 'GET', `/moves?item=${belt}`)).moves.some((m) => m.lateSaleId === r2.b.saleId));
  await need(clerk, 'POST', '/holds', { itemId: belt, qty: 7, name: 'Kim', hours: 5 }); const w3 = (await sold(clerk, [{ itemId: belt, qty: 1, price: 100 }], 60)).b; check('q12: all held: waits', w3.saleId === null); check('q12: and says so, without the customer', (await late())[0].lines[0].held === 7 && !JSON.stringify(await late()).includes('Kim')); await rec(mgr, w3.lateId); check('q12: recorded: the hold is short', has(belt) === 6 && (await need(clerk, 'GET', '/home')).holds.missing === 1);
  const old = await part('Old', 0); await need(mgr, 'POST', `/stock/${old}/archive`, {}); const w4 = (await sold(clerk, [{ itemId: old, qty: 1, price: 100 }], 60)).b.lateId; check('q13: archived: waits', (await late())[0].lines[0].archived === true); is('q13: recorded', await rec(mgr, w4), 200); check('q13: still archived, 0', localSql(`select on_hand || '/' || (archived_at is not null) from partners.stock_item where id = ${q(old)}`) === '0/true');
  const cnt = await part('Counted', 10); await need(mgr, 'POST', '/moves', { kind: 'correction', itemId: cnt, qty: 9, expected: 10, reason: 'Counted the shelf' }); await sold(clerk, [{ itemId: cnt, qty: 1, price: 100 }], 600); check('q15: corrected by hand after it: stays', has(cnt) === 9);
  const run = (await need(mgr, 'POST', '/counts', { shopId: S1 })).countId; await need(clerk, 'PUT', `/counts/${run}/parts/${cnt}?ago=0`, { set: 8, was: null }); await sold(clerk, [{ itemId: cnt, qty: 1, price: 100 }], 300); { const c = await need(mgr, 'GET', `/counts/${run}/check?show=different`); check('q15: a count still running agrees', has(cnt) === 9 && c.different === 1 && c.again === 0 && c.items[0].willBe === 8, JSON.stringify(c)); is('q15: finish', await http(mgr, 'POST', `/counts/${run}/finish`, { asOf: c.asOf }), 200); check('q15: 8 on the shelf, 8 in the app', has(cnt) === 8); }
  await sold(clerk, [{ itemId: cnt, qty: 2, price: 100 }], 900); check('q15: another from before that count', has(cnt) === 8);

  // The device's list.
  const full = await need(clerk, 'GET', '/kept-parts'); check('q21: every open part once', full.next === null && full.parts.length === 2 && full.shops.length === 1, JSON.stringify(full)); check('q21: no cost, supplier, customer', !/61\.25|Secret supplier|Kim|cost|supplier/i.test(JSON.stringify(full)), JSON.stringify(full)); check('q21: what selling needs', Object.keys(full.parts[0]).sort().join() === 'barcode,brand,condition,held,id,name,onHand,partNumber,price,shelfSpot,shopId,sku');
  localSql(`update partners.stock_item set archived_at = archived_at where false`); const at = new Date(Date.parse(full.at) + 301000).toISOString(); check('q21: nothing changed', (await need(clerk, 'GET', `/kept-parts?since=${encodeURIComponent(at)}`)).parts.length === 0); check('q21: what changed, and what’s gone', (await need(clerk, 'GET', `/kept-parts?since=${encodeURIComponent(full.at)}`)).parts.some((p) => p.id === old && p.gone === true && Object.keys(p).length === 2));
  is('q21: a stranger', await http(stranger, 'GET', '/kept-parts'), 404); is('q21: since what', await http(clerk, 'GET', '/kept-parts?since=x'), 422); is('q21: signed out', await go(outside, 'GET', `/b/${R}/kept-parts`), 401);

  // A shop with one can't close; suspended and removed people's sales are refused, so they stay on the device.
  const S2 = (await need(boss, 'POST', '/shops', { name: 'Two', parish: 'St Ann' })).id ?? localSql(`select id from partners.location where business_id = ${q(R)} and name = 'Two'`); const far = await part('Far', 0, { shopId: S2 }); const w5 = (await sold(clerk, [{ itemId: far, qty: 1, price: 1 }], 60, undefined, S2)).b.lateId;
  is('q14: close with one waiting', await http(boss, 'POST', `/shops/${S2}/close`, {}), 409, 'late_sales'); is('q14: not a sale', await rem(mgr, w5), 200); is('q14: now it closes', await http(boss, 'POST', `/shops/${S2}/close`, {}), 200); const w6 = await sold(clerk, [{ itemId: far, qty: 1, price: 1 }], 60, undefined, S2); check('q14: one for a closed shop waits', !!w6.b.lateId && (await late())[0].shopClosed === true, w6.text); is('q14: it can’t be recorded', await rec(mgr, w6.b.lateId), 409, 'location_closed'); is('q14: only taken off', await rem(mgr, w6.b.lateId), 200);
  const w7 = (await sold(clerk, [{ itemId: belt, qty: 99, price: 1 }], 60)).b.lateId; localSql(`update partners.business set status = 'suspended', status_reason = 'x' where id = ${q(R)}`); is('q19: suspended: sell', await sold(clerk, two, 60), 423); is('q19: suspended: look', await http(mgr, 'GET', '/late-sales'), 200); is('q19: suspended: record', await rec(mgr, w7), 423); is('q19: suspended: remove', await rem(mgr, w7), 423); is('q19: suspended: the list', await http(clerk, 'GET', '/kept-parts'), 200);
  localSql(`update partners.business set status = 'approved', status_reason = null where id = ${q(R)}; update partners.member set status = 'removed', removed_at = now() where business_id = ${q(R)} and user_id = ${q(clerk.id)}`); is('q19: removed: sell', await sold(clerk, two, 60), 403, 'removed'); is('q19: removed: the list', await http(clerk, 'GET', '/kept-parts'), 403); check('q22: every count equals its moves', offNow().length === 0, offNow().join(', '));
}

// 10j. Swaps and the 12-month cleanup (plan §16.26; "w9" is scenario 9 there) ------------------------------------------------------
{
  const [boss, clerk, stranger] = await Promise.all(['Wboss', 'Wclerk', 'Wstranger'].map(newPerson)); const tag = randomUUID().slice(0, 6).toUpperCase();
  const made = async (p, n) => (await go(p, 'POST', '/join', { ...joinBody, business: { ...joinBody.business, name: n } })).b;
  const { businessId: R, shopId: S1 } = await made(boss, `Swappers ${tag}`); const O = await made(stranger, `Elsewhere ${tag}`); localSql(`update partners.business set status = 'approved', approved_at = now() where id in (${q(R)}, ${q(O.businessId)}); update partners.business_section set approved_at = now() where is_on and business_id in (${q(R)}, ${q(O.businessId)}); insert into partners.member (business_id, user_id, role, created_by) values (${q(R)}, ${q(clerk.id)}, 'staff', ${q(boss.id)});`);
  const g = randomUUID(); const ids = [randomUUID(), randomUUID(), randomUUID()]; localSql(`insert into public.part_interchange_group (id, code, fit_scope) values (${q(g)}, ${q(`API-${tag}`)}, 'body'); insert into public.part_master (id, category_id, name, oem_part_number, manufacturer, evidence_url, catalog_decision, interchange_group_id) select p.id, category_id, 'Swap pads', 'W' || p.n || ${q(tag)}, 'Maker' || p.n, 'https://example.test/x', 'confirmed', ${q(g)} from (select category_id from public.part_master limit 1) c, (values ${ids.map((x, i) => `(${q(x)}::uuid, ${i + 1})`).join()}) p(id, n)`);
  const part = async (n, count, o = {}, w = boss, biz = R, shop = S1) => { const r = await go(w, 'POST', `/b/${biz}/stock`, { shopId: shop, name: 'Swap pads', price: 100, count, partMasterId: ids[n], ...o }); if (r.s >= 300) throw new Error(r.text); return r.b.itemId; };
  try {
    const out = await part(0, 0), b = await part(1, 4, { cost: 61.25 }), c = await part(2, 2); await part(1, 9, {}, stranger, O.businessId, O.shopId); const at = `/b/${R}/stock/${out}/swaps`; const list = async (w = boss) => (await go(w, 'GET', at)).b.swaps.map((s) => s.id);
    check('w5: nobody checked it: nothing', (await list()).length === 0 && (await go(boss, 'GET', `/b/${R}/stock/${out}`)).b.othersFit === 0);
    localSql(`select public.set_part_swap_check(${q(boss.id)}, ${q(g)}, array[${ids.slice(0, 2).map(q).join()}]::uuid[], 'Same shape', public.swap_group_version(${q(g)}))`);
    check('w1: the checked one, not the one left out, not another business’s', JSON.stringify(await list()) === JSON.stringify([b]) && (await go(boss, 'GET', `/b/${R}/stock/${out}`)).b.othersFit === 1, await list());
    const mine = await go(boss, 'GET', at), theirs = await go(clerk, 'GET', at); check('w9: staff see it; no cost for anyone here', theirs.s === 200 && theirs.b.swaps.length === 1 && !/61\.25|"cost"/.test(theirs.text + mine.text), theirs.text); check('w9: nothing about the group or who checked', ![g, 'Same shape', tag + '-', boss.id].some((x) => mine.text.includes(x)), mine.text);
    is('w9: a stranger', await go(stranger, 'GET', at), 404); is('w9: through their own business', await go(stranger, 'GET', `/b/${O.businessId}/stock/${out}/swaps`), 404); is('w9: signed out', await go({ token: 'x' }, 'GET', at), 401); is('w9: not an id', await go(boss, 'GET', `/b/${R}/stock/nope/swaps`), 404); void c;
    check('w9: straight at the database', (await fetch(`${LOCAL_API_URL}/rest/v1/rpc/part_swaps`, { method: 'POST', headers: { apikey: ANON, Authorization: `Bearer ${boss.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_part: ids[0] }) })).status >= 401);
    { const st = await Promise.all(['part_swap_check', 'part_swap_group'].map(async (t) => { const r = await fetch(`${LOCAL_API_URL}/rest/v1/${t}?select=*`, { headers: { apikey: ANON, Authorization: `Bearer ${boss.token}` } }); return r.status >= 400 || (await r.text()) === '[]'; })); check('w9: the marks can’t be read', st.every(Boolean), st); }
    is('w17: the email job without its key', await go(boss, 'POST', '/jobs/closing-notice', {}), 403);
    // The owner after the store is deleted.
    localSql(`update partners.business set status = 'closed', closed_at = now() - interval '70 years' where id = ${q(R)}; insert into partners.cleanup_notice (business_id, member_id, sent_at) select business_id, id, now() - interval '31 days' from partners.member where business_id = ${q(R)} and role = 'owner'`); is('w16: closed, not yet deleted', await go(boss, 'GET', `/b/${R}/stock`), 423, 'closed');
    localSql('select partners.clean_old_businesses(5000)'); check('w16: deleted', localSql(`select name || (cleaned_at is not null) || (select count(*) from partners.stock_item where business_id = b.id) from partners.business b where id = ${q(R)}`) === 'Deleted businesstrue0');
    const me = await go(boss, 'GET', '/me'); check('w28: the owner signs in to no business', me.s === 200 && !me.text.includes(R), me.text); is('w28: its stock', await go(boss, 'GET', `/b/${R}/stock`), 404); is('w28: a sale kept on a phone', await go(clerk, 'POST', `/b/${R}/sales?ago=600`, { shopId: S1, lines: [{ itemId: b, qty: 1, price: 100 }] }), 404); is('w28: and signs up again', await go(boss, 'POST', '/join', { ...joinBody, business: { ...joinBody.business, name: `Again ${tag}` } }), 201);
    check('w16: the other store is untouched', localSql(`select count(*) from partners.stock_item where business_id = ${q(O.businessId)}`) === '1');
  } finally { localSql(`update partners.stock_item set part_master_id = null where part_master_id in (${ids.map(q).join()}); delete from public.part_master where interchange_group_id = ${q(g)}; delete from public.part_interchange_group where id = ${q(g)}`); }
}

// 11. Invite limit (done 35), counts, and direct access -------------------------------------------------------------------------
{
  let last;
  for (let i = 0; i < 11; i++) last = await go(manager, 'POST', `/b/${B}/invites`, { email: `limit-${i}@local.test`, role: 'staff' });
  check('too many invites in an hour: 429 with Retry-After (done 35)', last.s === 429 && Number(last.h.get('retry-after')) > 0, `${last.s} ${last.text}`);
  check('every count equals its moves (done 32, 53)', offNow().length === 0, offNow().join(', '));
  const direct = async (path, init = {}) => (await fetch(`${LOCAL_API_URL}/rest/v1/${path}`, { ...init, headers: { apikey: ANON, Authorization: `Bearer ${manager.token}`, 'Accept-Profile': 'partners', 'Content-Profile': 'partners', 'Content-Type': 'application/json' } })).status;
  const st = await Promise.all([direct('stock_item?select=*'), direct('member?select=*'), direct('rpc/me', { method: 'POST', body: JSON.stringify({ p_actor: other.id ?? owner.id }) })]);
  check('going around the server: refused', st.every((s) => s === 401 || s === 403 || s === 404), st);
}

console.log(`\n${passed} of ${passed + failures.length} pass${failures.length ? `\nFailed:\n  ${failures.join('\n  ')}` : ''}`);
process.exit(failures.length ? 1 : 0);
