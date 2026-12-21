#!/usr/bin/env node
/**
 * Fake Advance Fleet Card (JAA) site for the local Playwright checks.
 *
 *   node apps/roam-staff-extension/test-site/server.mjs     ->  http://127.0.0.1:5186
 *
 * Copies the real site's shape (docs/plans/jaa-pull-build-contract.md §3):
 *   GET  /login.aspx                                  Log In form (no captcha)
 *   GET  /reports/myreports.aspx?report=Company+Transactions
 *   POST /reports/myreports.aspx                      runs the report, re-renders it with its "ExportUrlBase"
 *                                                     and the "Switch to raw view" links (like the real site)
 *   POST /reports/myreports.aspx (__ASYNCPOST=true)   the "Switch to raw view" click: swaps the report to the
 *                                                     Raw view and answers with the Raw "ExportUrlBase"
 *   GET  /Reserved.ReportViewerWebControl.axd?...&Format=CSV   the CSV of the view on screen. Only the Raw view
 *                                                     (ReportStack=2) gives the Raw columns; the normal report
 *                                                     gives JAA's textbox columns, as the real site does.
 *   GET  /__ctl?<switch> (&reset=1)                   flips the test switches below
 *
 * Switches: fixture=<name>, export=down|html|truncated, columns=changed, signout=after-run|after-export,
 *           company=other, departments=2, delayMs=<n>, blank=card|department|receipt|date,
 *           rawlink=missing (the report shows no "Switch to raw view" link).
 * Extra:    signout=after-export ends the session once one export was served (signed out partway).
 *           GET /__ctl returns the state plus counters (reportRuns, exportHits, loginHits).
 *
 * LOCAL ONLY. Every credential is made up; nothing here talks to the real advancefleetcard.com.
 */
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, 'fixtures');
const PORT = Number(process.env.JAA_FAKE_PORT || 5186);
const HOST = '127.0.0.1';
const COOKIE = 'JAAFAKESID';
const ROAM_CODE = '00002920';
const OTHER_CODE = '00009999';

const DEFAULTS = {
  fixture: 'basic',
  export: 'ok',            // ok | down | html | truncated
  columns: 'ok',           // ok | changed
  signout: 'none',         // none | after-run | after-export
  company: 'roam',         // roam | other
  departments: 1,          // 1 | 2
  delayMs: 0,
  blank: '',               // '' | card | department | receipt | date
  rawlink: 'ok',           // ok | missing
};

let ctl = { ...DEFAULTS };
let counters = { loginHits: 0, reportRuns: 0, exportHits: 0 };
const sessions = new Map(); // sid -> { signedIn, csv, reportId, reportAt }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function getSession(req, res) {
  const cookies = parseCookies(req.headers.cookie);
  let sid = cookies[COOKIE];
  let s = sid ? sessions.get(sid) : null;
  if (!s) {
    sid = randomBytes(12).toString('hex');
    s = { sid, signedIn: false, csv: '', reportId: null, reportAt: 0, view: 'report' };
    sessions.set(sid, s);
    res.setHeader('Set-Cookie', `${COOKIE}=${sid}; Path=/; HttpOnly; SameSite=Lax`);
  }
  return s;
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}
function redirect(res, to) {
  res.writeHead(302, { Location: to, 'Cache-Control': 'no-store' });
  res.end();
}

function esc(v) {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

/** Small RFC-4180-ish splitter good enough for the fixtures. */
function splitCsv(text) {
  const s = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows = [];
  let row = [];
  let field = '';
  let q = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; } else q = false;
      } else field += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

const HEADER = 'COMPANY_CODE,COMPANY_NAME,DEPARTMENT_NAME,CARD_CODE,LICENSE_NUMBER,VEHICLE_MODEL,RECEIPT_NUMBER,AMOUNT,TRANS_DATE,MILEAGE,FUEL_TYPE,DISPLAY_FUEL_AMOUNT,DISPLAY_FUEL_QUANTITY,DISPLAY_OIL_AMOUNT,DISPLAY_BATTERY_AMOUNT,DISPLAY_LABOUR_AMOUNT,DISPLAY_OTHER_AMOUNT,DISPLAY_BODY_PARTS_AMOUNT,DISPLAY_ENGINE_PARTS_AMOUNT,DISPLAY_TYRE_AMOUNT,VENDOR_NAME,DRIVER_REFERENCE_NUMBER,DRIVER_NAME,RESPONSE';

