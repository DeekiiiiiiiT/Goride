import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import '../src/jaa.js';
import { openOrFocusRunTab } from '../src/run-tabs.js';

const J = globalThis.RoamStaffJaa;
const HERE = dirname(fileURLToPath(import.meta.url));
const APP = join(HERE, '..');
execFileSync(process.execPath, [join(APP, 'scripts/build-extension.mjs')], { stdio: 'pipe' });
const storeManifest = JSON.parse(readFileSync(join(APP, 'dist/store/manifest.json'), 'utf8'));
const devManifest = JSON.parse(readFileSync(join(APP, 'dist/dev/manifest.json'), 'utf8'));

const HEADER = 'COMPANY_CODE,COMPANY_NAME,DEPARTMENT_NAME,CARD_CODE,LICENSE_NUMBER,VEHICLE_MODEL,RECEIPT_NUMBER,AMOUNT,TRANS_DATE,MILEAGE,FUEL_TYPE,DISPLAY_FUEL_AMOUNT,DISPLAY_FUEL_QUANTITY,DISPLAY_OIL_AMOUNT,DISPLAY_BATTERY_AMOUNT,DISPLAY_LABOUR_AMOUNT,DISPLAY_OTHER_AMOUNT,DISPLAY_BODY_PARTS_AMOUNT,DISPLAY_ENGINE_PARTS_AMOUNT,DISPLAY_TYRE_AMOUNT,VENDOR_NAME,DRIVER_REFERENCE_NUMBER,DRIVER_NAME,RESPONSE';
const FUEL = '00002920,DIGITAL GOODYS,UNKNOWN,00002920RN0001,1234AB,2019 TOYOTA ROOMY,ZZ0000000001,5000.0000,12/15/2026 08:55,0,E10-90,5000.0000,22.34,0,0,0.0000,0.0000,0.0000,0.0000,0,FAKE STATION ONE,00000001,TEST DRIVER A,APPR-NEAR GAS BUDGET LIMIT';
const DECLINED = '00002920,DIGITAL GOODYS,UNKNOWN,00002920RN0002,5678CD,2018 NISSAN NOTE,ZZ0000000002,3000.0000,12/16/2026 10:05,0,E10-87,0,0,0,0,0.0000,0.0000,0.0000,0.0000,0,FAKE STATION TWO,00000002,TEST DRIVER B,COMPANY LIMIT EXCEEDED';
const QUOTED = '00002920,DIGITAL GOODYS,UNKNOWN,00002920RN0001,1234AB,2019 TOYOTA ROOMY,ZZ0000000003,2500.0000,12/17/2026 07:30,0,E10-90,2500.0000,11.10,0,0,0.0000,0.0000,0.0000,0.0000,0,"FAKE STATION, HALF WAY TREE","00000001","TEST ""A"" DRIVER",APPROVAL';
const EMBEDDED_NEWLINE = '00002920,DIGITAL GOODYS,UNKNOWN,00002920RN0002,5678CD,2018 NISSAN NOTE,ZZ0000000004,1000.0000,12/18/2026 09:00,0,E10-87,1000.0000,4.40,0,0,0.0000,0.0000,0.0000,0.0000,0,"FAKE STATION\r\nLINE TWO",00000002,TEST DRIVER B,APPROVAL';

function makeRow(i) {
  return FUEL.replace('ZZ0000000001', 'ZZ' + String(i).padStart(10, '0'));
}

