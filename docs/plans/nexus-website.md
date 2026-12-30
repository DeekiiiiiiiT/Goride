# Roam Nexus website (roamnexus.app)

## Where we stopped
30 Dec 2026: the moving sample of "The Knot" is built and waiting for the owner's yes. Nothing is live. No drawings, pages or app build yet.

- See it: `node apps/nexus/site/sample-server.mjs 3050 C:/Roam/Goride/apps/plug/node_modules/three`, then http://localhost:3050
- Check it: `PLAYWRIGHT_FROM=C:/Roam/Goride/package.json node apps/nexus/site/check-sample.mjs http://localhost:3050/ smooth` (also `use`, `plain`)
- Every object alone: http://localhost:3050/bench.html (add `?back` for the other side)

## The one idea
You are at the place where Roam's roads are tied together, and when you scroll, the knot loosens and hands you one product at a time, then ties itself back up into the logo. "Nexus" comes from the Latin for "to bind or tie".

## The look
- Six strands, each a different road: Fleet asphalt, Rides violet night road, Driver dashboard glass, Rush woven ribbon, Rush Courier bike lane, Plug transit line.
- The weave is a true alternating knot (`strands.js`): each strand goes over, then under. `WAVE` keeps every crossing clear.
- Traffic keeps left. No people.
- Dark graphite, one warm light at the centre.

## Claims
Fleet, Driver and Plug are shown as ready. Rides, Rush and Rush Courier say "Coming soon": they have no real customers or shops yet. The link shown between products (Driver into Fleet) works today.

## Before the real site
- The car, taxi and bus are borrowed from `apps/plug/site/vehicles.js`; move them to a shared place.
- Try it on a real phone.
- Make the logo's small version (app icon, browser tab). At small sizes six strands may be too fine.
- Pages: home, one per product, for business, about, help, privacy and terms.
- roamdriver.co and roamenterprise.co stay paid until sign-in, password-reset, privacy and terms links have moved.
