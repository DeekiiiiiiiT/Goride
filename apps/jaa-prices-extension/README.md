# Roam JAA prices (Chrome / Edge)

Roam staff only. Adds **Get prices from JAA** to Dominion → Fuel → JAA list → Upload prices. It brings JAA's Fuel Prices report into the same pop-up as a file chosen by hand; the same checks run and nothing is saved until staff press Save. Plan: `docs/plans/dominion-jaa.md` §16.

It opens JAA in a new tab. If JAA asks, staff sign in there themselves. It never reads or fills in the password, never reads cookies or the Roam sign-in, never saves a file, and does nothing in JAA tabs Dominion didn't open. Kept apart from the Fleet gas card reader (`apps/roam-staff-extension`).

**Install:** `chrome://extensions` → Developer mode → Load unpacked → the `extension` folder. Then reload Dominion.

**Checks:** `node --test apps/jaa-prices-extension/tests/rules.test.mjs`, and on a test copy `pnpm check:jaa-prices`.