function readFixture(name) {
  const clean = String(name || 'basic').replace(/[^a-zA-Z0-9_-]/g, '');
  const file = join(FIXTURES, `${clean}.csv`);
  if (!existsSync(file)) return null;
  return readFileSync(file, 'utf8');
}

function dateOf(transDate) {
  const s = String(transDate || '').trim();
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return `${m[3]}-${String(Number(m[1])).padStart(2, '0')}-${String(Number(m[2])).padStart(2, '0')}`;
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return null;
}

/** The CSV the report returns for a date range, after the test switches. */
function buildReportCsv(fromYmd, toYmd) {
  const raw = readFixture(ctl.fixture);
  if (raw == null) return null;
  let table = splitCsv(raw);
  if (!table.length) return null;
  const header = table[0].slice();
  const col = (name) => header.indexOf(name);
  const rows = table.slice(1).map((r) => r.slice());

  const code = ctl.company === 'other' ? OTHER_CODE : ROAM_CODE;
  const out = [];
  const fromMonth = fromYmd.slice(0, 7);
  for (const r of rows) {
    while (r.length < header.length) r.push('');
    const d = dateOf(r[col('TRANS_DATE')]);
    if (!d) continue;
    const isFee = /service fee/i.test(r[col('VENDOR_NAME')] || '') || String(r[col('FUEL_TYPE')] || '').toUpperCase() === '(NONE)';
    let inRange = d >= fromYmd && d <= toYmd;
    if (!inRange && isFee) {
      // A fee is dated the 1st of its month and may sit before the range start (the engine allows it).
      inRange = d === `${d.slice(0, 7)}-01` && d.slice(0, 7) === fromMonth && d <= toYmd;
    }
    if (!inRange) continue;
    if (ctl.company === 'other') r[col('COMPANY_CODE')] = OTHER_CODE;
    if (r[col('COMPANY_CODE')] !== code) continue;
    out.push(r);
  }

  // blank=... makes one row incomplete, to prove the engine notices.
  if (ctl.blank && out.length) {
    const first = out[0];
    if (ctl.blank === 'card') first[col('CARD_CODE')] = '';
    if (ctl.blank === 'department') first[col('DEPARTMENT_NAME')] = '';
    if (ctl.blank === 'receipt') first[col('RECEIPT_NUMBER')] = '';
    if (ctl.blank === 'date') first[col('TRANS_DATE')] = '';
  }

  let head = header;
  if (ctl.columns === 'changed') {
    head = header.slice();
    const i = head.indexOf('AMOUNT');
    if (i >= 0) head[i] = 'AMT';
  }

  let text = head.join(',') + '\r\n' + (out.length ? out.map((r) => r.map(esc).join(',')).join('\r\n') + '\r\n' : '');
  if (ctl.export === 'truncated' && text.length > 40) {
    // cut the LAST row in the middle so it has fewer fields than the header
    const body = text.endsWith('\r\n') ? text.slice(0, -2) : text;
    const lastStart = body.lastIndexOf('\r\n') + 2;
    text = body.slice(0, lastStart + 40);
  }
  return text;
}

function page(title, body, script = '') {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}${script}</body></html>`;
}

function loginPage(error = '') {
  return page('Log In', `
<h1>Advance Fleet Card</h1>
<h2>Log In</h2>
${error ? `<p role="alert" id="loginError">${error}</p>` : ''}
<form method="post" action="/login.aspx">
  <p><label for="username">User name</label>
     <input type="text" id="username" name="username" autocomplete="username"></p>
  <p><label for="password">Password</label>
     <input type="password" id="password" name="password" autocomplete="current-password"></p>
  <p><label><input type="checkbox" id="remember" name="remember" value="1"> Remember me</label></p>
  <p><button type="submit" id="LoginButton">Log In</button></p>
</form>
<p><a href="/default.aspx">Home</a></p>`);
}

function defaultPage() {
  return page('Advance Fleet Card', `
