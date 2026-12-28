/** Pure extension rules used by the service worker and unit tests. */

/** The store build turns this off (scripts/build-extension.mjs), so it reaches no local address. */
const DEV_BUILD = true;

export const TTAG_ORIGIN = 'https://atopup.h2k-jio.com';
export const FAKE_TTAG_ORIGIN = 'http://localhost:5185';
export const PROD_API_BASE = 'https://csfllzzastacofsvcdsc.supabase.co/functions/v1/fleet-toll';
export const PAGE_GAP_MS = 1500;

export function normalizeTagNumber(value) {
  return String(value == null ? '' : value).replace(/\s+/g, '').trim().toUpperCase();
}

export function isAllowedRoamOrigin(origin) {
  return [
    'https://roamfleet.co',
    'https://www.roamfleet.co',
  ].includes(origin) || isAllowedLocalOrigin(origin);
}

export function isAllowedTtagOrigin(origin) {
  return origin === TTAG_ORIGIN ||
    (DEV_BUILD && (origin === FAKE_TTAG_ORIGIN || origin === 'http://127.0.0.1:5185'));
}

function isAllowedLocalOrigin(origin) {
  if (!DEV_BUILD) return false;
  try {
    const u = new URL(origin);
    return u.protocol === 'http:' &&
      ['localhost', '127.0.0.1'].includes(u.hostname) &&
      ['3002', '3003', '3004', '5181', '5191', '5201'].includes(u.port);
  } catch (_) {
    return false;
  }
}

export function isAllowedApiBase(value) {
  if (value === PROD_API_BASE) return true;
  if (!DEV_BUILD) return false;
  try {
    const u = new URL(value);
    return u.protocol === 'http:' &&
      ['localhost', '127.0.0.1'].includes(u.hostname) &&
      ['3002', '3003', '3004', '5181', '5191', '5201', '54321', '54421', '54521'].includes(u.port) &&
      u.pathname.replace(/\/+$/, '').endsWith('/functions/v1/fleet-toll');
  } catch (_) {
    return false;
  }
}

export function nextPageDelay(lastPageAt, now = Date.now(), minMs = PAGE_GAP_MS) {
  if (!Number.isFinite(lastPageAt) || lastPageAt <= 0) return 0;
  return Math.max(0, minMs - (now - lastPageAt));
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isSignInPath(pathname) {
  const p = String(pathname || '').replace(/\/+$/, '') || '/';
  return p === '/sign-in' || p === '/login' || p === '/signin';
}

/** Pick the tag picker option whose visible text is that tag number (word-boundary safe). */
export function optionForTag(options, tagNumber) {
  const want = normalizeTagNumber(tagNumber);
  if (!want) return null;
  for (const option of options || []) {
    if (!option || !option.value) continue;
    const text = normalizeTagNumber(option.text);
    if (text === want) return String(option.value);
  }
  const escaped = want.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp('(^|[^A-Z0-9])' + escaped + '([^A-Z0-9]|$)');
  for (const option of options || []) {
    if (option && option.value && re.test(normalizeTagNumber(option.text))) return String(option.value);
  }
  return null;
}

export function sameTag(a, b) {
  return normalizeTagNumber(a) === normalizeTagNumber(b);
}

export function progressLabel(tagNumber, dayIndex, dayCount) {
  return tagNumber + ': day ' + dayIndex + ' of ' + dayCount;
}
