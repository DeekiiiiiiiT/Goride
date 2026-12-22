import { TC } from './accounts';
/**
 * The "network" for the offline checks. Every call to the local test server goes through here, so a
 * check can take the signal away, slow it, lose a reply after the server has done the work, or fake
 * a photo upload (the test copy has no photo storage). App files (the page itself) are never blocked,
 * just like a phone that already has the app installed.
 */
import type { BrowserContext, Page, Route } from '@playwright/test';

const SERVER_PATH = /\/(functions|rest|auth|storage)\/v1\//;

type DropRule = { method: string; path: RegExp; left: number };

export type NetLogLine = { at: number; method: string; path: string; status?: number; note?: string };

/** Form field from a multipart upload body (text fields only). */
function formField(body: Buffer | null, name: string): string | null {
  if (!body) return null;
  const text = body.toString('latin1');
  const m = text.match(new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)`));
  return m ? m[1] : null;
}

/**
 * A link shaped like the real upload's: a photo with a capture id + kind gets the fixed key the server
 * checks (evidence/<org>/<type>/<captureId>-<kind>.jpg); anything else gets a one-off name.
 */
function fakeUploadUrl(body: Buffer | null): string {
  const captureId = formField(body, 'captureId');
  const kind = formField(body, 'photoKind');
  const type = formField(body, 'evidenceType') ?? 'photo';
  const key =
    captureId && kind
      ? `evidence/${TC.org}/${type}/${captureId.toLowerCase()}-${kind}.jpg`
      : `evidence/${TC.org}/${type}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  return `https://fake.local/file?k=${encodeURIComponent(key)}`;
}

export class Net {
  private down = false;
  private pingDown = false;
  private readDelayMs = 0;
  private refuseRefresh = false;
  private refuseSaves = false;
  private fakeUploads = true;
  private drops: DropRule[] = [];
  readonly log: NetLogLine[] = [];

  constructor(private readonly context: BrowserContext) {}

  async install() {
    await this.context.route(SERVER_PATH, (route) => this.handle(route));
  }

