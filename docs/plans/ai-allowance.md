# AI allowance: a fair share for every person and company

28 Dec 2026. Built and tested on the test copy, not live yet. Follows the cost meter fix and the cheaper fuel photo reading on the same branch.

## 1. Goal

No single person or company can use up the AI that everyone shares, and the AI bill has a known ceiling.

For the owner (a bill that can't surprise) and for every driver and fleet (their photos are still read when someone else is misusing the app). A fill is **never** refused because of this.

## 2. Today

- Every paid AI call goes through one gate, `trackedProviderCall` in [api_usage_logger.ts](../../supabase/functions/_fleet-server/api_usage_logger.ts). It checks one shared limit per AI company, set in Dominion → API Center → Budgets.
- **Google: US$15 a day, US$80 a month. DeepSeek: US$5 and US$30. OpenAI: no limit at all.**
- That one pot is shared by drivers' photos and our own work (reading manuals, finding parts, drawing pictures). Nearly all AI spending in the last 30 days was our own work, so a big manual upload could stop drivers' photos being read that day.
- Roam Fleet and Roam Driver have no limit per person. Roam Plug allows 30 dashboard scans an hour per person, with no daily or monthly limit.
- People who are not signed in are already refused (checked on live, 28 Dec).

## 3. Who can do what

| Who | Can |
|---|---|
| Driver, Plug user | Use their share. Sees a message only on a live scan that is over the limit |
| Fleet owner, manager | See their company's use this month |
| Dominion staff who can edit API Center | Change the limits, give one company or person more |

A company sees only its own numbers. Limits are checked on the server, never only in the app.

## 4. The limits

One **read** = one photo or file sent to AI. A normal fill is 2 reads.

| Limit | A day | A month | Most it can cost a month |
|---|---|---|---|
| One driver or fleet user | 40 | 400 | about US$2.20 if every read is a pump photo |
| One company | none | 200 for each active driver, never less than 500 | about US$1.10 a driver |
| One Roam Plug user (dashboard photos) | 20 | 100 | about 5 US cents |

- The busiest month seen is about 53 fills for one driver: 106 reads. So 400 leaves nearly four times that, for retakes and other papers.
- An "active driver" logged a fill or a trip in the last 30 days.
- **Shared limits stay above these,** split in two so our own work can't starve customers:
  - Customers' photos: Google US$10 a day, OpenAI US$5 a day and US$30 a month.
  - Our own work: Google US$5 a day.
  - The Google monthly limit stays US$80 for both together. Our own work stops when US$60 of it is spent (75%), so US$20 is always left for customers' photos.

## 5. Rules

1. **A fill is always saved.** The limit only decides when its photo is read.
2. Over the **daily** limit, a fill waits and is read after midnight Jamaica time. It does not use up its three tries.
3. Over the **monthly** limit, the fill goes to Needs a look with "This month's photo reading is used up. Type the numbers from the photo." The fleet types them, never the driver.
4. A live scan over the limit: the driver's photo is kept and the fill carries on as a waiting fill. A Plug user is asked to type the reading.
5. Other files (receipts, invoices, papers) say "Today's reading is used up. Type it in, or try again tomorrow."
6. The read is counted **before** the AI is called, so ten taps at once can't slip past. If the AI service fails, the read is given back.
7. The same fill read again by the server after a failure counts once: the failed read is given back.
8. Days and months follow Jamaica time.
9. Our own work (manuals, parts, pictures) never counts against a person or company.
10. If the counter can't be reached, the read goes ahead. The shared limits still protect the bill.

## 6. Screens

### Dominion → API Center → new tab "Allowances"
- Three limits to edit: driver or fleet user, company, Roam Plug user. **Save** changes them for everyone at once.
- The two shared pots, with today's spending beside each.
- A list of this month's biggest users: name, reads, share of the limit, cost. Search. Filter: All / Close to the limit / Over.
- On a row, **Give more**: pick 2, 3 or 5 times, this month or always, and a short reason. **Put back** removes it. Their fills and papers waiting for tomorrow are read on the next run, within 10 minutes. The same happens for everyone when the limits are raised.
- Phone: cards with the button on each; the limits open in a bottom sheet.
- Loading, "Nobody is close to the limit" and "Couldn't load. Try again" states.
- The Budgets tab stays; its rows show the two pots.

### Roam Fleet → Settings
- One line: "Photo reading this month: 212 of 1,000", with a bar. No prices.
- At 80% and at 100% the owner gets one notice in the bell, once a month each.

### Roam Driver
- No new screen. A waiting fill already says it is waiting.

### Roam Plug
- The existing "type the reading" message, reworded: "That's today's photo limit. Type the reading."

## 7. Data

- `private.ai_allowance_use`: who (person or company), day or month, reads. One row each, added up in the database.
- `private.ai_allowance_setting`: the limits, plus any extra given to one person or company, who gave it, why, and until when.
- `public.take_ai_read(...)`: checks both limits and counts in one step. Server only.
- `public.give_back_ai_read(...)`: for a failed call. Server only.
- Counts start at zero. Nothing to move across. Daily rows are deleted after 60 days.

## 8. Server

- The check goes in the one gate every call already uses, with a new `for: "customer" | "roam"` on each call. A call that doesn't say is treated as ours and refused in tests, so a new one can't be forgotten.
- Customer calls to cover: receipt scan, fuel receipt, dashboard scan, odometer check, document read, invoice read, inspection, CSV column match, fleet analysis, the background pump and dashboard readers, split fills, service papers, toll receipt amount, Plug dashboard scan, Plug vehicle papers.
- The person must be recorded as well as the company. Today most calls record neither the person nor, until this branch is live, the company.
- Over the limit returns `429`, a plain message, and when to try again.

## 9. Edge cases

- A person in two companies: counted once as a person, and for the company the fill belongs to.
- An independent driver with no company: person limit only.
- Fills logged offline for days and sent together: up to 40 reads that day, the rest the next day, oldest first.
- A new company with one driver gets the 500 minimum from day one.
- Limits lowered below what someone has used: they stop there, and nothing already read changes.

## 10. Done tests

1. The 41st read in a day is refused; the first after midnight Jamaica time works.
2. Twenty reads sent at once with 5 left: exactly 5 go through.
3. A fill over the daily limit is saved, waits, and is read the next day with its three tries intact.
4. A fill over the monthly limit goes to Needs a look with the right words, and saving the numbers finishes it.
5. One driver at the limit doesn't stop another driver in the same company.
6. A company at its limit doesn't stop another company.
7. Our own work using its whole daily pot doesn't stop a driver's photo.
8. A failed AI call gives the read back.
9. Give more works at once, and ends when it should.
10. A fleet owner can't see another company's use, and a fleet user can't change a limit.
11. The 80% and 100% notices each arrive once.
12. OpenAI stops at its new daily limit.
13. Every customer call in section 8 records a person or a company.
14. With the counter unreachable, a photo is still read.
15. Dominion and Fleet screens pass on phone and desktop, with loading, empty and error states.

## 11. Build order

1. **OpenAI limit and the two pots.** Small, and it closes the biggest hole.
2. **Count and limit per person and company,** with fills waiting instead of failing.
3. **Dominion "Allowances" tab.**
4. **Fleet's line and the two notices.**

## 12. Out of scope

Charging for extra reads, selling plans with bigger allowances, reading on the phone for free, and Google Maps costs.

## 13. Findings

1. **OpenAI has no spending limit.** Fix: US$5 a day and US$30 a month, hard stop (step 1).
2. **Customers and our own work share one pot.** Fix: two pots (step 1).
3. **Three AI readers have no screen using them:** toll CSV, toll picture and inspection. Any signed-in user could still call them. Fix: remove them in step 2.
4. **Calls don't record who made them.** Fix: person and company on every customer call (step 2).
