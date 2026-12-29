# Roam — design overrides

Where Roam changes a factory design rule or the owner house style. Everything else follows `core/design-rules.md` and `libraries/design/house-styles/owner.md`.

| Rule | Roam instead | Why |
|---|---|---|
| design-rules #7 (check at phone, tablet and desktop) | **Roam Driver is phone only.** iPad and the web copy show the phone layout; there are no tablet or desktop designs. | It's a phone app used in the car. |
| design-rules #6 (desktop gets its own layout) | **Fleet's desktop top navigation stays exactly as it is.** Redesigns port only the page content, even when Stitch draws a sidebar. Phone and tablet (under 1024px) use the drawer + bottom bar. | The owner wants the app-wide desktop frame unchanged. |
| design-rules #17 (light and dark both work) | **Roam Fleet is light only** (its new look has no dark mode). Driver and Dominion keep both. | The owner chose a light-only Fleet look (13 Dec 2026). |
| house-styles/owner #7 (no generated pictures) | Same rule, and **no car photos at all**: My Vehicle uses an icon. The old `apps/driver/public/images/splash-driver.png` shows a driver: never reuse it. | Pictures of people and invented car photos burned Stitch credit and broke the no-people rule. |
| design-rules #13 (currency from one formatter) | Always **J$**. Driver uses `jmd` (`components/cockpit/money.ts`). Stitch often draws a bare `$`; fix it in code. | Jamaican dollars only. |
| design-rules #11 (plain words) | Customer screens never mention Roam's database, coverage or lookups ("Not in the parts list yet", "Roam will look this up"). Silent hiding beats explaining text. | The owner's customers only need what they act on. |
| design-rules #18 (quiet, short movement) | **Dominion's sign-in, opening and sign-out are bold 3D** (the vault door, about 2 seconds). It never delays typing or signing in, any tap or key ends it, a reload skips it, and "less movement" turns it off. The rest of Dominion keeps the quiet rule. | The owner asked for it and approved the moving sample (27 Dec 2026). |
| design-rules #18 (quiet, short movement) | **The Roam Plug website's Home is a bold 3D drive** (the Open Road), moved by the scroll. Words and buttons never wait for it; it rests when nobody moves, and "less movement" shows still pictures. The website's other pages and the app keep the quiet rule. | The owner asked for it: "go all out with everything, 3d, animation" (29 Dec 2026). |
