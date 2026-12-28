# Roam Fleet T-Tag Reader: Chrome Web Store page

Everything to paste into the [Chrome Web Store dashboard](https://chrome.google.com/webstore/devconsole). Publisher: Digital Goodys.

**Before you submit:** the privacy policy section must be live at https://roamenterprise.co/privacy#ttag-reader.

**Upload file:** `apps/ttag-extension/dist/roam-ttag-reader-1.1.0.zip` (make it with `node apps/ttag-extension/scripts/build-extension.mjs --zip`).

The name and the short description come from the upload file.

## Store listing

**Description:**

Roam Fleet T-Tag Reader brings your own T-Tag records into your company's Roam Fleet account, so you don't have to type in tolls or upload files.

HOW IT WORKS
• In Roam Fleet, open Tag Inventory and press Pull from T-Tag
• Sign in to T-Tag yourself, in the tab that opens
• The extension reads your tags and saves them to Roam Fleet
• You see a summary of what was new

WHAT IT READS
• Your tags: number, name, status and balance
• Your tolls: plaza, lane, date, time and amount
• Your top-ups and rebates

WHAT IT NEVER DOES
• It never reads or saves your T-Tag password
• It never changes anything on your T-Tag account
• It never reads any other website
• It never reads T-Tag unless you agree and press Pull from T-Tag

You need a Roam Fleet account and your own T-Tag account (Jamaica). You can stop at any time from the extension's icon.

This extension is made for Roam Fleet. It isn't made or run by JIO or T-Tag.

| Field | Answer |
|---|---|
| Category | Workflow & Planning |
| Language | English |
| Store icon | `icon-128.png` |
| Screenshots | `screen-1-tags.png`, `screen-2-agree.png`, `screen-3-pulling.png`, `screen-4-summary.png` |
| Promo tiles, video | Leave empty |
| Homepage URL | https://roamfleet.co |
| Mature content | No |

## Privacy

**Single purpose:**

> Copies the user's own T-Tag toll records (tags, tolls, top-ups, rebates and balances) into their company's Roam Fleet account when they press Pull from T-Tag.

**Why it needs storage:**

> Keeps the details of the pull in progress (its ID, a short-lived ticket, the tags to read, and the account's tag numbers, names, statuses and balances) in session storage until the pull ends, and remembers in local storage that the user agreed to the data disclosure.

**Why it needs alarms:**

> Ends a pull after 10 minutes if the user never signs in to T-Tag, so it isn't left waiting.

**Why it needs these websites (host permission):**

> atopup.h2k-jio.com is the T-Tag website. The extension reads the tag, toll, top-up and rebate tables there, after the user signs in themselves. roamfleet.co is our own app. The user starts the pull there, and the extension passes progress and the records back to that page to be saved. It runs on no other website.

**Remote code:** No, I am not using remote code.

**Data it collects. Tick these:**

| Tick | Why |
|---|---|
| Personally identifiable information | Tag numbers, and the names people give their tags |
| Financial and payment information | Toll, top-up and rebate amounts, balances and top-up transaction numbers |
| Location | A toll's plaza and time show where a vehicle was |
| Website content | The tables it reads on the T-Tag website |

Leave the rest empty: health, authentication, personal communications, web history, user activity.

**Tick all three promises.** They are true: we don't sell the data, don't use it for anything else, and don't use it for credit or loans.

**Privacy policy:** `https://roamenterprise.co/privacy#ttag-reader`

## Distribution

| Field | Answer |
|---|---|
| Payment | Free |
| Visibility | Unlisted |
| Countries | All regions |

## Test instructions

A reviewer can't finish a pull: it needs a real T-Tag account. Paste this (500 characters at most):

> Needs a Roam Fleet account and the customer's own T-Tag (Jamaica toll) account. We can't share a T-Tag login: it is a real customer's account.
> 1. Add the extension. Its page says what it reads. Nothing is read before "I agree".
> 2. The toolbar icon reopens that page, with "Stop reading T-Tag".
> 3. In Roam Fleet, Tag Inventory, the user presses "Pull from T-Tag" and signs in to T-Tag. The extension reads the toll tables and Roam Fleet shows a summary. See the screenshots.

If Google asks for a Roam Fleet login, use a test account with made-up data, never a real company's. Type the password only in the dashboard.

## After Google approves it

1. Copy the store link and set it as `VITE_TTAG_EXTENSION_CHROME_URL` on the Roam Fleet Vercel project, then redeploy. Edge can use the same link.
2. Remove the old copy (chrome://extensions, "Roam T-Tag Pull Reader") before adding the store one. Two copies at once would both answer Roam Fleet.
3. Add the store copy, press I agree, and do one real pull.

## Pictures

Made from the app on the local test copy with made-up tags (slot c shown):

```powershell
$env:VITE_TTAG_TEST_ORIGIN = "http://localhost:5185"; pnpm testcopy --slot=c --only=fleet --built
```

```powershell
node apps/ttag-extension/test-site/server.mjs --port 5185
```

```powershell
$env:TESTCOPY_SLOT = "c"; $env:TTAG_STORE_PICTURES = "docs/store/ttag-reader"; node node_modules/@playwright/test/cli.js test -c playwright.ttag-pull.config.ts -g "store pictures"
```