<h1>Advance Fleet Card</h1>
<p>Signed in.</p>
<p><a href="/reports/myreports.aspx?report=Company+Transactions">Reports</a></p>`);
}

/** The normal (not Raw) report's CSV: JAA names some columns after its text boxes. */
function normalReportCsv(rawCsv) {
  const cut = rawCsv.indexOf('\r\n');
  const head = (cut < 0 ? rawCsv : rawCsv.slice(0, cut)).split(',');
  head[0] = 'textbox39';
  if (head.length > 2) head[2] = 'textbox92';
  return head.join(',') + (cut < 0 ? '' : rawCsv.slice(cut));
}

/** "Raw with Hdr": the same rows, but JAA swaps two columns in its header. */
function rawWithHeaderCsv(rawCsv) {
  const cut = rawCsv.indexOf('\r\n');
  const head = (cut < 0 ? rawCsv : rawCsv.slice(0, cut)).split(',');
  const a = head.indexOf('FUEL_TYPE');
  const b = head.indexOf('DISPLAY_FUEL_AMOUNT');
  if (a >= 0 && b >= 0) { head[a] = 'DISPLAY_FUEL_AMOUNT'; head[b] = 'FUEL_TYPE'; }
  return head.join(',') + (cut < 0 ? '' : rawCsv.slice(cut));
}

function exportBase(reportId, stack, fileName) {
  return `/Reserved.ReportViewerWebControl.axd?ReportSession=${reportId}&Culture=1033&ReportStack=${stack}` +
    `&ControlID=ctl00_MainContent_ReportViewer1&OpType=Export&FileName=${fileName}&ContentDisposition=OnlyHtmlInline&Format=`;
}

function viewerJson(exportUrlBase) {
  return `{"ExportUrlBase":"${exportUrlBase.replace(/&/g, '\\u0026')}"}`;
}

// The page's own code for the "Switch to raw view" links: an in-place update, as on the real site.
const DRILL_SCRIPT = `<script>
function fakeDrill(arg) {
  var form = document.getElementById('aspnetForm');
  var body = new URLSearchParams(new FormData(form));
  body.set('__ASYNCPOST', 'true');
  body.set('__EVENTTARGET', 'ctl00$MainContent$rvReport$ctl10$ReportControl');
  body.set('ctl00$MainContent$rvReport$ctl10$ReportControl$ctl02', 'Drillthrough');
  body.set('ctl00$MainContent$rvReport$ctl10$ReportControl$ctl03', arg);
  fetch(form.getAttribute('action'), { method: 'POST', body: body, credentials: 'same-origin',
    headers: { 'X-MicrosoftAjax': 'Delta=true' } })
    .then(function (r) {
      // Signed out meanwhile: the real page is sent to the Log In page.
      if (r.redirected || /login\\.aspx/i.test(r.url)) { location.href = r.url; return null; }
      return r.text();
    })
    .then(function (t) {
      if (t == null) return;
      var area = document.getElementById('reportArea');
      if (area) area.innerHTML = '<p>Raw view</p>';
      var s = document.createElement('script');
      s.type = 'text/javascript';
      s.text = 'var fakeViewer = ' + t + ';';
      document.head.appendChild(s);
    });
  return false;
}
</script>`;

function reportPage({ company = 'roam', departments = 1, exportUrlBase = null, error = '', rawLinks = false, fromDate = '', toDate = '' } = {}) {
  const companyOption = company === 'other'
    ? '<option value="21137">OTHER CO [00009999 ]</option>'
    : '<option value="21136">DIGITAL GOODYS [00002920 ]</option>';
  const deptOptions = ['<option value="0" selected>[All]</option>'];
  if (departments === 2) {
    deptOptions.push('<option value="1">Operations</option>', '<option value="2">Fuel</option>');
  }
  const script = exportUrlBase ? `<script>var ReportViewer = ${viewerJson(exportUrlBase)};</script>` : '';
  const links = rawLinks
    ? `<div id="reportArea"><table><tr><td><a href="javascript:void(0)" onclick="return fakeDrill('774:0')">Switch to raw view</a></td></tr>
<tr><td><a href="javascript:void(0)" onclick="return fakeDrill('777:0')">Switch to raw view with header</a></td></tr></table></div>`
    : '';
  return page('My Reports', `
