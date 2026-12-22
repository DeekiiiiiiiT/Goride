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
