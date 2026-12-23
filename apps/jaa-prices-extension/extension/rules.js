/* What JAA's pages mean. No network, no storage. */
(function (root) {
  'use strict';
  const REPORT = '/reports/myreports.aspx?report=Fuel%20Prices';
  const COLUMNS = ['region_name', 'market_company_name', 'fuel_vendor_name', 'address', 'fuel_type_name', 'fuel_price', 'fuel_price_date'];

  function isSignIn(pathname, html) {
    return /^\/login\.aspx\/?$/i.test(pathname) || /<input[^>]*type\s*=\s*["']?password/i.test(html || '');
  }

  /** The report's own CSV link, only when it is Fuel Prices and stays on JAA's site. */
  function csvLink(html, origin) {
    const m = /"ExportUrlBase"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(html || '');
    if (!m) return null;
    try {
      const base = JSON.parse('"' + m[1] + '"');
      const u = new URL(base + 'CSV', origin);
      const ok = u.origin === origin && /\/Reserved\.ReportViewerWebControl\.axd$/i.test(u.pathname) &&
        u.searchParams.get('OpType') === 'Export' && u.searchParams.get('Format') === 'CSV' && u.searchParams.get('FileName') === 'Fuel Prices';
      return ok ? u.href : null;
    } catch (_) {
      return null;
    }
  }

  /** Dominion's server checks every row; this only tells a price file from a web page. */
  function isPriceFile(text) {
    const head = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0].toLowerCase().split(',').map((s) => s.trim());
    return COLUMNS.every((c) => head.includes(c));
  }

  root.RoamJaaRules = { REPORT, isSignIn, csvLink, isPriceFile };
})(globalThis);
