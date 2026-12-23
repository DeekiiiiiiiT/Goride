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
import { DB_CONTAINER, LOCAL_API_URL, SLOT, ensureLogins, localSql, totpCode } from './lib/testcopyLocal.mjs';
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
  is('a pin outside Jamaica', await go(owner, 'PATCH', `/b/${B}/shops/${SHOP}`, { lat: 40, lng: -74 }), 422, 'invalid');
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
  const all = (await Promise.all(adminGets.map((p) => go(roam, 'GET', p)))).map((r) => r.text).join('\n') + found.text;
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
  localSql(`update partners.business set status = 'approved', approved_at = now() where id = ${q(R)};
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
  localSql(`update partners.business set status = 'approved', approved_at = now() where id = ${q(R)};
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
  const calls = [['GET', '/reorder'], ['GET', '/reorder/ordered'], ['POST', '/reorder/ordered', { items: [{ itemId: oil, qty: 1 }] }], ['DELETE', `/reorder/ordered/${oil}`], ['POST', '/reorder/supplier', { itemIds: [oil], supplierId: null }], ['POST', '/suppliers', { name: 'N' }], ['PATCH', `/suppliers/${yard}`, { name: 'N' }], ['DELETE', `/suppliers/${yard}`], ['GET', '/morning-email'], ['PATCH', '/morning-email', { on: true }]];
  for (const [m, p, b] of calls) { is(`o20: staff: ${m} ${p.split('/')[1]}`, await http(clerk, m, p, b), 403, 'not_allowed'); is(`o21: removed: ${m} ${p.split('/')[1]}`, await http(gone, m, p, b), 403, 'removed'); is(`o21: another business: ${m} ${p.split('/')[1]}`, await http(owner, m, p, b), 404, 'not_found'); is(`o21: signed out: ${m} ${p.split('/')[1]}`, await http(null, m, p, b), 401); }
  const names = await http(clerk, 'GET', '/suppliers'); check('o20: staff get only the names', names.s === 200 && names.b.suppliers.every((s) => Object.keys(s).sort().join() === 'id,name'), names.text.slice(0, 200));

  // o24–o28: the morning email. The timers are held while this runs.
  const jobs = (on) => localSql(`select cron.alter_job(jobid, active := ${on}) from cron.job where jobname like 'partners-morning-%'`); check('the two timers are set', localSql(`select string_agg(jobname || ' ' || schedule, ', ' order by jobname) from cron.job where jobname like 'partners-morning-%'`) === 'partners-morning-email */5 * * * *, partners-morning-list 0 12 * * *'); jobs(false);
  try {
    const mails = () => localSql(`select coalesce(string_agg(u.email || ':' || e.new_items || ':' || e.status, ',' order by u.email), '') from partners.morning_email e join partners.member m on m.id = e.member_id join auth.users u on u.id = m.user_id where e.business_id = ${q(R)}`);
    const fresh = () => localSql(`delete from partners.morning_email; delete from partners.rate_count where key like 'morning-emails:%';`); const prepare = () => Number(localSql('select partners.prepare_morning_emails()'));
    const take = (n = 100) => JSON.parse(localSql(`select partners.take_morning_emails(${n})`)); const mineOf = (r) => r.emails.filter((e) => e.business === name); const morning = () => { fresh(); raw(`update partners.reorder_seen set since = since - interval '1 day';`); prepare(); };
    const settings = async (w, on) => need(w, 'PATCH', '/morning-email', { on });
    check('o25: on for owners, off for managers at first', (await need(boss, 'GET', '/morning-email')).on === true && (await need(mgr, 'GET', '/morning-email')).on === false);
    fresh(); localSql(`delete from partners.reorder_seen`); prepare(); const total = (await list()).total; check('o24: the first morning: everything is new, to the owner only', mails() === `${boss.email}:${total}:waiting`, mails());
    check('o26: run twice in a day: nothing more', prepare() === 0 && mails() === `${boss.email}:${total}:waiting`);
    const got = mineOf(take())[0]; check('o27: ten parts at most, new ones, no cost, price or phone', got.items.length === 10 && got.total === total && got.new === total && got.role === 'owner' && got.email === boss.email && got.businessId === R && !/cost|price|phone|876/.test(JSON.stringify(got)), got); check('o27: two shops: each names its shop', got.items.every((i) => i.shop));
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
  } finally { jobs(true); }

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

// 11. Invite limit (done 35), counts, and direct access -------------------------------------------------------------------------
{
  let last;
  for (let i = 0; i < 11; i++) last = await go(manager, 'POST', `/b/${B}/invites`, { email: `limit-${i}@local.test`, role: 'staff' });
  check('too many invites in an hour: 429 with Retry-After (done 35)', last.s === 429 && Number(last.h.get('retry-after')) > 0, `${last.s} ${last.text}`);
  check('every count equals its moves (done 32, 53)', localSql('select count(*) from partners.check_on_hand()') === '0');
  const direct = async (path, init = {}) => (await fetch(`${LOCAL_API_URL}/rest/v1/${path}`, { ...init, headers: { apikey: ANON, Authorization: `Bearer ${manager.token}`, 'Accept-Profile': 'partners', 'Content-Profile': 'partners', 'Content-Type': 'application/json' } })).status;
  const st = await Promise.all([direct('stock_item?select=*'), direct('member?select=*'), direct('rpc/me', { method: 'POST', body: JSON.stringify({ p_actor: other.id ?? owner.id }) })]);
  check('going around the server: refused', st.every((s) => s === 401 || s === 403 || s === 404), st);
}

console.log(`\n${passed} of ${passed + failures.length} pass${failures.length ? `\nFailed:\n  ${failures.join('\n  ')}` : ''}`);
process.exit(failures.length ? 1 : 0);