<h1>My Reports</h1>
${error ? `<p role="alert" id="reportError">${error}</p>` : ''}
<form method="post" id="aspnetForm" action="/reports/myreports.aspx?report=Company+Transactions">
  <input type="hidden" name="__VIEWSTATE" value="fake-viewstate-1" />
  <input type="hidden" name="__EVENTVALIDATION" value="fake-eventvalidation-1" />
  <input type="hidden" name="__EVENTTARGET" value="" />
  <input type="hidden" name="__EVENTARGUMENT" value="" />
  <p><label for="ctl00_MainContent_ddlReports">Report</label>
  <select id="ctl00_MainContent_ddlReports" name="ctl00$MainContent$ddlReports">
    <option value="Company Transactions" selected>Company Transactions</option>
  </select></p>
  <p><label for="ctl00_MainContent_companyUids">Company</label>
  <select id="ctl00_MainContent_companyUids" name="ctl00$MainContent$companyUids">${companyOption}</select></p>
  <p><label for="ctl00_MainContent_departmentId">Department</label>
  <select id="ctl00_MainContent_departmentId" name="ctl00$MainContent$departmentId">${deptOptions.join('')}</select></p>
  <p><label for="ctl00_MainContent_ApprCpnyTransOnly">Approval</label>
  <select id="ctl00_MainContent_ApprCpnyTransOnly" name="ctl00$MainContent$ApprCpnyTransOnly">
    <option value="0" selected>All</option><option value="1">Approved only</option>
  </select></p>
  <p><label for="ctl00_MainContent_fromDate">From</label>
  <input type="text" id="ctl00_MainContent_fromDate" name="ctl00$MainContent$fromDate" value="${String(fromDate).replace(/[^0-9/]/g, '')}" /></p>
  <p><label for="ctl00_MainContent_toDate">To</label>
  <input type="text" id="ctl00_MainContent_toDate" name="ctl00$MainContent$toDate" value="${String(toDate).replace(/[^0-9/]/g, '')}" /></p>
  <p><input type="submit" id="ctl00_MainContent_btnRunReport" name="ctl00$MainContent$btnRunReport" value="Run Report" /></p>
