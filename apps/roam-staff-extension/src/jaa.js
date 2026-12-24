/*
 * Pure rules shared by the service worker, the JAA page reader and the Roam
 * page bridge. Classic script: it sets globalThis.RoamStaffJaa so content
 * scripts can use it, and the module service worker imports it for that effect.
 * No network, no storage, no DOM.
 */
(function (root) {
  'use strict';

  const JAA_ORIGIN = 'https://www.advancefleetcard.com';
  const FAKE_JAA_ORIGIN = 'http://127.0.0.1:5186';
  const FAKE_JAA_HOST = FAKE_JAA_ORIGIN + '/*';
  const REPORT_PATH = '/reports/myreports.aspx?report=Company+Transactions';
  const PROD_API_BASE = 'https://csfllzzastacofsvcdsc.supabase.co/functions/v1';
  const API_PATH_PREFIX = '/fleet-fuel/jaa-pull/';
  const ROAM_ORIGINS = ['https://roamfleet.co', 'https://www.roamfleet.co'];
  const LOCAL_FLEET_PORTS = ['3002', '3003', '3004', '5181', '5191', '5201'];
  const LOCAL_API_PORTS = ['3002', '3003', '3004', '5181', '5191', '5201', '54321', '54421', '54521'];
  const REQUEST_GAP_MS = 1500;
  const MAX_CHUNK_DAYS = 31;
  const MAX_RANGE_DAYS = 366;
  const ROW_CAP = 200;
  const MAX_PART_BYTES = 900 * 1024; // the server takes up to 1 MB per part
  const CSV_HEADER = 'COMPANY_CODE,COMPANY_NAME,DEPARTMENT_NAME,CARD_CODE,LICENSE_NUMBER,VEHICLE_MODEL,' +
    'RECEIPT_NUMBER,AMOUNT,TRANS_DATE,MILEAGE,FUEL_TYPE,DISPLAY_FUEL_AMOUNT,DISPLAY_FUEL_QUANTITY,' +
    'DISPLAY_OIL_AMOUNT,DISPLAY_BATTERY_AMOUNT,DISPLAY_LABOUR_AMOUNT,DISPLAY_OTHER_AMOUNT,' +
    'DISPLAY_BODY_PARTS_AMOUNT,DISPLAY_ENGINE_PARTS_AMOUNT,DISPLAY_TYRE_AMOUNT,VENDOR_NAME,' +
    'DRIVER_REFERENCE_NUMBER,DRIVER_NAME,RESPONSE';
  const CSV_COLUMNS = CSV_HEADER.split(',').length;
  const STOP_REASONS = [
    'signin_timeout', 'cancelled', 'signed_out', 'site_changed', 'site_down', 'export_unreadable',
    'export_incomplete', 'wrong_account', 'paused', 'idle_timeout',
  ];
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  /** The dev build is the only one that lists the fake JAA host. */
  function isDevManifest(manifest) {
    return Boolean(manifest && Array.isArray(manifest.host_permissions) &&
      manifest.host_permissions.includes(FAKE_JAA_HOST));
  }

  function parseUrl(value) {
    try { return new URL(String(value)); } catch (_) { return null; }
  }

  function isLocalHttp(u, ports) {
    return Boolean(u) && u.protocol === 'http:' &&
      (u.hostname === 'localhost' || u.hostname === '127.0.0.1') && ports.includes(u.port);
  }

  function isAllowedRoamOrigin(origin, dev) {
    if (ROAM_ORIGINS.includes(origin)) return true;
    if (!dev) return false;
    const u = parseUrl(origin);
    return isLocalHttp(u, LOCAL_FLEET_PORTS) && u.origin === origin;
  }

  /** A START or OPEN must come from a Fleet Admin page (/admin/...). */
  function isAllowedRoamSenderUrl(url, dev) {
    const u = parseUrl(url);
    if (!u || !isAllowedRoamOrigin(u.origin, dev)) return false;
    return u.pathname === '/admin' || u.pathname.startsWith('/admin/');
  }

  function isAllowedJaaOrigin(origin, dev) {
    return origin === JAA_ORIGIN || (Boolean(dev) && origin === FAKE_JAA_ORIGIN);
  }

  function isAllowedApiBase(value, dev) {
    const base = String(value || '').replace(/\/+$/, '');
    if (base === PROD_API_BASE) return true;
    if (!dev) return false;
    const u = parseUrl(base);
    return isLocalHttp(u, LOCAL_API_PORTS) && u.pathname.replace(/\/+$/, '') === '/functions/v1' &&
      !u.search && !u.hash;
  }

  function isAllowedApiPath(path) {
    const p = String(path || '');
    return p.startsWith(API_PATH_PREFIX) && /^\/fleet-fuel\/jaa-pull\/[a-z]+$/.test(p);
  }

  function isIsoDay(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const d = new Date(value + 'T00:00:00Z');
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
  }

  function dayMs(iso) { return Date.parse(iso + 'T00:00:00Z'); }
  function isoFromMs(ms) { return new Date(ms).toISOString().slice(0, 10); }
  const DAY = 86400000;

  /** Inclusive day count of fromDate..toDate. */
  function rangeDays(fromDate, toDate) {
    return Math.round((dayMs(toDate) - dayMs(fromDate)) / DAY) + 1;
  }

  /** Split fromDate..toDate (inclusive, YYYY-MM-DD) into chunks of at most maxDays. */
  function splitDateRange(fromDate, toDate, maxDays) {
    const size = Number.isInteger(maxDays) && maxDays > 0 ? maxDays : MAX_CHUNK_DAYS;
    if (!isIsoDay(fromDate) || !isIsoDay(toDate) || dayMs(fromDate) > dayMs(toDate)) return [];
    const out = [];
    let start = dayMs(fromDate);
    const end = dayMs(toDate);
    while (start <= end) {
      const stop = Math.min(end, start + (size - 1) * DAY);
      out.push({ fromDate: isoFromMs(start), toDate: isoFromMs(stop) });
      start = stop + DAY;
    }
    return out;
  }

  /** 2026-12-07 → 12/07/2026 (the JAA report's date boxes). */
  function toJaaDate(iso) {
    if (!isIsoDay(iso)) return null;
    return iso.slice(5, 7) + '/' + iso.slice(8, 10) + '/' + iso.slice(0, 4);
  }

  /** "7–20 Dec", "28 Nov–20 Dec", "28 Dec 2026–3 Jan 2027". */
  function rangeLabel(fromDate, toDate) {
    const a = new Date(fromDate + 'T00:00:00Z');
    const b = new Date(toDate + 'T00:00:00Z');
    const da = a.getUTCDate(), db = b.getUTCDate();
    const ma = MONTHS[a.getUTCMonth()], mb = MONTHS[b.getUTCMonth()];
    const ya = a.getUTCFullYear(), yb = b.getUTCFullYear();
    if (fromDate === toDate) return db + ' ' + mb;
    if (ya !== yb) return da + ' ' + ma + ' ' + ya + '\u2013' + db + ' ' + mb + ' ' + yb;
    if (ma === mb) return da + '\u2013' + db + ' ' + mb;
    return da + ' ' + ma + '\u2013' + db + ' ' + mb;
  }

  function readingLabel(fromDate, toDate) {
    return 'Reading ' + rangeLabel(fromDate, toDate);
  }

  function jwtRole(token) {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) return null;
    try {
      const json = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const pad = json + '='.repeat((4 - (json.length % 4)) % 4);
      const decoded = typeof atob === 'function' ? atob(pad) : Buffer.from(pad, 'base64').toString('utf8');
      const claims = JSON.parse(decoded);
      return claims && typeof claims.role === 'string' ? claims.role : null;
    } catch (_) {
      return null;
    }
  }

  /** The public key must be the publishable/anon key, never a master key. */
  function isPublicKey(value) {
    if (typeof value !== 'string' || value.length < 10 || value.length > 500) return false;
    if (/^sb_secret_/i.test(value)) return false;
    const role = jwtRole(value);
    return role === null || role === 'anon';
  }

  function validTicket(ticket) {
    return typeof ticket === 'string' && /^[A-Za-z0-9_-]{20,200}$/.test(ticket);
  }

  function validUuid(id) {
    return typeof id === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
  }

  /**
   * Check the START payload from the Fleet Admin page. jaaOrigin is accepted only
   * by the dev build and only as the fake JAA site.
   */
  function validateStartPayload(payload, dev) {
    const bad = (field) => ({ ok: false, code: 'BAD_REQUEST', field, message: 'The run details are not valid.' });
    if (!payload || typeof payload !== 'object') return bad('payload');
    if (!validUuid(payload.runId)) return bad('runId');
    if (!validTicket(payload.ticket)) return bad('ticket');
    if (!isAllowedApiBase(payload.apiBase, dev)) return bad('apiBase');
    if (!isPublicKey(payload.publicKey)) return bad('publicKey');
    if (!isIsoDay(payload.fromDate) || !isIsoDay(payload.toDate)) return bad('dates');
    if (dayMs(payload.fromDate) > dayMs(payload.toDate)) return bad('dates');
    if (rangeDays(payload.fromDate, payload.toDate) > MAX_RANGE_DAYS) return bad('dates');
    const codes = payload.companyCodes;
    if (!Array.isArray(codes) || codes.length < 1 || codes.length > 10) return bad('companyCodes');
    const companyCodes = [];
    for (const raw of codes) {
      const code = String(raw == null ? '' : raw).trim();
      if (!/^\d{4,12}$/.test(code)) return bad('companyCodes');
      companyCodes.push(code);
    }
    let jaaOrigin = JAA_ORIGIN;
    if (payload.jaaOrigin !== undefined && payload.jaaOrigin !== null) {
      if (!dev || payload.jaaOrigin !== FAKE_JAA_ORIGIN) return bad('jaaOrigin');
      jaaOrigin = FAKE_JAA_ORIGIN;
    }
    let rowCap = ROW_CAP;
    if (payload.rowCap !== undefined && payload.rowCap !== null) {
      if (!Number.isInteger(payload.rowCap) || payload.rowCap < 1 || payload.rowCap > ROW_CAP) return bad('rowCap');
      rowCap = payload.rowCap;
    }
    return {
      ok: true,
      value: {
        runId: payload.runId,
        ticket: payload.ticket,
        apiBase: String(payload.apiBase).replace(/\/+$/, ''),
        publicKey: payload.publicKey,
        fromDate: payload.fromDate,
        toDate: payload.toDate,
        companyCodes,
        jaaOrigin,
        rowCap,
      },
    };
  }

  function isSignInPath(pathname) {
    return String(pathname || '').toLowerCase().replace(/\/+$/, '') === '/login.aspx';
  }

  /** "DIGITAL GOODYS [00002920 ]" → "00002920". */
  function companyCodeFromText(text) {
    const m = String(text || '').match(/\[\s*(\d+)\s*\]/);
    return m ? m[1] : null;
  }

  /** The company options whose code Roam allows, in page order. */
  function allowedCompanies(options, companyCodes) {
    const allow = new Set((companyCodes || []).map((c) => String(c).trim()));
    const out = [];
    for (const option of options || []) {
      if (!option || option.value == null || option.value === '') continue;
      const code = companyCodeFromText(option.text);
      if (code && allow.has(code)) out.push({ value: String(option.value), code, text: String(option.text || '').trim() });
    }
    return out;
  }

  const SEL = {
    report: 'ctl00_MainContent_ddlReports',
    company: 'ctl00_MainContent_companyUids',
    department: 'ctl00_MainContent_departmentId',
    approved: 'ctl00_MainContent_ApprCpnyTransOnly',
    // Seen on the real site 21 Dec 2026.
    fromDate: 'ctl00_MainContent_fromDate',
    toDate: 'ctl00_MainContent_toDate',
    run: 'ctl00_MainContent_btnRunReport',
  };

  function hasOption(field, value) {
    return Boolean(field && (field.options || []).some((o) => String(o.value) === String(value)));
  }

  function selectedValues(field) {
    const options = field.options || [];
    const picked = options.filter((o) => o.selected);
    if (picked.length) return picked.map((o) => String(o.value));
    if (!field.multiple && options.length) return [String(options[0].value)];
    return [];
  }

  function fieldKey(field) { return String((field.id || '') + ' ' + (field.name || '')); }

  /** The From and To date boxes: text inputs named/id'd for dates, from/start vs to/end. */
  function findDateFields(fields) {
    const exactFrom = fields.find((f) => f.id === SEL.fromDate);
    const exactTo = fields.find((f) => f.id === SEL.toDate);
    if (exactFrom && exactTo) return { from: exactFrom, to: exactTo };
    const texts = fields.filter((f) => f.tag === 'input' && (!f.type || f.type === 'text' || f.type === 'date') && f.name);
    const datey = texts.filter((f) => /date|dt/i.test(fieldKey(f)) ||
      /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(String(f.value || '').trim()));
    const from = datey.filter((f) => /from|start|begin/i.test(fieldKey(f)));
    const to = datey.filter((f) => !from.includes(f) && /(to|end|thru|through)/i.test(fieldKey(f).replace(/date/ig, '')));
    if (from.length === 1 && to.length === 1) return { from: from[0], to: to[0] };
    if (datey.length === 2 && from.length === 0 && to.length === 0) return { from: datey[0], to: datey[1] };
    return null;
  }

  function findRunButton(fields) {
    const buttons = fields.filter((f) => f.name && ((f.tag === 'input' && f.type === 'submit') ||
      (f.tag === 'button' && (!f.type || f.type === 'submit'))));
    const label = (f) => String(f.value || '') + ' ' + String(f.text || '');
    const exact = buttons.find((f) => f.id === SEL.run);
    if (exact) return exact;
    return buttons.find((f) => /run\s*report/i.test(label(f))) || null;
  }

  /**
   * Build the Company Transactions report post from the page's own form fields.
   * fields: [{tag, type, name, id, value, checked, disabled, multiple, text, options:[{value,text,selected}]}]
   * Returns {ok, entries:[[name, value]...]} or {ok:false, reason}.
   */
  function buildReportEntries(fields, opts) {
    const list = Array.isArray(fields) ? fields : [];
    const byId = (id) => list.find((f) => f.id === id);
    const company = byId(SEL.company);
    const department = byId(SEL.department);
    const approved = byId(SEL.approved);
    const report = byId(SEL.report);
    if (!company || !department || !approved || !report) return { ok: false, reason: 'site_changed' };
    if (!opts || !hasOption(company, opts.companyValue)) return { ok: false, reason: 'wrong_account' };
    if (!hasOption(department, '0') || !hasOption(approved, '0')) return { ok: false, reason: 'site_changed' };
    const dates = findDateFields(list);
    const run = findRunButton(list);
    if (!dates || !run) return { ok: false, reason: 'site_changed' };
    const from = toJaaDate(opts.fromDate);
    const to = toJaaDate(opts.toDate);
    if (!from || !to) return { ok: false, reason: 'site_changed' };

    const entries = [];
    for (const f of list) {
      if (!f || !f.name || f.disabled) continue;
      const type = String(f.type || '').toLowerCase();
      if (f.tag === 'button' || (f.tag === 'input' && ['submit', 'button', 'image', 'reset', 'file'].includes(type))) continue;
      if (f.tag === 'input' && (type === 'checkbox' || type === 'radio') && !f.checked) continue;
      if (f === company) { entries.push([f.name, String(opts.companyValue)]); continue; }
      if (f === department) { entries.push([f.name, '0']); continue; }
      if (f === approved) { entries.push([f.name, '0']); continue; }
      if (f === dates.from) { entries.push([f.name, from]); continue; }
      if (f === dates.to) { entries.push([f.name, to]); continue; }
      if (f.tag === 'select') {
        for (const v of selectedValues(f)) entries.push([f.name, v]);
        continue;
      }
      if (f.tag === 'input' && (type === 'checkbox' || type === 'radio')) {
        entries.push([f.name, f.value == null || f.value === '' ? 'on' : String(f.value)]);
        continue;
      }
      entries.push([f.name, f.value == null ? '' : String(f.value)]);
    }
    entries.push([run.name, String(run.value || run.text || 'Run Report')]);
    return { ok: true, entries };
  }

  function validExportBase(escaped) {
    let value;
    try { value = JSON.parse('"' + escaped + '"'); } catch (_) { return null; }
    if (!/Reserved\.ReportViewerWebControl\.axd/i.test(value)) return null;
    if (!/OpType=Export/i.test(value) || !/Format=$/.test(value)) return null;
    return value;
  }

  /** Pull "ExportUrlBase":"…" out of the report page HTML, with \u0026 etc. unescaped. */
  function extractExportUrlBase(html) {
    const m = String(html || '').match(/"ExportUrlBase"\s*:\s*"((?:[^"\\]|\\.)*)"/);
    return m ? validExportBase(m[1]) : null;
  }

  // The file JAA gives only after "Switch to raw view" is clicked on the drawn report (seen 21 Dec 2026).
  // The report's own export ("Company Transactions") and "Raw with Hdr" have other columns.
  const RAW_FILE_NAME = 'Company Transactions - Raw';
  const RAW_LINK_TEXT = 'Switch to raw view';

  function exportFileName(exportUrlBase) {
    const q = String(exportUrlBase || '').split('?')[1] || '';
    const m = q.match(/(?:^|&)FileName=([^&]*)/);
    if (!m) return null;
    try { return decodeURIComponent(m[1].replace(/\+/g, ' ')); } catch (_) { return null; }
  }

  /** Every Raw view export link in the page, in page order. */
  function findRawExportUrlBases(html) {
    const re = /"ExportUrlBase"\s*:\s*"((?:[^"\\]|\\.)*)"/g;
    const out = [];
    let m;
    while ((m = re.exec(String(html || '')))) {
      const value = validExportBase(m[1]);
      if (value && exportFileName(value) === RAW_FILE_NAME) out.push(value);
    }
    return out;
  }

  /** The newest Raw view export link not in `seen` (those were there before the click), or null. */
  function findRawExportUrlBase(html, seen) {
    const skip = new Set(seen || []);
    const fresh = findRawExportUrlBases(html).filter((v) => !skip.has(v));
    return fresh.length ? fresh[fresh.length - 1] : null;
  }

  /** The report picker shows Company Transactions (its value is a report path ending in that name). */
  function isCompanyTransactionsReport(value, text) {
    const last = String(value || '').split('/').pop().trim().toLowerCase();
    return last === 'company transactions' || String(text || '').trim().toLowerCase() === 'company transactions';
  }

  function isRawLinkText(text) {
    return String(text || '').replace(/\s+/g, ' ').trim().toLowerCase() === RAW_LINK_TEXT.toLowerCase();
  }

  /** The CSV export URL, only if it stays on the JAA origin. */
  function exportCsvUrl(exportUrlBase, jaaOrigin) {
    if (!exportUrlBase) return null;
    let u;
    try { u = new URL(exportUrlBase + 'CSV', jaaOrigin + '/'); } catch (_) { return null; }
    if (u.origin !== jaaOrigin) return null;
    return u.href;
  }

  function looksLikeHtml(text) {
    return /^\s*</.test(String(text || '')) || /<html[\s>]|<!doctype html/i.test(String(text || '').slice(0, 2000));
  }

  function hasPasswordField(html) {
    return /<input[^>]*type\s*=\s*["']?password/i.test(String(html || ''));
  }

  /**
   * Decide what an export answer means, from facts the page reader collected.
   * {networkError, status, url, contentType, text, jaaOrigin}
   */
  function classifyExport(answer) {
    if (!answer || answer.networkError) return { ok: false, reason: 'site_down' };
    const u = parseUrl(answer.url);
    if (u && isSignInPath(u.pathname)) return { ok: false, reason: 'signed_out' };
    if (answer.status === 200 && looksLikeHtml(answer.text) && hasPasswordField(answer.text)) {
      return { ok: false, reason: 'signed_out' };
    }
    if (answer.status >= 500 || answer.status === 0) return { ok: false, reason: 'site_down' };
    if (answer.status !== 200) return { ok: false, reason: 'export_unreadable' };
    if (/text\/html/i.test(String(answer.contentType || '')) || looksLikeHtml(answer.text)) {
      return { ok: false, reason: 'export_unreadable' };
    }
    return { ok: true };
  }

  /**
   * Split CSV text into raw records (quoted commas, CRLF/LF and newlines inside
   * quotes are kept inside one record). Lines are not read or changed.
   */
  function splitCsvRecords(text) {
    const s = String(text == null ? '' : text).replace(/^\uFEFF/, '');
    const records = [];
    const fieldCounts = [];
    let inQuotes = false;
    let start = 0;
    let fields = 1;
    let i = 0;
    const push = (end) => {
      const raw = s.slice(start, end);
      if (raw.length > 0) { records.push(raw); fieldCounts.push(fields); }
    };
    while (i < s.length) {
      const ch = s[i];
      if (ch === '"') {
        if (inQuotes && s[i + 1] === '"') { i += 2; continue; }
        inQuotes = !inQuotes;
      } else if (!inQuotes && ch === ',') {
        fields += 1;
      } else if (!inQuotes && (ch === '\n' || ch === '\r')) {
        push(i);
        if (ch === '\r' && s[i + 1] === '\n') i += 1;
        start = i + 1;
        fields = 1;
      }
      i += 1;
    }
    if (start < s.length) push(s.length);
    return { records, fieldCounts, endsInQuotes: inQuotes };
  }

  /**
   * Check a whole export: the header must be exactly the contract header and
   * every line must be complete. Returns {ok, rows:[raw record...]} or {ok:false, reason}.
   */
  function checkCsv(text) {
    const parsed = splitCsvRecords(text);
    if (!parsed.records.length) return { ok: false, reason: 'export_unreadable' };
    if (parsed.records[0].trim() !== CSV_HEADER) return { ok: false, reason: 'site_changed' };
    if (parsed.endsInQuotes) return { ok: false, reason: 'export_incomplete' };
    for (let r = 1; r < parsed.records.length; r++) {
      if (parsed.fieldCounts[r] !== CSV_COLUMNS) return { ok: false, reason: 'export_incomplete' };
    }
    return { ok: true, rows: parsed.records.slice(1) };
  }

  function byteLength(text) {
    if (typeof TextEncoder === 'function') return new TextEncoder().encode(text).length;
    return unescape(encodeURIComponent(text)).length;
  }

  /** Parts of header + at most rowCap rows (and under the size limit), CRLF line ends. */
  function chunkCsvRows(rows, rowCap, maxBytes) {
    const cap = Number.isInteger(rowCap) && rowCap > 0 ? Math.min(rowCap, ROW_CAP) : ROW_CAP;
    const limit = Number.isInteger(maxBytes) && maxBytes > 0 ? maxBytes : MAX_PART_BYTES;
    const headerBytes = byteLength(CSV_HEADER + '\r\n');
    const parts = [];
    let current = [];
    let bytes = headerBytes;
    const flush = () => {
      if (!current.length) return;
      parts.push(CSV_HEADER + '\r\n' + current.join('\r\n') + '\r\n');
      current = [];
      bytes = headerBytes;
    };
    for (const row of rows || []) {
      const rowBytes = byteLength(row) + 2;
      if (current.length && (current.length >= cap || bytes + rowBytes > limit)) flush();
      current.push(row);
      bytes += rowBytes;
    }
    flush();
    if (!parts.length) parts.push(CSV_HEADER + '\r\n');
    return parts;
  }

  function nextRequestDelay(lastAt, now, minMs) {
    const gap = Number.isFinite(minMs) ? minMs : REQUEST_GAP_MS;
    if (!Number.isFinite(lastAt) || lastAt <= 0) return 0;
    return Math.max(0, gap - ((Number.isFinite(now) ? now : Date.now()) - lastAt));
  }

  /** Map a failed rows/finish answer from the server to a stop reason. */
  function serverStopReason(res) {
    const body = res && res.body && typeof res.body === 'object' ? res.body : {};
    const code = String(body.error || body.code || '');
    const status = res ? res.status : 0;
    if (body.stopReason && STOP_REASONS.includes(body.stopReason)) return body.stopReason;
    if (code === 'JAA_PULL_PAUSED' || status === 423) return 'paused';
    if (status === 413) return 'export_unreadable';
    if (code === 'JAA_PART_REFUSED' || status === 422) {
      if (STOP_REASONS.includes(body.reason)) return body.reason;
      return 'site_changed'; // e.g. out_of_range: the site answered for other dates
    }
    if (status === 401 || status === 403 || status === 409 || status === 410) return 'cancelled';
    return 'site_down';
  }

  const api = {
    JAA_ORIGIN, FAKE_JAA_ORIGIN, FAKE_JAA_HOST, REPORT_PATH, PROD_API_BASE, API_PATH_PREFIX,
    REQUEST_GAP_MS, MAX_CHUNK_DAYS, MAX_RANGE_DAYS, ROW_CAP, MAX_PART_BYTES, CSV_HEADER, CSV_COLUMNS,
    STOP_REASONS, SEL, RAW_FILE_NAME, RAW_LINK_TEXT,
    exportFileName, findRawExportUrlBase, findRawExportUrlBases, isRawLinkText, isCompanyTransactionsReport,
    isDevManifest, isAllowedRoamOrigin, isAllowedRoamSenderUrl, isAllowedJaaOrigin, isAllowedApiBase,
    isAllowedApiPath, isIsoDay, rangeDays, splitDateRange, toJaaDate, rangeLabel, readingLabel,
    isPublicKey, validTicket, validUuid, validateStartPayload, isSignInPath, companyCodeFromText,
    allowedCompanies, findDateFields, findRunButton, buildReportEntries, extractExportUrlBase,
    exportCsvUrl, looksLikeHtml, hasPasswordField, classifyExport, splitCsvRecords, checkCsv,
    chunkCsvRows, nextRequestDelay, serverStopReason,
  };
  root.RoamStaffJaa = Object.freeze(api);
})(typeof globalThis !== 'undefined' ? globalThis : self);
