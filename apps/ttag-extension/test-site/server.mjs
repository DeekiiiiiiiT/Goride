#!/usr/bin/env node
/*
 * Local fake T-Tag site for tests only. All tags, names, plazas and rows are
 * made up. Never point the real T-Tag account at this server.
 *
 * Run: node apps/ttag-extension/test-site/server.mjs --port 5185
 */
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const COOKIE = 'fake_ttag_session=local-test-ok';
const SESSION_VALUE = 'local-test-ok';
const PAGE_SIZE_HISTORY = 2;
const PAGE_SIZE_TOPUPS = 2;
const PAGE_SIZE_REBATES = 1;

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function jamaicaToday() {
  return new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function dateAdd(ymd, days) {
  const d = new Date(ymd + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function displayDate(ymd) {
  const [y, m, d] = ymd.split('-');
  return `${d}/${m}/${y}`;
}

export function fakeData(today = jamaicaToday()) {
  const yesterday = dateAdd(today, -1);
  const day2 = dateAdd(today, -2);
  const day3 = dateAdd(today, -3);
  const day7 = dateAdd(today, -7);
  const tags = [
    {
      tagNumber: 'DEMO101', tagName: 'Demo Compact', status: 'Active',
      balanceMinor: 217900, lastUpdated: `${displayDate(day3)} 11:41`,
    },
    {
      tagNumber: 'DEMO102', tagName: 'Demo Wagon', status: 'Active',
      balanceMinor: 84500, lastUpdated: `${displayDate(day2)} 09:05`,
    },
    {
      tagNumber: 'EXTRA303', tagName: 'Demo Van (not in Roam)', status: 'Active',
      balanceMinor: 50000, lastUpdated: `${displayDate(day3)} 08:00`,
    },
  ];

  const plazaRows = (tagNumber, ymd, rows) => rows.map(([plaza, lane, time, amount], i) => ({
    tagNumber,
    plazaName: plaza,
    laneId: String(lane),
    occurredAt: `${displayDate(ymd)} ${time}`,
    amountMinor: amount,
    // A made-up stable row identity only for ordering in the fake server.
    fakeRow: `${tagNumber}-${ymd}-${i}`,
  }));

  const passages = [
    ...plazaRows('DEMO101', yesterday, [
      ['Sample Plaza One', '1', '08:15', -39000],
      ['Sample Plaza Two', '2', '09:02', -50000],
      ['Sample Plaza One', '1', '12:30', -39000],
      ['Sample Plaza One', '1', '12:30', -39000],
      ['Sample Plaza Two', '2', '17:44', -50000],
    ]),
    ...plazaRows('DEMO101', day2, [
      ['Sample Plaza One', '1', '08:20', -39000],
    ]),
    ...plazaRows('DEMO102', yesterday, [
      ['Sample Plaza Two', '2', '07:50', -50000],
      ['Sample Plaza One', '1', '18:10', -39000],
      ['Sample Plaza One', '1', '18:10', -39000],
    ]),
    ...plazaRows('EXTRA303', yesterday, [
      ['Sample Plaza One', '1', '06:00', -39000],
    ]),
  ].map((row, i) => ({ ...row, fakeRow: `${row.fakeRow}-${i}` }));

  const topups = [
    { transactionId: 'FAKE-TOP-0001', tagNumber: 'DEMO101', occurredAt: `${displayDate(yesterday)} 10:00`, amountMinor: 100000, status: 'Success' },
    { transactionId: 'FAKE-TOP-0002', tagNumber: 'DEMO101', occurredAt: `${displayDate(day2)} 09:45`, amountMinor: 50000, status: 'Failure' },
    { transactionId: 'FAKE-TOP-0003', tagNumber: 'DEMO102', occurredAt: `${displayDate(yesterday)} 11:30`, amountMinor: 200000, status: 'Success' },
    { transactionId: 'FAKE-TOP-0004', tagNumber: 'DEMO101', occurredAt: `${displayDate(day3)} 15:20`, amountMinor: 50000, status: 'Success' },
    { transactionId: 'FAKE-TOP-0005', tagNumber: 'EXTRA303', occurredAt: `${displayDate(day7)} 13:00`, amountMinor: 30000, status: 'Success' },
  ];
  // Rebates belong to the tag/fleet, never a driver. DEMO101 has two pages; DEMO102 has none.
  const rebates = [
    { tagNumber: 'DEMO101', plazaName: 'Virtual plaza', occurredAt: `${displayDate(yesterday)} 01:45 PM`, amountMinor: 3900 },
    { tagNumber: 'DEMO101', plazaName: 'Virtual plaza', occurredAt: `${displayDate(day2)} 02:10 PM`, amountMinor: 7800 },
    { tagNumber: 'EXTRA303', plazaName: 'Virtual plaza', occurredAt: `${displayDate(yesterday)} 04:00 PM`, amountMinor: 5000 },
  ];
  return { today, tags, passages, topups, rebates };
}

function money(minor) {
  const sign = minor < 0 ? '-' : '';
  const abs = Math.abs(minor);
  return `JMD ${sign}${Math.floor(abs / 100).toLocaleString('en-US')}.${String(abs % 100).padStart(2, '0')}`;
}

function pageShell(title, body) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Fake T-Tag test site — ${esc(title)}</title>
<style>
body{font:15px system-ui,sans-serif;margin:28px;color:#172033;max-width:1100px}
table{border-collapse:collapse;width:100%;margin-top:16px}th,td{border:1px solid #cbd5e1;padding:8px;text-align:left}
th{background:#f1f5f9}.note{background:#fff7ed;border:1px solid #fdba74;padding:12px;margin:14px 0}
a{margin-right:10px}label{display:block;margin:10px 0}.fake-robot{border:1px dashed #64748b;padding:10px;width:max-content}
</style></head><body>${body}</body></html>`;
}

function signInPage() {
  return pageShell('Sign in', `
<h1>Fake T-Tag sign-in</h1>
<div class="note">Local test only. All data is made up. Use any made-up email and password, then tick the fake robot box yourself.</div>
<form method="post" action="/sign-in" id="signin-form">
  <label>Email <input name="email" type="email" autocomplete="off"></label>
  <label>Password <input name="password" type="password" autocomplete="off"></label>
  <label class="fake-robot"><input name="robot" type="checkbox" id="fake-robot"> I am not a robot (fake test tick box)</label>
  <button type="submit">Sign in</button>
</form>
<script>
for (const ev of ['input','change','click']) {
  document.getElementById('signin-form').addEventListener(ev, function (e) {
    fetch('/__event', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({type:ev, target:e.target && e.target.name || e.target && e.target.id || e.target && e.target.tagName})}).catch(function(){});
  });
}
</script>`);
}

function tagsPage(tags) {
  return pageShell('Tags', `
<h1>T-Tag accounts</h1>
<table>
<thead><tr><th>Product A/C No</th><th>Tag Name</th><th>Status</th><th>Balance</th><th>Last Updated</th></tr></thead>
<tbody>${tags.map((t) => `<tr><td>${esc(t.tagNumber)}</td><td>${esc(t.tagName)}</td><td>${esc(t.status)}</td><td>${esc(money(t.balanceMinor))}</td><td>${esc(t.lastUpdated)}</td></tr>`).join('')}</tbody>
</table>
<p><a href="/transaction-history">Transaction history</a><a href="/transaction-history-mytag?page=1">My T tag Transactions</a></p>`);
}

function historyPage(data, selectedPno, pageNumber, date, currentTagNumber) {
  const hasPno = Boolean(selectedPno);
  const rowsFor = hasPno
    ? data.passages.filter((r) => r.tagNumber === currentTagNumber && r.occurredAt.startsWith(displayDate(date)))
    : data.passages.filter((r) => r.occurredAt.startsWith(displayDate(data.today)) || r.occurredAt.startsWith(displayDate(dateAdd(data.today, -1))));
  const maxPage = Math.max(1, Math.ceil(rowsFor.length / PAGE_SIZE_HISTORY));
  const safePage = Math.min(Math.max(1, pageNumber), maxPage);
  const pageRows = rowsFor.slice((safePage - 1) * PAGE_SIZE_HISTORY, safePage * PAGE_SIZE_HISTORY);
  const opts = data.tags.map((t) => `<option value="${esc(selectedPno || makePno(t.tagNumber))}" ${t.tagNumber === currentTagNumber ? 'selected' : ''}>${esc(t.tagNumber)}</option>`).join('');
  const pager = maxPage > 1
    ? Array.from({ length: maxPage }, (_, i) => {
      const p = i + 1;
      if (!hasPno || !date) return `<a href="/transaction-history?page=${p}">${p}</a>`;
      return `<a href="/transaction-history?trp=2&page=${p}&pno=${encodeURIComponent(selectedPno)}&date=${encodeURIComponent(date)}">${p}</a>`;
    }).join(' ')
    : '';
  return pageShell('Passage history', `
<h1>Passage History</h1>
<form method="get" action="/transaction-history"><label>Tag <select name="pno">${opts}</select></label></form>
<table>
<thead><tr><th>Plaza Name</th><th>Plaza Lane ID</th><th>Tag ID</th><th>Date &amp; Time</th><th>Amount</th></tr></thead>
<tbody>${pageRows.length ? pageRows.map((r) => `<tr><td>${esc(r.plazaName)}</td><td>${esc(r.laneId)}</td><td>${esc(r.tagNumber)}</td><td>${esc(r.occurredAt)}</td><td>${esc(money(r.amountMinor))}</td></tr>`).join('') : '<tr><td colspan="5">No records found !</td></tr>'}</tbody>
</table>
<nav>${pager}</nav>`);
}

function topupsPage(data, pageNumber) {
  const rows = data.topups;
  const maxPage = Math.max(1, Math.ceil(rows.length / PAGE_SIZE_TOPUPS));
  const safePage = Math.min(Math.max(1, pageNumber), maxPage);
  const pageRows = rows.slice((safePage - 1) * PAGE_SIZE_TOPUPS, safePage * PAGE_SIZE_TOPUPS);
  const pager = maxPage > 1
    ? Array.from({ length: maxPage }, (_, i) => `<a href="/transaction-history-mytag?page=${i + 1}">${i + 1}</a>`).join(' ')
    : '';
  return pageShell('My T tag Transactions', `
<h1>My T tag Transactions</h1>
<table>
<thead><tr><th>Transaction ID</th><th>Tag ID</th><th>Date &amp; Time</th><th>Amount</th><th>Status</th></tr></thead>
<tbody>${pageRows.length ? pageRows.map((r) => `<tr><td>${esc(r.transactionId)}</td><td>${esc(r.tagNumber)}</td><td>${esc(r.occurredAt)}</td><td>${esc(money(r.amountMinor))}</td><td>${esc(r.status)}</td></tr>`).join('') : '<tr><td colspan="5">No records found !</td></tr>'}</tbody>
</table>
<nav>${pager}</nav>`);
}

function rebatesPage(data, selectedPno, pageNumber) {
  const currentTagNumber = selectedPno ? tagFromPno(selectedPno, data) : (data.tags[0]?.tagNumber || '');
  const rows = data.rebates.filter((r) => r.tagNumber === currentTagNumber);
  const maxPage = Math.max(1, Math.ceil(rows.length / PAGE_SIZE_REBATES));
  const safePage = Math.min(Math.max(1, pageNumber), maxPage);
  const pageRows = rows.slice((safePage - 1) * PAGE_SIZE_REBATES, safePage * PAGE_SIZE_REBATES);
  const pnoFor = selectedPno || makePno(currentTagNumber);
  const opts = data.tags.map((t) => `<option value="${esc(selectedPno || makePno(t.tagNumber))}" ${t.tagNumber === currentTagNumber ? 'selected' : ''}>${esc(t.tagNumber)} : ${esc(t.status)}</option>`).join('');
  const pageOpts = Array.from({ length: maxPage }, (_, i) =>
    `<option value="${i + 1}" ${i + 1 === safePage ? 'selected' : ''}>${i + 1}</option>`).join('');
  return pageShell('Rebate history', `
<h1>Rebate History</h1>
<form method="get" action="/transaction-history-rebate"><label>Tag <select id="filter" name="pno">${opts}</select></label></form>
<label>Page <select id="rebateHistoryPaginations">${pageOpts}</select></label>
<table>
<thead><tr><th>Product<br>Account Number</th><th>Plaza Name</th><th>Rebate Amount</th><th>Rebate Date &amp; Time</th></tr></thead>
<tbody>${pageRows.length ? pageRows.map((r) => `<tr><td>${esc(r.tagNumber)}</td><td>${esc(r.plazaName)}</td><td>${esc(money(r.amountMinor))}</td><td>${esc(r.occurredAt)}</td></tr>`).join('')
    : '<tr><td colspan="4">No records found !</td></tr>'}</tbody>
</table>
<script>
document.getElementById('rebateHistoryPaginations').addEventListener('change', function () {
  window.location = '/transaction-history-rebate?pno=' + encodeURIComponent(${JSON.stringify(pnoFor)}) + '&trp=1&page=' + this.value;
});
</script>`);
}

function makePno(tagNumber) {
  return Buffer.from(`${tagNumber}:${randomBytes(8).toString('hex')}`).toString('base64url');
}

function tagFromPno(pno, data) {
  try {
    const tagNumber = Buffer.from(String(pno || ''), 'base64url').toString().split(':')[0];
    return data.tags.some((t) => t.tagNumber === tagNumber) ? tagNumber : null;
  } catch (_) {
    return null;
  }
}

function hasSession(req) {
  const cookie = String(req.headers.cookie || '');
  return cookie.split(';').map((x) => x.trim()).includes(`fake_ttag_session=${SESSION_VALUE}`);
}

function send(res, status, html, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(html);
}

export function createFakeTtagServer({ today = jamaicaToday(), port = 0 } = {}) {
  const data = fakeData(today);
  const events = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    events.push({ at: new Date().toISOString(), method: req.method, path: url.pathname + url.search, type: 'request' });
    if (url.pathname === '/__events') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ events, data }));
      return;
    }
    if (url.pathname === '/__event' && req.method === 'POST') {
      let body = '';
      req.on('data', (chunk) => { body += chunk; if (body.length > 10000) req.destroy(); });
      req.on('end', () => {
        try { events.push({ at: new Date().toISOString(), type: 'form', ...JSON.parse(body || '{}') }); } catch (_) { /* ignore */ }
        res.writeHead(204);
        res.end();
      });
      return;
    }
    if (url.pathname === '/sign-in') {
      if (req.method === 'POST') {
        let body = '';
        req.on('data', (chunk) => { body += chunk; if (body.length > 20000) req.destroy(); });
        req.on('end', () => {
          const form = new URLSearchParams(body);
          const email = String(form.get('email') || '').trim();
          const password = String(form.get('password') || '');
          const robot = form.get('robot');
          if (!email || !password || !robot) {
            send(res, 400, signInPage());
            return;
          }
          res.writeHead(303, { Location: '/etc-tag', 'Set-Cookie': `${COOKIE}; Path=/; HttpOnly; SameSite=Lax` });
          res.end();
        });
        return;
      }
      send(res, 200, signInPage());
      return;
    }

    if (!hasSession(req)) {
      res.writeHead(303, { Location: '/sign-in', 'Cache-Control': 'no-store' });
      res.end();
      return;
    }
    if (url.pathname === '/etc-tag') {
      send(res, 200, tagsPage(data.tags));
      return;
    }
    if (url.pathname === '/transaction-history') {
      const pno = url.searchParams.get('pno');
      const date = url.searchParams.get('date') || '';
      const pageNumber = Math.max(1, Number(url.searchParams.get('page') || '1') || 1);
      const currentTagNumber = pno ? tagFromPno(pno, data) : null;
      if (pno && !currentTagNumber) {
        send(res, 400, pageShell('Bad tag token', '<p>Unknown fake tag token.</p>'));
        return;
      }
      if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        send(res, 400, pageShell('Bad date', '<p>Bad fake date.</p>'));
        return;
      }
      send(res, 200, historyPage(data, pno, pageNumber, date, currentTagNumber));
      return;
    }
    if (url.pathname === '/transaction-history-mytag') {
      const pageNumber = Math.max(1, Number(url.searchParams.get('page') || '1') || 1);
      send(res, 200, topupsPage(data, pageNumber));
      return;
    }
    if (url.pathname === '/transaction-history-rebate') {
      const pno = url.searchParams.get('pno');
      const pageNumber = Math.max(1, Number(url.searchParams.get('page') || '1') || 1);
      if (pno && !tagFromPno(pno, data)) {
        send(res, 400, pageShell('Bad tag token', '<p>Unknown fake tag token.</p>'));
        return;
      }
      send(res, 200, rebatesPage(data, pno, pageNumber));
      return;
    }
    send(res, 404, pageShell('Not found', '<h1>Fake T-Tag page not found</h1>'));
  });
  return {
    server,
    data,
    events,
    listen: () => new Promise((resolve) => {
      server.listen(port, '127.0.0.1', () => {
        const address = server.address();
        resolve({ url: `http://127.0.0.1:${address.port}`, port: address.port });
      });
    }),
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const arg = (name, fallback) => {
    const i = process.argv.indexOf(name);
    return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
  };
  const fake = createFakeTtagServer({
    port: Number(arg('--port', '5185')),
    today: arg('--today', jamaicaToday()),
  });
  fake.listen().then(({ url }) => {
    console.log(`Fake T-Tag site (made-up data only): ${url}`);
    console.log(`Open ${url}/sign-in and tick the fake robot box yourself.`);
  });
}
