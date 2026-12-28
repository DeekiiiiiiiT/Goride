import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import '../src/parse.js';
import { createFakeTtagServer } from '../test-site/server.mjs';
import {
  PROD_API_BASE,
  isAllowedApiBase,
  isAllowedRoamOrigin,
  isAllowedTtagOrigin,
  nextPageDelay,
  normalizeTagNumber,
  optionForTag,
  progressLabel,
} from '../src/core.js';

const P = globalThis.RoamTtagParse;
const HERE = dirname(fileURLToPath(import.meta.url));
const APP = join(HERE, '..');
execFileSync(process.execPath, [join(APP, 'scripts/build-extension.mjs')], { stdio: 'pipe' });
const storeManifest = JSON.parse(readFileSync(join(APP, 'dist/store/manifest.json'), 'utf8'));
const devManifest = JSON.parse(readFileSync(join(APP, 'dist/dev/manifest.json'), 'utf8'));

function tableRowsFromHtml(html) {
  const tableMatch = html.match(/<table[^>]*>([\s\S]*?)<\/table>/i);
  if (!tableMatch) return [];
  return [...tableMatch[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((row) =>
    [...row[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((cell) =>
      cell[1]
        .replace(/<[^>]+>/g, '')
        .replace(/&amp;/g, '&')
        .replace(/&#39;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/\s+/g, ' ')
        .trim(),
    ),
  );
}

describe('T-Tag page parsing', () => {
  it('turns JMD display amounts into exact cents', () => {
    expect(P.parseMoneyMinor('JMD -390.00')).toBe(-39000);
    expect(P.parseMoneyMinor('JMD 2,179.00')).toBe(217900);
    expect(P.parseMoneyMinor('JMD 1,000.50')).toBe(100050);
    expect(P.parseMoneyMinor('(12.34)')).toBe(-1234);
    expect(P.parseMoneyMinor('JMD n/a')).toBe(null);
  });

  it('parses Jamaica dates with the fixed -05:00 offset', () => {
    expect(P.parseJamaicaDate('14/12/2026 08:15')).toBe('2026-12-14T08:15:00-05:00');
    expect(P.parseJamaicaDate('14/12/2026 08:15 am')).toBe('2026-12-14T08:15:00-05:00');
    expect(P.parseJamaicaDate('14/12/2026 8:15 pm')).toBe('2026-12-14T20:15:00-05:00');
    expect(P.parseJamaicaDate('2026-12-14 08:15:30')).toBe('2026-12-14T08:15:30-05:00');
    expect(P.parseJamaicaDate('2026-12-14T13:15:00Z')).toBe('2026-12-14T08:15:00-05:00');
    expect(P.parseJamaicaDate('31/02/2026 08:15')).toBe(null);
  });

  it('reads tags and requires the Product A/C No and Balance headings', () => {
    const good = P.parseTagsTable([
      ['Product A/C No', 'Tag Name', 'Status', 'Balance', 'Last Updated'],
      ['DEMO101', 'Demo Compact', 'Active', 'JMD 2,179.00', '17/12/2026 11:41'],
    ]);
    expect(good.ok).toBe(true);
    expect(good.tags[0].tagNumber).toBe('DEMO101');
    expect(good.tags[0].balanceMinor).toBe(217900);
    expect(good.tags[0].balanceAt).toBe('2026-12-17T11:41:00-05:00');

    const bad = P.parseTagsTable([['Account', 'Something', 'Money'], ['x', 'y', 'z']]);
    expect(bad.ok).toBe(false);
    expect(bad.missing).toContain('Product A/C No');
    expect(bad.missing).toContain('Balance');
  });

  it('reads passages and requires all three planned headings plus Amount', () => {
    const rows = [
      ['Plaza Name', 'Plaza Lane ID', 'Date & Time', 'Amount'],
      ['Sample Plaza One', '1', '14/12/2026 08:15', 'JMD -390.00'],
    ];
    const good = P.parsePassagesTable(rows);
    expect(good.ok).toBe(true);
    expect(good.rows[0]).toEqual({
      plazaName: 'Sample Plaza One', laneId: '1',
      occurredAt: '2026-12-14T08:15:00-05:00', amountMinor: -39000,
    });
    const bad = P.parsePassagesTable([['Plaza Name', 'Date & Time'], ['x', 'y']]);
    expect(bad.ok).toBe(false);
    expect(bad.missing).toContain('Plaza Lane ID');
  });

  it('reads Success and Failure top-up rows and supports pager links', () => {
    const out = P.parseTopupsTable([
      ['Transaction ID', 'Tag ID', 'Date & Time', 'Amount', 'Status'],
      ['FAKE-1', 'DEMO101', '14/12/2026 10:00', 'JMD 1,000.00', 'Success'],
      ['FAKE-2', 'DEMO101', '14/12/2026 10:01', 'JMD 50.00', 'Failure'],
    ]);
    expect(out.ok).toBe(true);
    expect(out.topups.map((t) => t.status)).toEqual(['Success', 'Failure']);
    expect(P.pagerMaxPage(['?page=1', '?page=3', '/other'], 1)).toBe(3);
  });
});

describe('extension safety and rules', () => {
  const worker = readFileSync(join(APP, 'src/service-worker.js'), 'utf8');
  const pageReader = readFileSync(join(APP, 'src/page-reader.js'), 'utf8');
  const bridge = readFileSync(join(APP, 'src/roam-bridge.js'), 'utf8');

  it('store build is MV3 and lists only T-Tag and Roam Fleet production hosts', () => {
    expect(storeManifest.manifest_version).toBe(3);
    expect(storeManifest.permissions).not.toContain('cookies');
    expect(storeManifest.permissions).not.toContain('webRequest');
    // Only what it uses: "tabs" would warn people that it reads their browsing history.
    expect(storeManifest.permissions).toEqual(['storage', 'alarms']);
    expect(storeManifest.host_permissions).toBeUndefined();
    expect(storeManifest.content_scripts.flatMap((script) => script.matches)).toEqual([
      'https://atopup.h2k-jio.com/*',
      'https://roamfleet.co/*',
      'https://www.roamfleet.co/*',
    ]);
    expect(storeManifest.description.length).toBeLessThanOrEqual(132);
    for (const file of ['core.js', 'roam-bridge.js']) {
      expect(readFileSync(join(APP, 'dist/store/src', file), 'utf8')).toContain('const DEV_BUILD = false;');
      expect(readFileSync(join(APP, 'dist/dev/src', file), 'utf8')).toContain('const DEV_BUILD = true;');
    }
    expect(JSON.stringify(storeManifest)).not.toContain('localhost');
    expect(JSON.stringify(storeManifest)).not.toContain('127.0.0.1');
    expect(JSON.stringify(storeManifest)).not.toContain('5185');
  });

  it('dev build adds local previews and the fake-site reader, not the other way round', () => {
    const pageReaderMatches = devManifest.content_scripts
      .filter((script) => script.js.includes('src/page-reader.js'))
      .flatMap((script) => script.matches);
    expect(pageReaderMatches).toContain('https://atopup.h2k-jio.com/*');
    expect(pageReaderMatches).toContain('http://localhost:5185/*');
    expect(pageReaderMatches).toContain('http://127.0.0.1:5185/*');
    const bridgeMatches = devManifest.content_scripts
      .filter((script) => script.js.includes('src/roam-bridge.js'))
      .flatMap((script) => script.matches);
    expect(bridgeMatches).toContain('http://localhost:3002/*');
    expect(bridgeMatches).toContain('http://localhost:5181/*');
    expect(bridgeMatches).toContain('https://roamfleet.co/*');
    expect(readFileSync(join(APP, 'dist/store/src/service-worker.js'), 'utf8')).toBe(worker);
  });

  it('never reads cookies, never types or clicks T-Tag controls', () => {
    expect(pageReader).not.toContain('document.cookie');
    expect(pageReader).not.toContain('.click(');
    expect(pageReader).not.toMatch(/\.value\s*=/);
    expect(worker).not.toContain('document.cookie');
    expect(worker).not.toContain('chrome.cookies');
    expect(bridge).not.toContain('document.cookie');
    expect(worker).toContain("type: 'ROAM_TTAG_READ'");
    expect(worker).toContain('chrome.storage.session');
    expect(worker).toContain('clearRunState');
    expect(worker).toContain("apiCall('/toll/ttag/pull/page', 'POST'");
    expect(worker).toContain('pageKey');
  });

  it('store build refuses every local address', async () => {
    const store = await import('../dist/store/src/core.js');
    expect(store.isAllowedApiBase(PROD_API_BASE)).toBe(true);
    expect(store.isAllowedRoamOrigin('https://roamfleet.co')).toBe(true);
    expect(store.isAllowedTtagOrigin('https://atopup.h2k-jio.com')).toBe(true);
    expect(store.isAllowedApiBase('http://localhost:3002/functions/v1/fleet-toll')).toBe(false);
    expect(store.isAllowedRoamOrigin('http://localhost:3002')).toBe(false);
    expect(store.isAllowedTtagOrigin('http://localhost:5185')).toBe(false);
  });

  it('allows the production API and local previews only', () => {
    expect(isAllowedApiBase(PROD_API_BASE)).toBe(true);
    expect(isAllowedApiBase('https://evil.example/functions/v1/fleet-toll')).toBe(false);
    expect(isAllowedApiBase('http://localhost:3002/functions/v1/fleet-toll')).toBe(true);
    expect(isAllowedRoamOrigin('https://roamfleet.co')).toBe(true);
    expect(isAllowedRoamOrigin('http://localhost:3002')).toBe(true);
    expect(isAllowedRoamOrigin('https://evil.example')).toBe(false);
    expect(isAllowedTtagOrigin('https://atopup.h2k-jio.com')).toBe(true);
    expect(isAllowedTtagOrigin('http://localhost:5185')).toBe(true);
    expect(isAllowedTtagOrigin('http://localhost:5186')).toBe(false);
  });

  it('enforces a 1.5 second gap, tag matching and progress wording', () => {
    expect(nextPageDelay(1000, 1000)).toBe(1500);
    expect(nextPageDelay(1000, 2000)).toBe(500);
    expect(nextPageDelay(1000, 3000)).toBe(0);
    expect(normalizeTagNumber(' demo101 ')).toBe('DEMO101');
    expect(optionForTag([
      { value: 'p1', text: 'DEMO101' },
      { value: 'p2', text: 'DEMO1010' },
      { value: 'p3', text: 'DEMO102 (Extra)' },
    ], 'DEMO101')).toBe('p1');
    expect(optionForTag([{ value: 'p3', text: 'DEMO102 (Extra)' }], 'DEMO102')).toBe('p3');
    expect(progressLabel('DEMO101', 3, 8)).toBe('DEMO101: day 3 of 8');
  });
});

describe('local fake T-Tag website', () => {
  let fake;
  let url;
  const today = '2026-12-20';
  const yesterday = '2026-12-19';

  beforeAll(async () => {
    fake = createFakeTtagServer({ today, port: 0 });
    ({ url } = await fake.listen());
  });

  afterAll(async () => {
    await fake.close();
  });

  it('requires the human fake tick box and sets only a fake local session cookie', async () => {
    const signIn = await fetch(url + '/sign-in');
    const html = await signIn.text();
    expect(html).toContain('Fake T-Tag sign-in');
    expect(html).toContain('I am not a robot (fake test tick box)');
    const noTick = await fetch(url + '/sign-in', {
      method: 'POST', redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'email=demo%40local.test&password=made-up-only',
    });
    expect(noTick.status).toBe(400);
    const withTick = await fetch(url + '/sign-in', {
      method: 'POST', redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'email=demo%40local.test&password=made-up-only&robot=on',
    });
    expect(withTick.status).toBe(303);
    expect(withTick.headers.get('set-cookie')).toContain('fake_ttag_session=local-test-ok');
    expect(withTick.headers.get('location')).toBe('/etc-tag');
  });

  it('serves only made-up tags and parses /etc-tag with the single reader', async () => {
    const noCookie = await fetch(url + '/etc-tag', { redirect: 'manual' });
    expect(noCookie.status).toBe(303);
    const html = await (await fetch(url + '/etc-tag', {
      headers: { cookie: 'fake_ttag_session=local-test-ok' },
    })).text();
    const parsed = P.parseTagsTable(tableRowsFromHtml(html));
    expect(parsed.ok).toBe(true);
    expect(parsed.tags.map((t) => t.tagNumber)).toEqual(['DEMO101', 'DEMO102', 'EXTRA303']);
    expect(parsed.tags[0].balanceMinor).toBe(217900);
  });

  it('serves a three-page passage day and parses every row on every page', async () => {
    const cookie = { cookie: 'fake_ttag_session=local-test-ok' };
    const baseHtml = await (await fetch(url + '/transaction-history', { headers: cookie })).text();
    expect(P.parsePassagesTable(tableRowsFromHtml(baseHtml)).ok).toBe(true);
    const pno = baseHtml.match(/<option value="([^"]+)"/)[1];
    const all = [];
    let maxPage = 1;
    for (let page = 1; page <= 3; page++) {
      const pageUrl = `${url}/transaction-history?trp=2&page=${page}&pno=${encodeURIComponent(pno)}&date=${yesterday}`;
      const html = await (await fetch(pageUrl, { headers: cookie })).text();
      const parsed = P.parsePassagesTable(tableRowsFromHtml(html));
      expect(parsed.ok).toBe(true);
      all.push(...parsed.rows);
      const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
      maxPage = P.pagerMaxPage(hrefs, page);
    }
    expect(maxPage).toBe(3);
    expect(all).toHaveLength(5);
    expect(all.filter((r) => r.plazaName === 'Sample Plaza One' && r.occurredAt === '2026-12-19T12:30:00-05:00')).toHaveLength(2);
  });

  it('serves paged top-ups including a Failure row that the reader can distinguish', async () => {
    const cookie = { cookie: 'fake_ttag_session=local-test-ok' };
    const all = [];
    for (let page = 1; page <= 3; page++) {
      const html = await (await fetch(`${url}/transaction-history-mytag?page=${page}`, { headers: cookie })).text();
      const parsed = P.parseTopupsTable(tableRowsFromHtml(html));
      expect(parsed.ok).toBe(true);
      all.push(...parsed.topups);
    }
    expect(all).toHaveLength(5);
    expect(all.find((t) => t.transactionId === 'FAKE-TOP-0002').status).toBe('Failure');
  });
});
