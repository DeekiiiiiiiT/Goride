# Roam staff reader (Chrome / Edge, Manifest V3)

Roam staff only. It pulls Roam's own **Advance Fleet Card** (JAA) Company Transactions for Fleet Admin, in the staff member's own signed-in browser. It is loaded unpacked on Roam's own computer; it is not on the Chrome Web Store and fleets never install it.

## Privacy promises

- It never types, reads or stores the JAA password, and never clicks **Log In**. You sign in yourself in the tab it opens.
- It never reads or sends cookies (no `cookies` permission). Requests to JAA are same-origin from the JAA tab itself.
- It never downloads or saves a file (no `downloads` permission). The CSV export is read as text in memory and sent straight to Roam.
- It never reads your Roam sign-in token. Saves go through the Fleet Admin page with the public key and a one-run ticket, `credentials: 'omit'`.
- It talks only to `www.advancefleetcard.com` and Roam (`roamfleet.co` and Roam's server). No `<all_urls>`, no `webRequest`.
- It keeps nothing after a run: the run's ids and ticket live in `chrome.storage.session` and are cleared when the run finishes, is stopped, or times out.
- It waits at least 1.5 seconds between requests to JAA and reads long ranges in parts of at most 31 days.

## Build and install

1. Build:

   ```powershell
   pnpm --filter @roam/roam-staff-extension build
   ```

   - `dist/store`: the real one. Only Advance Fleet Card and roamfleet.co.
   - `dist/dev`: also local Fleet previews (`localhost` / `127.0.0.1` on 3002, 3003, 3004, 5181) and the fake JAA site on `http://127.0.0.1:5186`. For tests only.

2. Open `chrome://extensions` (or `edge://extensions`) and turn on **Developer mode**.
3. Choose **Load unpacked** and pick `apps/roam-staff-extension/dist/store`.
4. Open Fleet Admin → Gas cards and press **Pull from Advance Fleet Card**.

## How a pull works

1. Fleet Admin starts a run on the server and posts it to the extension (`ROAM_STAFF_JAA_START`).
2. The extension opens `…/reports/myreports.aspx?report=Company+Transactions` in a new tab. If JAA asks you to sign in, a slim Roam bar says "Roam is waiting for you to sign in." and waits up to 10 minutes.
3. Once you are in, it posts the report page's own form for each part of the date range (the allowed company, Department `[All]`, Generate for `All`), then reads that report's CSV export.
4. Only when every part was read whole does it send the raw CSV to Roam in parts of the header plus at most 200 lines, then finishes the run. If anything can't be read, nothing is sent and the pull stops with a reason (`signed_out`, `site_changed`, `site_down`, `export_unreadable`, `export_incomplete`, `wrong_account`, …).
5. When done, it brings Fleet Admin back to the front and the JAA bar says "Done. You can close this tab." The bar's **Stop** button cancels.

## Page messages

Same-origin `window.postMessage` on `channel: "roam-staff"`: see `docs/plans/jaa-pull-build-contract.md` §5. The bridge also sets `document.documentElement.dataset.roamStaffExtension` to the version. A START gets a `ROAM_STAFF_RESPONSE {response}` with the same `requestId` (`{ok:true, started:true, runId}` or `{ok:false, code, message}`).

`apiBase` is the functions base (`https://csfllzzastacofsvcdsc.supabase.co/functions/v1`, or `http://127.0.0.1:54321/functions/v1` in the dev build); the extension only calls `<apiBase>/fleet-fuel/jaa-pull/rows` and `/finish`.

## Tests

```powershell
pnpm --filter @roam/roam-staff-extension test
```

Unit tests build both manifests and cover permissions, allowed origins, the START check, date splitting, the report form, the export URL, CSV header/completeness checks and CSV parts. The fake JAA site and Playwright scenarios live in `test-site/` and `e2e/jaaPull*`.