describe('manifest', () => {
  const forbidden = ['downloads', 'cookies', 'webRequest', 'webRequestBlocking', 'declarativeNetRequest', 'history', 'scripting', 'debugger', 'management'];

  it('store build: only tabs/storage/alarms and only JAA + roamfleet.co', () => {
    expect(storeManifest.manifest_version).toBe(3);
    expect(storeManifest.name).toBe('Roam staff reader');
    expect(storeManifest.version).toBe('1.0.1');
    expect([...storeManifest.permissions].sort()).toEqual(['alarms', 'storage', 'tabs']);
    expect(storeManifest.optional_permissions).toBeUndefined();
    expect(storeManifest.host_permissions).toEqual([
      'https://www.advancefleetcard.com/*',
      'https://roamfleet.co/*',
      'https://www.roamfleet.co/*',
    ]);
    const all = JSON.stringify(storeManifest);
    expect(all).not.toMatch(/<all_urls>|localhost|127\.0\.0\.1|\*:\/\//);
    for (const p of forbidden) expect(storeManifest.permissions).not.toContain(p);
  });

  it('store build: bridge only on /admin pages, reader only on advancefleetcard.com', () => {
    const bridge = storeManifest.content_scripts.find((s) => s.js.includes('src/roam-bridge.js'));
    const reader = storeManifest.content_scripts.find((s) => s.js.includes('src/page-reader.js'));
    expect(bridge.matches).toEqual(['https://roamfleet.co/admin/*', 'https://www.roamfleet.co/admin/*']);
    expect(reader.matches).toEqual(['https://www.advancefleetcard.com/*']);
    expect(bridge.js[0]).toBe('src/jaa.js');
    expect(reader.js[0]).toBe('src/jaa.js');
  });

  it('dev build adds only local Fleet and the fake JAA site', () => {
    expect([...devManifest.permissions].sort()).toEqual(['alarms', 'storage', 'tabs']);
    const extra = devManifest.host_permissions.filter((h) => !storeManifest.host_permissions.includes(h));
    expect(extra).toContain('http://127.0.0.1:5181/*');
    expect(extra).toContain('http://localhost:3002/*');
    expect(extra).toContain('http://127.0.0.1:5186/*');
    for (const h of extra) expect(h).toMatch(/^http:\/\/(localhost|127\.0\.0\.1):(3002|3003|3004|5181|5191|5201|5186)\/\*$/);
    expect(extra).not.toContain('http://localhost:5186/*');
    const fakeReader = devManifest.content_scripts.find((s) => s.matches.includes('http://127.0.0.1:5186/*'));
    expect(fakeReader.js).toEqual(['src/jaa.js', 'src/page-reader.js']);
    expect(J.isDevManifest(devManifest)).toBe(true);
    expect(J.isDevManifest(storeManifest)).toBe(false);
    for (const p of forbidden) expect(devManifest.permissions).not.toContain(p);
  });

  it('no source file touches cookies, downloads, password fill or clicks (only Run Report and Switch to raw view)', () => {
    const dir = join(APP, 'src');
    for (const file of readdirSync(dir)) {
      const src = readFileSync(join(dir, file), 'utf8');
      expect(src, file).not.toMatch(/chrome\.cookies|document\.cookie|chrome\.downloads|localStorage|webRequest/);
      expect(src, file).not.toMatch(/password[^\n]*\.value\s*=/i);
      expect(src, file).not.toMatch(/chrome\.storage\.local/);
      const clicks = src.match(/[\w$.]*\.click\(\)/g) || [];
      // The page reader presses the report's Run Report button and the drawn report's "Switch to raw view" link.
      // Nothing else is ever clicked: never Log In.
      expect(clicks, file).toEqual(file === 'page-reader.js' ? ['run.click()', 'link.click()'] : []);
      expect(src, file).not.toMatch(/LoginButton/i);
    }
  });
});

describe('allowed origins', () => {
  it('Roam: production always, local Fleet only in dev, /admin pages only for senders', () => {
    expect(J.isAllowedRoamOrigin('https://roamfleet.co', false)).toBe(true);
    expect(J.isAllowedRoamOrigin('https://www.roamfleet.co', false)).toBe(true);
    expect(J.isAllowedRoamOrigin('https://evil.roamfleet.co', false)).toBe(false);
    expect(J.isAllowedRoamOrigin('http://roamfleet.co', false)).toBe(false);
    expect(J.isAllowedRoamOrigin('http://127.0.0.1:5181', false)).toBe(false);
    expect(J.isAllowedRoamOrigin('http://127.0.0.1:5181', true)).toBe(true);
    expect(J.isAllowedRoamOrigin('http://localhost:3003', true)).toBe(true);
    expect(J.isAllowedRoamOrigin('http://localhost:3000', true)).toBe(false);
    expect(J.isAllowedRoamSenderUrl('https://roamfleet.co/admin/gas-cards', false)).toBe(true);
    expect(J.isAllowedRoamSenderUrl('https://roamfleet.co/fleet/gas-cards', false)).toBe(false);
    expect(J.isAllowedRoamSenderUrl('https://roamfleet.co/administrator', false)).toBe(false);
    expect(J.isAllowedRoamSenderUrl('http://127.0.0.1:5181/admin/gas-cards', true)).toBe(true);
    expect(J.isAllowedRoamSenderUrl('http://127.0.0.1:5181/admin/gas-cards', false)).toBe(false);
  });

  it('JAA: the real site always, the fake site only in dev and only as 127.0.0.1:5186', () => {
    expect(J.isAllowedJaaOrigin('https://www.advancefleetcard.com', false)).toBe(true);
    expect(J.isAllowedJaaOrigin('https://advancefleetcard.com', false)).toBe(false);
    expect(J.isAllowedJaaOrigin('http://www.advancefleetcard.com', false)).toBe(false);
    expect(J.isAllowedJaaOrigin('http://127.0.0.1:5186', false)).toBe(false);
    expect(J.isAllowedJaaOrigin('http://127.0.0.1:5186', true)).toBe(true);
    expect(J.isAllowedJaaOrigin('http://localhost:5186', true)).toBe(false);
  });

  it('API: production functions base always, local functions base only in dev, jaa-pull routes only', () => {
    expect(J.isAllowedApiBase('https://csfllzzastacofsvcdsc.supabase.co/functions/v1', false)).toBe(true);
    expect(J.isAllowedApiBase('https://csfllzzastacofsvcdsc.supabase.co/functions/v1/', false)).toBe(true);
    expect(J.isAllowedApiBase('https://other.supabase.co/functions/v1', false)).toBe(false);
    expect(J.isAllowedApiBase('http://127.0.0.1:54321/functions/v1', false)).toBe(false);
    expect(J.isAllowedApiBase('http://127.0.0.1:54321/functions/v1', true)).toBe(true);
    expect(J.isAllowedApiBase('http://127.0.0.1:9999/functions/v1', true)).toBe(false);
    expect(J.isAllowedApiPath('/fleet-fuel/jaa-pull/rows')).toBe(true);
    expect(J.isAllowedApiPath('/fleet-fuel/jaa-pull/finish')).toBe(true);
    expect(J.isAllowedApiPath('/fleet-fuel/jaa-pull/start')).toBe(true);
    expect(J.isAllowedApiPath('/fleet-fuel/jaa-import')).toBe(false);
    expect(J.isAllowedApiPath('/fleet-fuel/jaa-pull/../fleet-admin')).toBe(false);
    expect(J.isAllowedApiPath('/fleet-toll/toll/ttag/pull/rows')).toBe(false);
  });
});

describe('START payload', () => {
  const good = {
    runId: '0b6c8f4e-1d2a-4c3b-9e8f-7a6b5c4d3e2f',
    ticket: 'abcdefghijklmnopqrstuvwxyz_0123456789',
    apiBase: 'https://csfllzzastacofsvcdsc.supabase.co/functions/v1',
    publicKey: 'sb_publishable_fake_public_key_for_tests',
    fromDate: '2026-12-07',
    toDate: '2026-12-20',
    companyCodes: ['00002920'],
  };

  it('accepts a good payload and fills the defaults', () => {
    const r = J.validateStartPayload(good, false);
    expect(r.ok).toBe(true);
    expect(r.value.jaaOrigin).toBe('https://www.advancefleetcard.com');
    expect(r.value.rowCap).toBe(200);
    expect(r.value.companyCodes).toEqual(['00002920']);
  });

  it('jaaOrigin: refused by the store build, accepted by dev only as the fake site', () => {
    const fake = { ...good, jaaOrigin: 'http://127.0.0.1:5186' };
    expect(J.validateStartPayload(fake, false).ok).toBe(false);
    expect(J.validateStartPayload(fake, true).value.jaaOrigin).toBe('http://127.0.0.1:5186');
    expect(J.validateStartPayload({ ...good, jaaOrigin: 'http://localhost:5186' }, true).ok).toBe(false);
    expect(J.validateStartPayload({ ...good, jaaOrigin: 'https://evil.example' }, true).ok).toBe(false);
    expect(J.validateStartPayload({ ...good, jaaOrigin: 'https://www.advancefleetcard.com' }, false).ok).toBe(false);
  });

  it('refuses bad ids, tickets, keys, dates, codes and caps', () => {
    const bad = [
      { runId: 'not-a-uuid' },
      { ticket: 'short' },
      { ticket: 'has spaces in it but is long enough' },
      { apiBase: 'https://evil.example/functions/v1' },
      { apiBase: 'http://127.0.0.1:54321/functions/v1' },
      { publicKey: '' },
      { publicKey: 'sb_secret_this_is_a_master_key_000' },
      { publicKey: 'x.' + Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url') + '.y' },
      { fromDate: '12/07/2026' },
      { fromDate: '2026-02-30' },
      { fromDate: '2026-12-21', toDate: '2026-12-20' },
      { fromDate: '2025-01-01', toDate: '2026-12-20' },
      { companyCodes: [] },
      { companyCodes: ['ABC'] },
      { companyCodes: 'x' },
      { rowCap: 500 },
      { rowCap: 0 },
    ];
    for (const change of bad) {
      expect(J.validateStartPayload({ ...good, ...change }, false).ok, JSON.stringify(change)).toBe(false);
    }
    expect(J.validateStartPayload(null, false).ok).toBe(false);
    const anon = 'x.' + Buffer.from(JSON.stringify({ role: 'anon' })).toString('base64url') + '.y';
    expect(J.validateStartPayload({ ...good, publicKey: anon }, false).ok).toBe(true);
  });
});

describe('date ranges', () => {
  it('splits into chunks of at most 31 days, inclusive, with no gaps', () => {
    expect(J.splitDateRange('2026-12-07', '2026-12-20')).toEqual([{ fromDate: '2026-12-07', toDate: '2026-12-20' }]);
    const parts = J.splitDateRange('2026-09-21', '2026-12-21', 31);
    expect(parts.length).toBe(3);
    expect(parts[0]).toEqual({ fromDate: '2026-09-21', toDate: '2026-10-21' });
    expect(parts[1].fromDate).toBe('2026-10-22');
    expect(parts[2].toDate).toBe('2026-12-21');
    let total = 0;
    for (let i = 0; i < parts.length; i++) {
      const days = J.rangeDays(parts[i].fromDate, parts[i].toDate);
      expect(days).toBeLessThanOrEqual(31);
      total += days;
      if (i > 0) expect(J.rangeDays(parts[i - 1].toDate, parts[i].fromDate)).toBe(2);
    }
    expect(total).toBe(J.rangeDays('2026-09-21', '2026-12-21'));
    expect(J.splitDateRange('2026-12-01', '2026-12-31')).toHaveLength(1);
    expect(J.splitDateRange('2026-12-01', '2027-01-01')).toHaveLength(2);
    expect(J.splitDateRange('2026-12-05', '2026-12-05')).toEqual([{ fromDate: '2026-12-05', toDate: '2026-12-05' }]);
    expect(J.splitDateRange('2026-12-06', '2026-12-05')).toEqual([]);
  });

  it('crosses leap days and year ends', () => {
    const parts = J.splitDateRange('2028-02-01', '2028-03-31');
    expect(parts[0]).toEqual({ fromDate: '2028-02-01', toDate: '2028-03-02' });
    expect(J.splitDateRange('2026-12-20', '2027-01-25')[0].toDate).toBe('2027-01-19');
  });

  it('formats JAA dates and progress labels', () => {
    expect(J.toJaaDate('2026-12-07')).toBe('12/07/2026');
    expect(J.toJaaDate('2026-13-07')).toBe(null);
    expect(J.readingLabel('2026-12-07', '2026-12-20')).toBe('Reading 7\u201320 Dec');
    expect(J.rangeLabel('2026-11-28', '2026-12-20')).toBe('28 Nov\u201320 Dec');
    expect(J.rangeLabel('2026-12-28', '2027-01-03')).toBe('28 Dec 2026\u20133 Jan 2027');
    expect(J.rangeLabel('2026-12-05', '2026-12-05')).toBe('5 Dec');
  });
});

/** The report form as the page reader describes it (made-up values). */
function reportFields(overrides = {}) {
  const fields = [
    { tag: 'input', type: 'hidden', name: '__EVENTTARGET', id: '__EVENTTARGET', value: '' },
    { tag: 'input', type: 'hidden', name: '__EVENTARGUMENT', id: '__EVENTARGUMENT', value: '' },
    { tag: 'input', type: 'hidden', name: '__VIEWSTATE', id: '__VIEWSTATE', value: 'fakeViewState+/=' },
    { tag: 'input', type: 'hidden', name: '__VIEWSTATEGENERATOR', id: '__VIEWSTATEGENERATOR', value: 'ABCD1234' },
    { tag: 'input', type: 'hidden', name: '__EVENTVALIDATION', id: '__EVENTVALIDATION', value: 'fakeValidation' },
    { tag: 'select', type: 'select-one', name: 'ctl00$MainContent$ddlReports', id: 'ctl00_MainContent_ddlReports',
      options: [{ value: '1', text: 'Company Transactions', selected: true }, { value: '2', text: 'Other', selected: false }] },
    { tag: 'select', type: 'select-one', name: 'ctl00$MainContent$companyUids', id: 'ctl00_MainContent_companyUids',
      options: [{ value: '21136', text: 'DIGITAL GOODYS [00002920 ]', selected: true }] },
    { tag: 'select', type: 'select-one', name: 'ctl00$MainContent$departmentId', id: 'ctl00_MainContent_departmentId',
      options: [{ value: '0', text: '[All]', selected: false }, { value: '7', text: 'UNKNOWN', selected: true }] },
    { tag: 'select', type: 'select-one', name: 'ctl00$MainContent$ApprCpnyTransOnly', id: 'ctl00_MainContent_ApprCpnyTransOnly',
      options: [{ value: '0', text: 'All', selected: false }, { value: '1', text: 'Approved only', selected: true }] },
    { tag: 'input', type: 'text', name: 'ctl00$MainContent$txtFromDate', id: 'ctl00_MainContent_txtFromDate', value: '12/01/2026' },
    { tag: 'input', type: 'text', name: 'ctl00$MainContent$txtToDate', id: 'ctl00_MainContent_txtToDate', value: '12/21/2026' },
    { tag: 'input', type: 'checkbox', name: 'ctl00$MainContent$chkOff', id: 'ctl00_MainContent_chkOff', value: 'on', checked: false },
    { tag: 'input', type: 'checkbox', name: 'ctl00$MainContent$chkOn', id: 'ctl00_MainContent_chkOn', value: 'on', checked: true },
    { tag: 'input', type: 'text', name: 'ctl00$MainContent$disabled', id: 'x', value: 'no', disabled: true },
    { tag: 'input', type: 'submit', name: 'ctl00$MainContent$btnRun', id: 'ctl00_MainContent_btnRun', value: 'Run Report' },
    { tag: 'input', type: 'submit', name: 'ctl00$btnLogout', id: 'ctl00_btnLogout', value: 'Log Out' },
  ];
  return fields.map((f) => (overrides[f.id] ? { ...f, ...overrides[f.id] } : f));
}

describe('report form', () => {
  const opts = { companyValue: '21136', fromDate: '2026-12-07', toDate: '2026-12-20' };

  it('keeps every hidden ASP.NET field and sets dates, company, [All] and All', () => {
    const r = J.buildReportEntries(reportFields(), opts);
    expect(r.ok).toBe(true);
    const map = new Map(r.entries);
    expect(map.get('__VIEWSTATE')).toBe('fakeViewState+/=');
    expect(map.get('__EVENTVALIDATION')).toBe('fakeValidation');
    expect(map.get('__VIEWSTATEGENERATOR')).toBe('ABCD1234');
    expect(map.get('__EVENTTARGET')).toBe('');
    expect(map.get('ctl00$MainContent$ddlReports')).toBe('1');
    expect(map.get('ctl00$MainContent$companyUids')).toBe('21136');
    expect(map.get('ctl00$MainContent$departmentId')).toBe('0');
    expect(map.get('ctl00$MainContent$ApprCpnyTransOnly')).toBe('0');
    expect(map.get('ctl00$MainContent$txtFromDate')).toBe('12/07/2026');
    expect(map.get('ctl00$MainContent$txtToDate')).toBe('12/20/2026');
    expect(map.get('ctl00$MainContent$btnRun')).toBe('Run Report');
    expect(map.get('ctl00$MainContent$chkOn')).toBe('on');
    expect(map.has('ctl00$MainContent$chkOff')).toBe(false);
    expect(map.has('ctl00$MainContent$disabled')).toBe(false);
    expect(map.has('ctl00$btnLogout')).toBe(false);
    expect(r.entries.filter(([n]) => n.endsWith('btnRun'))).toHaveLength(1);
  });

  it('finds date boxes named Start/End, or the only two date boxes', () => {
    const se = reportFields({
      ctl00_MainContent_txtFromDate: { name: 'ctl00$MainContent$startDate', id: 'ctl00_MainContent_startDate' },
      ctl00_MainContent_txtToDate: { name: 'ctl00$MainContent$endDate', id: 'ctl00_MainContent_endDate' },
    });
    const map = new Map(J.buildReportEntries(se, opts).entries);
    expect(map.get('ctl00$MainContent$startDate')).toBe('12/07/2026');
    expect(map.get('ctl00$MainContent$endDate')).toBe('12/20/2026');
    const plain = reportFields({
      ctl00_MainContent_txtFromDate: { name: 'ctl00$MainContent$d1', id: 'ctl00_MainContent_d1' },
      ctl00_MainContent_txtToDate: { name: 'ctl00$MainContent$d2', id: 'ctl00_MainContent_d2' },
    });
    const map2 = new Map(J.buildReportEntries(plain, opts).entries);
    expect(map2.get('ctl00$MainContent$d1')).toBe('12/07/2026');
    expect(map2.get('ctl00$MainContent$d2')).toBe('12/20/2026');
  });

  it('wrong_account when the allowed company is not in the select', () => {
    const other = reportFields({
      ctl00_MainContent_companyUids: { options: [{ value: '99999', text: 'OTHER CO [00009999 ]', selected: true }] },
    });
    expect(J.buildReportEntries(other, opts)).toEqual({ ok: false, reason: 'wrong_account' });
    expect(J.allowedCompanies(other.find((f) => f.id === 'ctl00_MainContent_companyUids').options, ['00002920'])).toEqual([]);
    const both = [{ value: '99999', text: 'OTHER CO [00009999 ]' }, { value: '21136', text: 'DIGITAL GOODYS [00002920 ]' }];
    expect(J.allowedCompanies(both, ['00002920'])).toEqual([{ value: '21136', code: '00002920', text: 'DIGITAL GOODYS [00002920 ]' }]);
  });

  it('site_changed when a select, an option, the date boxes or Run Report is missing', () => {
    expect(J.buildReportEntries(reportFields().filter((f) => f.id !== 'ctl00_MainContent_departmentId'), opts).reason).toBe('site_changed');
    expect(J.buildReportEntries(reportFields({
      ctl00_MainContent_departmentId: { options: [{ value: '7', text: 'UNKNOWN', selected: true }] },
    }), opts).reason).toBe('site_changed');
    expect(J.buildReportEntries(reportFields({
      ctl00_MainContent_ApprCpnyTransOnly: { options: [{ value: '1', text: 'Approved only', selected: true }] },
    }), opts).reason).toBe('site_changed');
    expect(J.buildReportEntries(reportFields().filter((f) => f.id !== 'ctl00_MainContent_txtToDate'), opts).reason).toBe('site_changed');
    expect(J.buildReportEntries(reportFields().filter((f) => f.id !== 'ctl00_MainContent_btnRun'), opts).reason).toBe('site_changed');
  });

  it('picks department [All] even when other departments exist', () => {
    const r = J.buildReportEntries(reportFields({
      ctl00_MainContent_departmentId: { options: [
        { value: '0', text: '[All]', selected: false }, { value: '7', text: 'DEPT A', selected: true }, { value: '8', text: 'DEPT B' },
      ] },
    }), opts);
    expect(new Map(r.entries).get('ctl00$MainContent$departmentId')).toBe('0');
  });
});

describe('export URL', () => {
  const html = '<script>Sys.Application.add_init(function(){$create(Microsoft.Reporting.WebFormsClient.ReportViewer,' +
    '{"ExportUrlBase":"/Reserved.ReportViewerWebControl.axd?ReportSession=abc123\\u0026Culture=1033\\u0026ControlID=xyz\\u0026OpType=Export\\u0026FileName=Company+Transactions+-+Raw\\u0026ContentDisposition=OnlyHtmlInline\\u0026Format=","Other":1})});</script>';

  it('extracts ExportUrlBase and unescapes \\u0026', () => {
    const base = J.extractExportUrlBase(html);
    expect(base).toBe('/Reserved.ReportViewerWebControl.axd?ReportSession=abc123&Culture=1033&ControlID=xyz&OpType=Export&FileName=Company+Transactions+-+Raw&ContentDisposition=OnlyHtmlInline&Format=');
    expect(J.exportCsvUrl(base, 'https://www.advancefleetcard.com')).toBe('https://www.advancefleetcard.com' + base + 'CSV');
  });

  it('refuses a missing, odd or off-site export URL', () => {
    expect(J.extractExportUrlBase('<html>no report</html>')).toBe(null);
    expect(J.extractExportUrlBase('"ExportUrlBase":"/somewhere/else?Format="')).toBe(null);
    expect(J.exportCsvUrl('https://evil.example/Reserved.ReportViewerWebControl.axd?OpType=Export&Format=', 'https://www.advancefleetcard.com')).toBe(null);
    expect(J.exportCsvUrl('//evil.example/x?Format=', 'https://www.advancefleetcard.com')).toBe(null);
    expect(J.exportCsvUrl(null, 'https://www.advancefleetcard.com')).toBe(null);
  });

  it('picks only the Raw view export (after "Switch to raw view"), never the report or "Raw with Hdr"', () => {
    const part = (name, stack) => '{"ExportUrlBase":"/Reserved.ReportViewerWebControl.axd?ReportSession=s1\\u0026ReportStack=' + stack +
      '\\u0026OpType=Export\\u0026FileName=' + name + '\\u0026ContentDisposition=OnlyHtmlInline\\u0026Format="}';
    const report = part('Company+Transactions', 1);
    const raw = part('Company+Transactions+-+Raw', 2);
    const rawHdr = part('Company+Transactions+-+Raw+with+Hdr', 2);
    expect(J.findRawExportUrlBase(report)).toBe(null);
    expect(J.findRawExportUrlBase(report + rawHdr)).toBe(null);
    const found = J.findRawExportUrlBase(report + '\n' + raw);
    expect(found).toContain('ReportStack=2');
    expect(J.exportFileName(found)).toBe('Company Transactions - Raw');
    expect(J.findRawExportUrlBase('{"ExportUrlBase":"/elsewhere?FileName=Company+Transactions+-+Raw\\u0026Format="}')).toBe(null);
    expect(J.findRawExportUrlBase(null)).toBe(null);
  });

  it('after the click, takes the newest Raw export that was not there before', () => {
    const part = (session) => '{"ExportUrlBase":"/Reserved.ReportViewerWebControl.axd?ReportSession=' + session +
      '\\u0026ReportStack=2\\u0026OpType=Export\\u0026FileName=Company+Transactions+-+Raw\\u0026Format="}';
    const before = J.findRawExportUrlBases(part('old'));
    expect(before).toHaveLength(1);
    expect(J.findRawExportUrlBase(part('old'), before)).toBe(null);
    expect(J.findRawExportUrlBase(part('old') + part('new'), before)).toContain('ReportSession=new');
  });

  it('checks the report picker shows Company Transactions (real path value or plain text)', () => {
    expect(J.isCompanyTransactionsReport('/Vehicle Management Reports JA Live/Company Transactions', 'Company Transactions')).toBe(true);
    expect(J.isCompanyTransactionsReport('Company Transactions', '')).toBe(true);
    expect(J.isCompanyTransactionsReport('/Vehicle Management Reports JA Live/Card Balances', 'Card Balances')).toBe(false);
    expect(J.isCompanyTransactionsReport('0', 'Select a report')).toBe(false);
  });

  it('knows the "Switch to raw view" link by its exact words', () => {
    expect(J.isRawLinkText('Switch to raw view')).toBe(true);
    expect(J.isRawLinkText('  Switch to\n raw   view ')).toBe(true);
    expect(J.isRawLinkText('Switch to raw view with header')).toBe(false);
    expect(J.isRawLinkText('')).toBe(false);
  });

  it('classifies export answers', () => {
    const csv = HEADER + '\r\n' + FUEL + '\r\n';
    expect(J.classifyExport({ status: 200, url: 'https://www.advancefleetcard.com/Reserved.ReportViewerWebControl.axd', contentType: 'text/csv; charset=us-ascii', text: csv })).toEqual({ ok: true });
    expect(J.classifyExport({ status: 200, url: 'https://www.advancefleetcard.com/login.aspx?ReturnUrl=x', contentType: 'text/html', text: '<html>' }).reason).toBe('signed_out');
    expect(J.classifyExport({ status: 200, url: 'https://www.advancefleetcard.com/x', contentType: 'text/html', text: '<html><input type="password"></html>' }).reason).toBe('signed_out');
    expect(J.classifyExport({ status: 503, url: 'x', text: '' }).reason).toBe('site_down');
    expect(J.classifyExport({ networkError: true }).reason).toBe('site_down');
    expect(J.classifyExport({ status: 404, url: 'x', text: '' }).reason).toBe('export_unreadable');
    expect(J.classifyExport({ status: 200, url: 'x', contentType: 'text/html', text: '<html>Error</html>' }).reason).toBe('export_unreadable');
    expect(J.classifyExport({ status: 200, url: 'x', contentType: '', text: '<!DOCTYPE html><p>oops' }).reason).toBe('export_unreadable');
  });
});

describe('CSV checks', () => {
  it('accepts the exact header (CRLF, LF, BOM, trailing newline or not)', () => {
    expect(J.checkCsv(HEADER + '\r\n' + FUEL + '\r\n' + DECLINED + '\r\n').rows).toEqual([FUEL, DECLINED]);
    expect(J.checkCsv(HEADER + '\n' + FUEL).rows).toEqual([FUEL]);
    expect(J.checkCsv('\uFEFF' + HEADER + '\r\n').rows).toEqual([]);
  });

  it('site_changed when a header is renamed, missing or reordered', () => {
    expect(J.checkCsv(HEADER.replace('RECEIPT_NUMBER', 'RECEIPT_NO') + '\r\n' + FUEL).reason).toBe('site_changed');
    expect(J.checkCsv(HEADER.replace(',RESPONSE', '') + '\r\n').reason).toBe('site_changed');
    expect(J.checkCsv(FUEL + '\r\n').reason).toBe('site_changed');
    expect(J.checkCsv('').reason).toBe('export_unreadable');
  });

  it('export_incomplete when the CSV is cut mid-row or mid-quote', () => {
    const cut = HEADER + '\r\n' + FUEL + '\r\n' + DECLINED.slice(0, 60);
    expect(J.checkCsv(cut).reason).toBe('export_incomplete');
    const openQuote = HEADER + '\r\n' + QUOTED.slice(0, QUOTED.indexOf('HALF'));
    expect(J.checkCsv(openQuote).reason).toBe('export_incomplete');
  });

  it('keeps quoted commas, doubled quotes and embedded newlines inside one row', () => {
    const text = HEADER + '\r\n' + QUOTED + '\r\n' + EMBEDDED_NEWLINE + '\r\n' + FUEL + '\r\n';
    const r = J.checkCsv(text);
    expect(r.ok).toBe(true);
    expect(r.rows).toEqual([QUOTED, EMBEDDED_NEWLINE, FUEL]);
  });
});

describe('CSV parts', () => {
  it('header + at most 200 rows per part, header repeated, CRLF, nothing lost', () => {
    const rows = Array.from({ length: 450 }, (_, i) => makeRow(i + 1));
    const parts = J.chunkCsvRows(rows, 200);
    expect(parts).toHaveLength(3);
    const back = [];
    for (const part of parts) {
      expect(part.startsWith(HEADER + '\r\n')).toBe(true);
      expect(part.endsWith('\r\n')).toBe(true);
      const checked = J.checkCsv(part);
      expect(checked.ok).toBe(true);
      expect(checked.rows.length).toBeLessThanOrEqual(200);
      back.push(...checked.rows);
    }
    expect(back).toEqual(rows);
    expect(J.checkCsv(parts[2]).rows).toHaveLength(50);
  });

  it('never splits a quoted row with commas or newlines', () => {
    const rows = [];
    for (let i = 0; i < 205; i++) rows.push(i % 2 ? QUOTED : EMBEDDED_NEWLINE);
    const parts = J.chunkCsvRows(rows, 200);
    expect(parts).toHaveLength(2);
    const back = parts.flatMap((p) => J.checkCsv(p).rows);
    expect(back).toEqual(rows);
  });

  it('honours a smaller row cap, never more than 200, and the byte limit', () => {
    const rows = Array.from({ length: 30 }, (_, i) => makeRow(i));
    expect(J.chunkCsvRows(rows, 10)).toHaveLength(3);
    expect(J.chunkCsvRows(Array.from({ length: 401 }, (_, i) => makeRow(i)), 999)).toHaveLength(3);
    const small = J.chunkCsvRows(rows, 200, 2000);
    expect(small.length).toBeGreaterThan(1);
    for (const part of small) expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(2000 + FUEL.length + 2);
    expect(small.flatMap((p) => J.checkCsv(p).rows)).toEqual(rows);
  });

  it('an empty export still sends one header-only part', () => {
    expect(J.chunkCsvRows([], 200)).toEqual([HEADER + '\r\n']);
  });
});

describe('timing and server answers', () => {
  it('waits at least 1.5 s between JAA requests', () => {
    expect(J.REQUEST_GAP_MS).toBeGreaterThanOrEqual(1500);
    expect(J.nextRequestDelay(0, 10_000)).toBe(0);
    expect(J.nextRequestDelay(10_000, 10_400)).toBe(1100);
    expect(J.nextRequestDelay(10_000, 12_000)).toBe(0);
  });

  it('maps server refusals to stop reasons', () => {
    expect(J.serverStopReason({ status: 423, body: { code: 'JAA_PULL_PAUSED' } })).toBe('paused');
    expect(J.serverStopReason({ status: 409, body: { stopReason: 'idle_timeout' } })).toBe('idle_timeout');
    expect(J.serverStopReason({ status: 403, body: {} })).toBe('cancelled');
    expect(J.serverStopReason({ status: 401, body: { error: 'JAA_TICKET_INVALID' } })).toBe('cancelled');
    expect(J.serverStopReason({ status: 422, body: { error: 'JAA_PART_REFUSED', reason: 'wrong_account' } })).toBe('wrong_account');
    expect(J.serverStopReason({ status: 422, body: { error: 'JAA_PART_REFUSED', reason: 'export_incomplete' } })).toBe('export_incomplete');
    expect(J.serverStopReason({ status: 422, body: { error: 'JAA_PART_REFUSED', reason: 'out_of_range' } })).toBe('site_changed');
    expect(J.serverStopReason({ status: 413, body: { error: 'JAA_PART_REFUSED', reason: 'too_big' } })).toBe('export_unreadable');
    expect(J.serverStopReason({ status: 0, body: null })).toBe('site_down');
    expect(J.serverStopReason({ status: 500, body: { stopReason: 'made_up' } })).toBe('site_down');
  });
});

describe('open again', () => {
  it('focuses the existing JAA tab, or reopens the report page', async () => {
    const calls = [];
    const tabs = {
      get: async (id) => (id === 5 ? { id: 5, windowId: 2 } : Promise.reject(new Error('gone'))),
      update: async (id, props) => { calls.push(['update', id, props]); },
      create: async (props) => { calls.push(['create', props]); return { id: 9 }; },
    };
    const windows = { update: async (id, props) => { calls.push(['window', id, props]); } };
    const run = { jaaTabId: 5 };
    const url = 'https://www.advancefleetcard.com' + J.REPORT_PATH;
    expect(await openOrFocusRunTab({ tabs, windows, run, url, saveState: async () => {} })).toMatchObject({ reused: true });
    run.jaaTabId = 6;
    let changed = false;
    expect(await openOrFocusRunTab({ tabs, windows, run, url, saveState: async () => {}, onTabChanged: () => { changed = true; } })).toMatchObject({ reused: false });
    expect(run.jaaTabId).toBe(9);
    expect(changed).toBe(true);
    expect(calls.find((c) => c[0] === 'create')[1].url).toBe('https://www.advancefleetcard.com/reports/myreports.aspx?report=Company+Transactions');
    expect(await openOrFocusRunTab({ tabs, windows, run: null, url })).toEqual({ ok: true, opened: false });
  });
});
