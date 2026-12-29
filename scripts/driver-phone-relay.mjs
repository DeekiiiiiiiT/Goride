#!/usr/bin/env node
/**
 * Relay between the "Roam Driver TEST" phone app and the LOCAL test copy (slot a, or TESTCOPY_SLOT=b|c).
 * The phone reaches it through USB (`adb reverse tcp:54398 tcp:54398`), so airplane mode on the phone
 * does not cut it: "no signal" is a switch here instead.
 *
 *   node scripts/driver-phone-relay.mjs                 start (port 54398)
 *   curl "http://127.0.0.1:54398/__ctl?signal=off"      no signal (every call is dropped)
 *   curl "http://127.0.0.1:54398/__ctl?signal=on"       signal back
 *   curl "http://127.0.0.1:54398/__ctl?loseReplies=2"   the server saves the next 2 sends, the phone never hears back
 *   curl "http://127.0.0.1:54398/__ctl"                 state + last 40 lines
 *
 * Photo uploads are answered here (the test copy has no photo storage), with the same fixed key the
 * real upload uses. Only ever forwards to 127.0.0.1.
 */
import http from 'node:http';

const SLOT_PORTS = { a: 54321, b: 54421, c: 54521 };
const SLOT = (process.env.TESTCOPY_SLOT || 'a').trim().toLowerCase();
if (!SLOT_PORTS[SLOT]) throw new Error(`TESTCOPY_SLOT must be a, b or c (got "${SLOT}")`);
const UP = { host: '127.0.0.1', port: SLOT_PORTS[SLOT] };
const PORT = Number(process.env.DRIVER_PHONE_RELAY_PORT || 54398);
const ORG = process.env.TESTCOPY_ORG_ID || 'a7e50000-0000-4000-8000-000000000001';
const st = { signal: 'on', loseReplies: 0 };
const log = [];
const note = (line) => {
  const t = new Date().toTimeString().slice(0, 8);
  log.push(`${t} ${line}`);
  if (log.length > 400) log.shift();
  console.log(`${t} ${line}`);
};

const cors = (req) => ({
  'Access-Control-Allow-Origin': req.headers.origin || '*',
  'Access-Control-Allow-Headers': req.headers['access-control-request-headers'] || '*',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
  'Access-Control-Allow-Credentials': 'true',
});

const formField = (body, name) => {
  const m = body.toString('latin1').match(new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)`));
  return m ? m[1] : null;
};

const SAVE = /\/functions\/v1\/fleet-[a-z]+\/.+/;

http
  .createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/__ctl') {
      const s = url.searchParams.get('signal');
      if (s === 'on' || s === 'off') {
        st.signal = s;
        note(`SIGNAL ${s.toUpperCase()}`);
      }
      if (url.searchParams.has('loseReplies')) st.loseReplies = Number(url.searchParams.get('loseReplies')) || 0;
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ ...st, log: log.slice(-40) }, null, 2));
    }
    if (st.signal === 'off') return req.socket.destroy();
    const path = url.pathname.replace('/functions/v1/', '');

    if (req.method === 'POST' && /\/functions\/v1\/fleet-core\/upload$/.test(url.pathname)) {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      return req.on('end', () => {
        const body = Buffer.concat(chunks);
        const captureId = formField(body, 'captureId');
        const kind = formField(body, 'photoKind');
        const type = formField(body, 'evidenceType') ?? 'photo';
        const key =
          captureId && kind
            ? `evidence/${ORG}/${type}/${captureId.toLowerCase()}-${kind}.jpg`
            : `evidence/${ORG}/${type}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
        note(`photo upload answered here (${body.length} bytes)`);
        res.writeHead(200, { 'content-type': 'application/json', ...cors(req) });
        res.end(JSON.stringify({ url: `https://fake.local/file?k=${encodeURIComponent(key)}` }));
      });
    }

    const lose = req.method === 'POST' && SAVE.test(url.pathname) && !/\/(ping|upload)$/.test(url.pathname) && st.loseReplies > 0;
    if (lose) st.loseReplies -= 1;
    const p = http.request({ ...UP, path: req.url, method: req.method, headers: { ...req.headers, host: `${UP.host}:${UP.port}` } }, (r) => {
      if (req.method !== 'OPTIONS' && !/ping$/.test(path)) note(`${req.method} ${path.slice(0, 70)} → ${r.statusCode}${lose ? ' (reply LOST)' : ''}`);
      if (lose) {
        r.resume();
        r.on('end', () => req.socket.destroy());
        return;
      }
      res.writeHead(r.statusCode || 502, r.headers);
      r.pipe(res);
    });
    p.on('error', () => res.destroy());
    req.pipe(p);
  })
  .listen(PORT, '127.0.0.1', () => console.log(`Driver phone relay on ${PORT} → test copy ${UP.port}. Signal: on.`));
