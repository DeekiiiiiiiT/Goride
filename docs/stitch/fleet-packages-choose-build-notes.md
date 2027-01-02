# Choosing a package drawings: build notes

Checked 1 Jan 2027 against the two `fleet-packages-choose-*-prompt.txt` files. 14 of 14 drawings are here: desktop 7, phone 7 (`fleet-packages-choose-web/`, `fleet-packages-choose-phone/`). Ported the same day. The prompt text wins wherever a drawing differs; the numbers come from the app.

| Drawing | Built in | Checked at (`e2e/fleet-packages-trial.spec.ts`) |
|---|---|---|
| 1 Your plan, free days | `YourPlan.tsx` `Where`, `Bill` | 1, 13 |
| 2 Choose a package | `ChoosePlan.tsx` | 1, 5 |
| 3 Check and start | `CheckPlan.tsx` | 1, 7 |
| 4 Check a smaller package | `CheckPlan.tsx`, the amber part | 1, 5 |
| 5 Package chosen | `CheckPlan.tsx`, after Start | 1, 2 |
| 6 Look only | `PlanChip.tsx` `LookOnlyChip` | 2, 3, 12 |
| 7 Stop your plan | `CheckPlan.tsx` `StopPlan` | 5 |

## Not drawn, built from the same parts
- Free days reminder: in the title bar on a computer, behind the bell on a phone and a tablet.
- Add Rental or Rideshare: the Check screen, with the GCT question first.
- "30 days free. No card." on the sign-up page.
- Roam Fleet Admin: one line on a company's Plan tab, and Give more time.

## On purpose
- The installed app shows no price and no button to choose (store rules).
- A tablet has no drawing: it gets the computer's page in one column.
- Your plan stays a tab of Settings on desktop, with the menu as it is. Choose a package is a page of its own there, as drawn.
- The bill keeps the Photo reading row, and Your plan keeps "You can add" below it: both were there before.
- Made-up things behind the pop-ups (other prices, pounds, GPS, webhooks) are not built.
- On a phone the page behind Check a smaller package is "Choose a package"; the drawing says "Your plan" by mistake.
- The names sit on a slightly darker lid than drawn, so white stays readable.
- The X is 48px on a phone, larger than drawn, for the finger.
