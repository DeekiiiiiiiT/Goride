import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import '../extension/rules.js';

const R = globalThis.RoamJaaRules;
const SITE = 'https://www.advancefleetcard.com';
const page = (base) => `<script>{"ExportUrlBase":"${base.replaceAll('&', '\\u0026')}"}</script>`;
const GOOD = '/Reserved.ReportViewerWebControl.axd?ReportSession=x&OpType=Export&FileName=Fuel+Prices&ContentDisposition=OnlyHtmlInline&Format=';

test('takes only the Fuel Prices CSV link, on JAA', () => {
  assert.equal(R.csvLink(page(GOOD), SITE), SITE + GOOD + 'CSV');
  assert.equal(R.csvLink(page(GOOD.replace('Fuel+Prices', 'Invoices')), SITE), null);
  assert.equal(R.csvLink(page('https://evil.example' + GOOD), SITE), null);
  assert.equal(R.csvLink('<p>nothing</p>', SITE), null);
});

test('knows the sign-in page, even at another address', () => {
  assert.equal(R.isSignIn('/login.aspx', ''), true);
  assert.equal(R.isSignIn('/Login.aspx', ''), true);
  assert.equal(R.isSignIn('/x', '<input name="p" type="password">'), true);
  assert.equal(R.isSignIn('/reports/myreports.aspx', '<input type="hidden">'), false);
});

test('tells a price file from a web page', () => {
  assert.equal(R.isPriceFile('\uFEFFregion_name,market_company_name,fuel_vendor_name,address,fuel_type_name,fuel_price,fuel_price_date,a\r\nx'), true);
  assert.equal(R.isPriceFile('<html>'), false);
  assert.equal(R.isPriceFile(''), false);
});

test('asks for nothing beyond JAA, Dominion and session storage', () => {
  const m = JSON.parse(readFileSync(new URL('../extension/manifest.json', import.meta.url), 'utf8'));
  assert.deepEqual(m.permissions, ['storage']);
  assert.equal(m.host_permissions, undefined);
  assert.deepEqual(m.content_scripts.flatMap((s) => s.matches), [SITE + '/*', 'https://roamdominion.co/*']);
});