  private async handle(route: Route) {
    const req = route.request();
    const url = new URL(req.url());
    if (!/^(127\.0\.0\.1|localhost)$/.test(url.hostname)) {
      // Never let a check reach a real (hosted) server.
      this.log.push({ at: Date.now(), method: req.method(), path: url.href, note: 'BLOCKED not local' });
      return route.abort('blockedbyclient');
    }
    const path = url.pathname.replace(/^\/functions\/v1\//, '');
    const method = req.method();
    if (this.down) return route.abort('internetdisconnected');
    if (method === 'OPTIONS') return route.continue();
    if (path.endsWith('fleet-core/ping') && this.pingDown) return route.abort('internetdisconnected');

    const cors = {
      'access-control-allow-origin': req.headers()['origin'] || '*',
      'access-control-allow-credentials': 'true',
      'content-type': 'application/json',
    };
    if (this.fakeUploads && method === 'POST' && /fleet-core\/upload$/.test(path)) {
      this.log.push({ at: Date.now(), method, path, status: 200, note: 'upload faked' });
      return route.fulfill({
        status: 200,
        headers: cors,
        body: JSON.stringify({ url: fakeUploadUrl(req.postDataBuffer()) }),
      });
    }
    if (this.refuseRefresh && url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'refresh_token') {
      this.log.push({ at: Date.now(), method, path, status: 400, note: 'refresh refused' });
      return route.fulfill({
        status: 400,
        headers: cors,
        body: JSON.stringify({ code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token: Refresh Token Not Found' }),
      });
    }
    if (this.refuseSaves && method !== 'GET' && /^fleet-(core|ops)\//.test(path) && !/\/(ping|upload)$/.test(path)) {
      // The server no longer accepts this sign-in.
      this.log.push({ at: Date.now(), method, path, status: 401, note: 'sign-in refused' });
      return route.fulfill({ status: 401, headers: cors, body: JSON.stringify({ code: 401, message: 'Invalid JWT' }) });
    }
    const failing = this.failing.find((x) => x.method === method && x.path.test(path));
    if (failing) {
      this.log.push({ at: Date.now(), method, path, status: 503, note: 'server error' });
      return route.fulfill({ status: 503, headers: cors, body: JSON.stringify({ error: 'Service unavailable' }) });
    }
    const hang = this.hangs.find((h) => h.method === method && h.path.test(path));
    if (hang) {
      // Weak signal: the request never gets through; the phone gives up first.
      this.log.push({ at: Date.now(), method, path, note: 'HUNG' });
      await new Promise((r) => setTimeout(r, hang.ms));
      return route.abort('timedout').catch(() => undefined);
    }
    const rule = this.drops.find((d) => d.left > 0 && d.method === method && d.path.test(path));
    if (rule) {
      rule.left -= 1;
      // The server does the work; the phone never hears back.
      const res = await route.fetch();
      this.log.push({ at: Date.now(), method, path, status: res.status(), note: 'reply LOST' });
      return route.abort('connectionreset');
    }
    if (this.readDelayMs && method === 'GET') await new Promise((r) => setTimeout(r, this.readDelayMs));
    try {
      const res = await route.fetch();
      this.log.push({ at: Date.now(), method, path, status: res.status() });
      return await route.fulfill({ response: res });
    } catch {
      return route.abort('failed').catch(() => undefined);
    }
  }

  /** True while the check has the signal off. */
  get isDown() {
    return this.down;
  }

  /** No signal. Pass the page so the app also hears the phone's "offline" event at once. */
  async off(page?: Page) {
    this.down = true;
    if (page) await page.evaluate(() => window.dispatchEvent(new Event('offline'))).catch(() => undefined);
  }

  /** Signal back. The app needs two good pings ~5 s apart before it says online again. */
  async on(page?: Page) {
    this.down = false;
    this.pingDown = false;
    if (page) await page.evaluate(() => window.dispatchEvent(new Event('online'))).catch(() => undefined);
  }

  setPingDown(v: boolean) {
    this.pingDown = v;
  }
  setReadDelay(ms: number) {
    this.readDelayMs = ms;
  }
  setRefuseRefresh(v: boolean) {
    this.refuseRefresh = v;
  }
  /** Every save answers 401 and the sign-in can't be renewed (a sign-in the server refused). */
  setRefuseSignIn(v: boolean) {
    this.refuseSaves = v;
    this.refuseRefresh = v;
  }
  setFakeUploads(v: boolean) {
    this.fakeUploads = v;
  }

  /** Lose the next `count` replies to `method path` (the server still saves). */
  /** Requests the server answers with 503 (it is having trouble), so items stay waiting. */
  private failing: Array<{ method: string; path: RegExp }> = [];
  failRequests(method: string, path: RegExp) {
    this.failing.push({ method, path });
  }

  /** Requests that hang for `ms` and never reach the server (weak signal). */
  private hangs: Array<{ method: string; path: RegExp; ms: number }> = [];
  hangRequests(method: string, path: RegExp, ms = 15_000) {
    this.hangs.push({ method, path, ms });
  }

  /** Good signal again: no hanging or failing requests, no slow reads. */
  clearTrouble() {
    this.hangs.length = 0;
    this.failing.length = 0;
    this.readDelayMs = 0;
  }

  loseReplies(method: string, path: RegExp, count = 1) {
    this.drops.push({ method, path, left: count });
  }

  sent(method: string, path: RegExp): NetLogLine[] {
    return this.log.filter((l) => l.method === method && path.test(l.path) && !l.note?.startsWith('BLOCKED'));
  }

  lost(path: RegExp): NetLogLine[] {
    return this.log.filter((l) => l.note === 'reply LOST' && path.test(l.path));
  }

  clearLog() {
    this.log.length = 0;
  }
}
