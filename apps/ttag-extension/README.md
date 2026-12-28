# Roam Fleet T-Tag Reader (Chrome / Edge, Manifest V3)

This extension reads the fleet's own T-Tag account in the fleet's browser. It never types or stores the T-Tag password, never ticks the robot box, never clicks a T-Tag control, never reads or sends cookies, and keeps no T-Tag data after a pull ends. It reads nothing until the person presses **I agree** on its own page (`src/agree.html`), which opens when it is added, from its icon, and on the first pull. Only that yes is kept, in `chrome.storage.local`; raise `VERSION` in `src/agreement.js` when what it collects or does with it changes, so people are asked again.

Putting it in the Chrome Web Store: [docs/store/ttag-reader/listing.md](../../docs/store/ttag-reader/listing.md).

## Build and install

1. Open `chrome://extensions` (or `edge://extensions`) and turn on Developer mode.
2. Build the two unpacked folders:

   ```powershell
   node apps/ttag-extension/scripts/build-extension.mjs
   ```

   - `dist/store` — production only: T-Tag and Roam Fleet hosts; no localhost, no fake-site reader.
   - `dist/dev` — adds local Fleet previews, the local fake T-Tag host, and its fake-site reader.

   Add `--zip` for the file the Chrome Web Store takes. The store build also switches `DEV_BUILD` off, so its code refuses every local address.

3. Choose **Load unpacked**. Use `dist/store` for the normal extension or `dist/dev` for local testing.
4. Start the fake T-Tag site (made-up data only):

   ```powershell
   node apps/ttag-extension/test-site/server.mjs --port 5185
   ```

5. The fake site is for local checks only. The store build opens `https://atopup.h2k-jio.com/sign-in`; in the dev build a local browser/Playwright check can send `ttagOrigin: 'http://localhost:5185'` in the START payload (only that local test origin is accepted). Use any made-up email/password and tick the fake robot box yourself.

## What the extension can reach

**Store build:** only `https://atopup.h2k-jio.com/*`, `https://roamfleet.co/*` and `https://www.roamfleet.co/*`.

**Dev build adds:** local Fleet previews on ports `3002`, `3003`, `3004`, `5181`, `5191`, `5201` and the local fake T-Tag test site on port `5185` (localhost/127.0.0.1).

No `<all_urls>`, no `tabs` permission (Chrome would warn that it reads browsing history), no `cookies` permission, no `webRequest`, and no direct Supabase host permission. Ticket-only Save rows calls are made by the Roam Fleet page bridge with `credentials: 'omit'`, so the extension never needs or reads the user's Roam sign-in token.

## Page-to-extension contract (for the Fleet screen)

The Fleet page can check for the extension:

```js
window.postMessage({ channel: 'roam-ttag', type: 'ROAM_TTAG_PING', requestId: '1' }, location.origin);
// receives ROAM_TTAG_PONG with { version, extensionVersion }
```

It can also read `document.documentElement.dataset.roamTtagExtension` (present only when the bridge is loaded).

To start, the Fleet page first calls the signed-in `POST /fleet-toll/toll/ttag/pull/start` route with `{ extensionVersion }`, then posts the result to the extension:

```js
window.postMessage({
  channel: 'roam-ttag',
  type: 'ROAM_TTAG_START',
  requestId: '2',
  payload: {
    runId: start.runId,
    ticket: start.ticket,
    apiBase: 'https://csfllzzastacofsvcdsc.supabase.co/functions/v1/fleet-toll',
    publicKey: '<publishable/anon key from the Fleet app config>',
    targets: start.tags,       // [{ tagNumber, days, ... }]
    pageCap: start.pageCap
    // optional, dev build only: ttagOrigin: 'http://localhost:5185'
  }
}, location.origin);
// receives ROAM_TTAG_RESPONSE with { response: { ok: true, started: true, runId } }
```

`publicKey` must be the publishable/anon key only, never a service-role key.

The bridge forwards progress to the page as `ROAM_TTAG_EVENT` and the final server summary as `ROAM_TTAG_RESULT`:

```js
window.addEventListener('message', (event) => {
  if (event.source !== window || event.origin !== location.origin) return;
  const msg = event.data;
  if (!msg || msg.channel !== 'roam-ttag') return;
  if (msg.type === 'ROAM_TTAG_EVENT') {
    // msg.event.phase: sign_in_done | reading | saving
    // reading carries tagNumber, dayIndex, dayCount, day, pagesRead, label
  }
  if (msg.type === 'ROAM_TTAG_RESULT') {
    // msg.result is the finish route body: { ok, replay, summary }
  }
});
```

To cancel from the Fleet overlay:

```js
window.postMessage({ channel: 'roam-ttag', type: 'ROAM_TTAG_CANCEL' }, location.origin);
```

The extension's own T-Tag bar has a Stop button that does the same. The Fleet page should also call `POST /fleet-toll/toll/ttag/pull/:runId/stop` if the pull remains active, or poll `GET /fleet-toll/toll/ttag/pull/status`.

## Reader and navigation rules

- One reader in `src/page-reader.js` checks the expected page and headings. Anything else returns `site_changed` and nothing from that page is saved.
- T-Tag pages are opened one at a time, with at least 1.5 seconds between page loads.
- Every page read calls the ticket-only page-progress route immediately. A retry uses the same page key, so progress is counted once and an interrupted run still keeps every page it read.
- Only tags active in Roam and present on the T-Tag account are read.
- A day is saved only after every page of that day is read. Finished days stay finished if a later day fails.
- Balance is saved only as `providerBalance` / `providerBalanceDate`; it is never a money movement.
- Failure top-ups are skipped; the shared key builders on the server create the same toll and top-up keys as the CSV reader.
- The service worker keeps the active run in `chrome.storage.session` only and clears it after every terminal outcome. A closed T-Tag/Roam tab leaves the run for the server's 15-minute idle close.

## Tests

From the repository root:

```powershell
pnpm --dir apps\ttag-extension test
```

The tests build both manifest variants and use the dev build. They cover the store/dev host split, page parsing, heading refusal, amount/date formats, no-cookie/no-click rules, the 1.5-second delay, per-page progress calls, tag matching, and every fake-site page including a three-page passage day and Failure top-ups.
