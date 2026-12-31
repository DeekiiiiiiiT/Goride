/product-manager

Give a second opinion on a plan. Find what is wrong with it before we build it. Assume its writer is too sure of it.

Use my skills too: pm-scope, pm-stories, pm-journeys, arch-data, arch-api, arch-state, backend-engineer, be-domain, be-jobs, sec-access, sec-privacy, sec-abuse, ux-navigation, ux-forms.

**Folder:** C:/Roam/goride-plug-mechanics
**The plan:** docs/plans/plug-mechanics.md (read all of it)

**What it's for:** a person orders a car service in Roam Plug, a mechanic shop gets it in Roam Plug Partners and answers. It should feel like ordering food, but the shop may have to look at the car first, and nobody pays for work they didn't agree to.

**Rules for this job**
- Read only. Change no code, no database and not the plan. The one file you write is the report below.
- Don't touch live data. Don't start or stop the test copy.
- Read the real code. The plan can be wrong about it.

**Read first**
- CLAUDE.md and docs/app-pack/app.md
- docs/plans/plug-store-stock.md section 16, docs/plans/plug-admin.md, docs/plans/plug-partners-auto-parts.md
- supabase/migrations/20261222150508_partners_tables.sql, 20261222155044_partners_server_functions.sql, 20261224230122_plug_store_stock.sql, 20261227032207_plug_hold_asks.sql, 20261225220926_plug_me_and_vehicle.sql
- supabase/functions/partners, supabase/functions/explorer (holds.ts, suspended.ts, switched_off.ts, my_vehicle.ts, plug_admin.ts), supabase/functions/platform-catalog
- apps/plug/src/app, apps/plug/src/admin, apps/partners/src

**These must always stay true. For each one, try to break it:** done twice, done halfway, done by the wrong person, two people at the same moment, a lost signal, an old app version, a late timer, a failed alert.
1. No bill is ever higher than what the customer agreed to in the app.
2. Only the customer can agree to a price.
3. One tap makes one order, one answer and one service in the car's history.
4. Every order ends. None hangs, and no car gets stuck at a shop.
5. A shop never sees another shop's orders. A person never sees another person's.
6. Name, phone, plate, words and photos are seen only by who the plan says, and are erased when it says.
7. Parts-only shops, holds, stock and sales work exactly as they do today.
8. People with older Roam Plug and Partners versions aren't broken.

**Also answer**
1. Section 2, "Today": is each fact true? Give the file and line.
2. Section 5, the states: is a state, a way out or an ending missing? Is any state impossible to leave?
3. Sections 6 to 8: do the rules, tables and calls agree with each other? Which rule has no table or call behind it?
4. Section 9: is a screen, button, message or state missing? Is there a button that leads nowhere? Could a normal person get stuck?
5. Is anything too much for the first build? Is anything in "P1" or "Later" needed on day one?
6. Would a real garage use this on a busy day? Say where it's slower than a phone call.
7. Section 11: which rules have no test?
8. Section 13: is the build order right, and does each go-live step work with the older one still running?
9. What does the plan guess without saying so?

**Already decided. Don't argue these:** the customer pays at the shop, Roam takes no cut in this build, no rate for mechanics yet, Roam Plug is app stores only, Partners not being in the Play Store yet is not a problem, we don't wait for real shops, and no code from the GitHub repos.

**Write the report to:** C:/Roam/goride-plug-mechanics/docs/plans/plug-mechanics-second-opinion.md

In this order:
1. **Verdict:** ready or not ready to build, and the three biggest reasons.
2. **Must fix** (M1, M2…): would lose money, leak details, break something that works, or leave someone stuck.
3. **Should fix** (S1, S2…).
4. **Small.**
5. **A table of the plan's facts:** true, wrong or couldn't check, with file and line.
6. **What you tried to break and couldn't.**

For each finding: what is wrong, the steps that make it happen, the proof (file and line, or plan rule number), what the person would see, and **one** fix. No lists of options. Plain words. Say when you're not sure. Don't praise.

When you're done, reply with only the verdict, how many of each kind, and the link to the report.