</form>${links}${exportUrlBase ? DRILL_SCRIPT : ''}${script}`);
}

function parseBody(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 2_000_000) req.destroy(); });
    req.on('end', () => resolve(body));
  });
}

function parseForm(text) {
  const out = {};
  for (const pair of String(text || '').split('&')) {
    if (!pair) continue;
    const i = pair.indexOf('=');
    const k = decodeURIComponent((i < 0 ? pair : pair.slice(0, i)).replace(/\+/g, ' '));
    const v = decodeURIComponent((i < 0 ? '' : pair.slice(i + 1)).replace(/\+/g, ' '));
    out[k] = v;
  }
  return out;
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${HOST}:${PORT}`);
    const path = url.pathname.toLowerCase();

    if (path === '/__ctl') {
      if (url.searchParams.get('reset') === '1') {
        ctl = { ...DEFAULTS };
        counters = { loginHits: 0, reportRuns: 0, exportHits: 0 };
        for (const s of sessions.values()) { s.reportId = null; s.csv = ''; s.view = 'report'; }
      } else {
        for (const key of Object.keys(DEFAULTS)) {
          if (!url.searchParams.has(key)) continue;
          const v = url.searchParams.get(key);
          if (key === 'departments') ctl.departments = Number(v) === 2 ? 2 : 1;
          else if (key === 'delayMs') ctl.delayMs = Math.max(0, Math.min(60000, Number(v) || 0));
          else if (key === 'fixture') ctl.fixture = String(v).replace(/[^a-zA-Z0-9_-]/g, '');
          else ctl[key] = v;
        }
      }
      return send(res, 200, JSON.stringify({ ...ctl, counters }), { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    }

    if (ctl.delayMs > 0) await sleep(ctl.delayMs);

    if (path === '/') return redirect(res, '/default.aspx');

    const session = getSession(req, res);

    if (path === '/login.aspx') {
      if (req.method === 'POST') {
        counters.loginHits += 1;
        const form = parseForm(await parseBody(req));
        const user = String(form.username || '').trim();
        const pass = String(form.password || '');
        if (user && pass) {
          session.signedIn = true;
          return redirect(res, '/default.aspx');
        }
        return send(res, 200, loginPage('The user name or password is incorrect.'), { 'Content-Type': 'text/html; charset=utf-8' });
      }
      return send(res, 200, loginPage(), { 'Content-Type': 'text/html; charset=utf-8' });
    }

    if (path === '/default.aspx') {
      if (!session.signedIn) return redirect(res, '/login.aspx');
      return send(res, 200, defaultPage(), { 'Content-Type': 'text/html; charset=utf-8' });
    }

    if (path === '/reports/myreports.aspx') {
      if (!session.signedIn) return redirect(res, '/login.aspx');
      if (req.method === 'POST') {
        const form = parseForm(await parseBody(req));
        if (form.__ASYNCPOST === 'true') {
          // The "Switch to raw view" click.
          const arg = String(form['ctl00$MainContent$rvReport$ctl10$ReportControl$ctl03'] || '');
          if (!session.reportId || form['ctl00$MainContent$rvReport$ctl10$ReportControl$ctl02'] !== 'Drillthrough' ||
              !['774:0', '777:0'].includes(arg)) {
            return send(res, 500, 'Report session expired', { 'Content-Type': 'text/plain' });
          }
          session.view = arg === '774:0' ? 'raw' : 'rawhdr';
          const name = arg === '774:0' ? 'Company+Transactions+-+Raw' : 'Company+Transactions+-+Raw+with+Hdr';
          return send(res, 200, viewerJson(exportBase(session.reportId, 2, name)), { 'Content-Type': 'text/plain; charset=utf-8' });
        }
        counters.reportRuns += 1;
        const fromRaw = String(form['ctl00$MainContent$fromDate'] || '').trim();
        const toRaw = String(form['ctl00$MainContent$toDate'] || '').trim();
        const fm = fromRaw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
        const tm = toRaw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
        if (!fm || !tm) {
          return send(res, 200, reportPage({ company: ctl.company, departments: ctl.departments, error: 'Pick a From and To date.' }), { 'Content-Type': 'text/html; charset=utf-8' });
        }
        const fromYmd = `${fm[3]}-${String(Number(fm[1])).padStart(2, '0')}-${String(Number(fm[2])).padStart(2, '0')}`;
        const toYmd = `${tm[3]}-${String(Number(tm[1])).padStart(2, '0')}-${String(Number(tm[2])).padStart(2, '0')}`;
        const csv = buildReportCsv(fromYmd, toYmd);
        if (csv == null) {
          return send(res, 200, reportPage({ company: ctl.company, departments: ctl.departments, error: 'Report could not be run.' }), { 'Content-Type': 'text/html; charset=utf-8' });
        }
        session.csv = csv;
        session.reportId = randomBytes(8).toString('hex');
        session.reportAt = Date.now();
        session.view = 'report';
        if (ctl.signout === 'after-run') session.signedIn = false;
        const base = exportBase(session.reportId, 1, 'Company+Transactions');
        return send(res, 200, reportPage({
          company: ctl.company, departments: ctl.departments, exportUrlBase: base, rawLinks: ctl.rawlink !== 'missing', fromDate: fromRaw, toDate: toRaw,
        }), { 'Content-Type': 'text/html; charset=utf-8' });
      }
      return send(res, 200, reportPage({ company: ctl.company, departments: ctl.departments }), { 'Content-Type': 'text/html; charset=utf-8' });
    }

    if (path === '/reserved.reportviewerwebcontrol.axd') {
      if (!session.signedIn) return redirect(res, '/login.aspx');
      const sid = url.searchParams.get('ReportSession');
      if (!sid || sid !== session.reportId) return send(res, 500, 'Report session expired', { 'Content-Type': 'text/plain' });
      if (ctl.export === 'down') return send(res, 503, 'Service Unavailable', { 'Content-Type': 'text/html; charset=utf-8' });
      if (ctl.export === 'html') return send(res, 200, '<!doctype html><html><body><h1>Report viewer error</h1></body></html>', { 'Content-Type': 'text/html; charset=utf-8' });
      counters.exportHits += 1;
      const stack = url.searchParams.get('ReportStack');
      const raw = stack === '2' && session.view === 'raw';
      const body = raw ? session.csv
        : stack === '2' && session.view === 'rawhdr' ? rawWithHeaderCsv(session.csv)
        : normalReportCsv(session.csv);
      if (ctl.signout === 'after-export') session.signedIn = false;
      return send(res, 200, body, {
        'Content-Type': 'text/csv; charset=us-ascii',
        'Content-Disposition': `attachment; filename="${raw ? 'Company Transactions %2D Raw' : 'Company Transactions'}.csv"`,
      });
    }

    send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });
  } catch (err) {
    send(res, 500, `Fake JAA site error: ${err && err.message ? err.message : err}`, { 'Content-Type': 'text/plain' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Fake JAA site: http://${HOST}:${PORT} (fixtures: ${FIXTURES})`);
});
