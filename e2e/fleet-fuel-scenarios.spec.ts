import { expect, test, type Page } from "@playwright/test";
import {
  closeTop,
  expectGoodLook,
  isPhone,
  openCardMenu,
  openDialog,
  openFillMenu,
  openFuel,
  pickMenu,
  press,
} from "./fleetFuelCheckHelpers";
import { expectNoSignalSign } from "./fleetPhoneFrame";

/**
 * Fuel scenarios on the TEST COPY, phone (393×852) and desktop (1440×900).
 * Nothing here saves: every pop-up is opened, checked and closed, so the fake data stays the same.
 * Delete buttons are only opened to see the "are you sure?" step, then kept.
 * Run: pnpm check:fuel
 */

const title = (page: Page, t: RegExp) =>
  page.locator('[role="dialog"]:visible, [role="alertdialog"]:visible').last().getByText(t).first();

test.describe("All Fuel pages", () => {
  test("1. Phone: the page's name moves between the five Fuel pages", async ({ page }, ti) => {
    test.skip(!isPhone(page), "Desktop uses the Fleet Operations menu");
    await openFuel(page, "queue");
    let now = "Review Queue";
    for (const [pill, heading] of [
      ["Fuel Cards", /^Fuel Cards$/],
      ["Transaction Logs", /^Transaction Logs$/],
      ["Fuel Integrity", /^Fuel Integrity$/],
      ["Configuration", /^Configuration$/],
      ["Review Queue", /^Review Queue$/],
    ] as const) {
      await press(page, new RegExp(`^${now}`));
      await openDialog(page).getByRole("button", { name: pill }).click();
      now = pill;
      await expect(page.getByRole("heading", { name: heading }).first()).toBeVisible();
    }
    await expectGoodLook(page, ti, "pill-strip");
  });

  test("2. Desktop: Fleet Operations menu lists the five Fuel pages", async ({ page }, ti) => {
    test.skip(isPhone(page), "Phone uses the page's name");
    await openFuel(page, "queue");
    await press(page, /^Fleet Operations/);
    for (const n of ["Review Queue", "Fuel Cards", "Transaction Logs", "Fuel Integrity", "Configuration"]) {
      await expect(page.getByText(n, { exact: true }).filter({ visible: true }).first()).toBeVisible();
    }
    await expectGoodLook(page, ti, "fleet-ops-menu");
  });
});

test.describe("Review Queue", () => {
  test("3. Review Queue shows the fills needing a look", async ({ page }, ti) => {
    await openFuel(page, "queue");
    await expect(page.getByRole("heading", { name: /Fills needing a look/ }).or(page.getByRole("button", { name: /^Needs a look/ })).filter({ visible: true }).first()).toBeVisible();
    await expectGoodLook(page, ti, "review-queue");
  });

  test("4. A fill opens with Reject, Save numbers and Save and approve (nothing pressed)", async ({ page }, ti) => {
    await openFuel(page, "queue");
    if (isPhone(page)) {
      // A fill whose station Roam is still checking has no Reject: open the next one until one has it.
      const fills = page.getByRole("list").getByRole("button", { name: /^Open/ });
      for (let i = 0, n = await fills.count(); i < n; i++) {
        await fills.nth(i).click();
        const held = page.getByText(/Roam is reviewing this station/).filter({ visible: true }).first();
        const reject = page.getByRole("button", { name: /Reject/ }).filter({ visible: true }).first();
        await expect(held.or(reject).first()).toBeVisible();
        if (await reject.isVisible()) break;
        await press(page, "Back");
      }
    }
    await expect(page.getByRole("button", { name: /Reject/ }).filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /Save numbers/ }).filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /Save and approve/ }).filter({ visible: true }).first()).toBeVisible();
    await expectGoodLook(page, ti, "review-fill-open");
  });

  test("5. Refresh Data reloads without an error", async ({ page }) => {
    await openFuel(page, "queue");
    await press(page, "Refresh Data");
    await expect(page.getByText(/Couldn't load|Something went wrong/i)).toHaveCount(0);
    await expect(page.getByRole("heading", { name: /^Review Queue$/ }).first()).toBeVisible();
  });
});

test.describe("Fuel Cards", () => {
  test("6. Fuel Cards lists the cards", async ({ page }, ti) => {
    await openFuel(page, "cards");
    if (isPhone(page)) await expect(page.getByRole("button", { name: /^More actions for card/ }).first()).toBeVisible();
    else await expect(page.locator("table tbody tr").first()).toBeVisible();
    await expectGoodLook(page, ti, "cards");
  });

  test("7. Add Card opens with Provider and Status; Cancel leaves it unsaved", async ({ page }, ti) => {
    await openFuel(page, "cards");
    await press(page, "Add Card");
    await expect(title(page, /Add New Fuel Card/)).toBeVisible();
    await expect(openDialog(page).getByText("Provider").first()).toBeVisible();
    await expect(openDialog(page).getByText("Status").first()).toBeVisible();
    await expectGoodLook(page, ti, "add-card");
    await closeTop(page);
    await expect(page.getByText("Add New Fuel Card")).toHaveCount(0);
  });

  test("8. A card's ⋯ lists View transactions, Edit details and Delete card", async ({ page }, ti) => {
    await openFuel(page, "cards");
    await openCardMenu(page);
    for (const n of [/View transactions/i, /Edit details/i, /Delete card/i]) {
      await expect(page.getByRole("menuitem", { name: n }).or(openDialog(page).getByRole("button", { name: n })).filter({ visible: true }).first()).toBeVisible();
    }
    await expectGoodLook(page, ti, "card-menu");
  });

  test("9. View transactions opens Card details; Assignment history tab works", async ({ page }, ti) => {
    await openFuel(page, "cards");
    if (isPhone(page)) {
      await openCardMenu(page);
      await pickMenu(page, /View transactions/i);
    } else await press(page, /View transactions/i);
    await expect(title(page, /Card details/)).toBeVisible();
    await press(page, /^Assignment history/, "tab");
    await expectGoodLook(page, ti, "card-details");
    await closeTop(page);
    await expect(page.getByText("Card details")).toHaveCount(0);
  });

  test("10. Edit details opens the card editor; Cancel keeps it", async ({ page }, ti) => {
    await openFuel(page, "cards");
    await openCardMenu(page);
    await pickMenu(page, /Edit details/i);
    await expect(openDialog(page)).toBeVisible();
    await expect(openDialog(page).getByText("Provider").first()).toBeVisible();
    await expectGoodLook(page, ti, "edit-card");
    await closeTop(page);
  });

  test("11. Delete card asks first; Keep card leaves it there", async ({ page }, ti) => {
    await openFuel(page, "cards");
    await openCardMenu(page);
    await pickMenu(page, /Delete card/i);
    const ask = page.getByRole("alertdialog");
    await expect(ask.getByText(/Delete this fuel card\?/)).toBeVisible();
    await expectGoodLook(page, ti, "delete-card-ask");
    await ask.getByRole("button", { name: "Keep card" }).click();
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(page.getByText(/Fuel card deleted/)).toHaveCount(0);
  });
});

test.describe("Transaction Logs", () => {
  test("12. Transaction Logs opens on Transactions with its tabs and fills", async ({ page }, ti) => {
    await openFuel(page, "logs");
    for (const t of [/^Transactions/, /^Full Tanks/, /^Awaiting statement/]) {
      await expect(page.getByRole("tab", { name: t }).first()).toBeVisible();
    }
    await expect(page.getByRole("button", { name: /^(More actions for|Row actions)/ }).first()).toBeVisible();
    await expectGoodLook(page, ti, "logs");
  });

  test("13. Period picker opens with Week/Month/Quarter/Year/Custom; Cancel keeps the week", async ({ page }, ti) => {
    await openFuel(page, "logs");
    const week = () => page.getByTestId("fuel-logs-period-button").innerText();
    const before = await week();
    await page.getByTestId("fuel-logs-period-button").click();
    await expect(title(page, /Choose a period/)).toBeVisible();
    for (const n of ["Week", "Month", "Quarter", "Year", "Custom"]) {
      await expect(openDialog(page).getByRole("button", { name: n, exact: true })).toBeVisible();
    }
    await expectGoodLook(page, ti, "period");
    await closeTop(page);
    await expect.poll(week).toBe(before);
  });

  test("14. Previous and Next period move the week and come back", async ({ page }) => {
    await openFuel(page, "logs");
    const btn = page.getByTestId("fuel-logs-period-button");
    const before = await btn.innerText();
    await press(page, "Previous period");
    await expect.poll(() => btn.innerText()).not.toBe(before);
    await press(page, "Next period");
    await expect.poll(() => btn.innerText()).toBe(before);
  });

  test("15. Filters open with Vehicle, Driver and Status", async ({ page }, ti) => {
    await openFuel(page, "logs");
    await press(page, "Filters");
    for (const n of ["Vehicle", "Driver", "Status"]) await expect(openDialog(page).getByText(n, { exact: true }).first()).toBeVisible();
    await expectGoodLook(page, ti, "filters");
    await page.keyboard.press("Escape");
  });

  test("16. Add fuel offers Driver claim, Known fill and Gas Card + Cash", async ({ page }, ti) => {
    await openFuel(page, "logs");
    await press(page, "Add fuel");
    await expect(title(page, /How do you want to add fuel\?/)).toBeVisible();
    for (const n of [/^Driver claim/, /^Known fill/, /^Gas Card \+ Cash/]) {
      await expect(openDialog(page).getByRole("button", { name: n })).toBeVisible();
    }
    await expectGoodLook(page, ti, "add-fuel");
    await closeTop(page);
  });

  for (const [n, choice] of [
    [17, "Known fill"],
    [18, "Driver claim"],
    [19, "Gas Card + Cash"],
  ] as const) {
    test(`${n}. Add fuel → ${choice} opens its form; closing saves nothing`, async ({ page }, ti) => {
      await openFuel(page, "logs");
      await press(page, "Add fuel");
      await openDialog(page).getByRole("button", { name: new RegExp(`^${choice.replace("+", "\\+")}`) }).click();
      await page.waitForTimeout(1200);
      await expect(page.getByText("How do you want to add fuel?")).toHaveCount(0);
      await expect(openDialog(page)).toBeVisible();
      await expectGoodLook(page, ti, `add-${choice.toLowerCase().replace(/\W+/g, "-")}`);
      await closeTop(page);
      await expect(page.locator("[data-sonner-toast]").filter({ hasText: /saved|posted|added/i })).toHaveCount(0);
    });
  }

  test("20. A fill's ⋯ → View details opens the fill details", async ({ page }, ti) => {
    await openFuel(page, "logs");
    await openFillMenu(page);
    await pickMenu(page, /^View details$/i);
    await expect(openDialog(page)).toBeVisible();
    await expectGoodLook(page, ti, "fill-details");
    await closeTop(page);
  });

  test("21. Full Tanks tab loads", async ({ page }, ti) => {
    await openFuel(page, "logs");
    await press(page, /^Full Tanks/, "tab");
    await expect(page.getByRole("tab", { name: /^Full Tanks/ }).first()).toHaveAttribute("aria-selected", "true");
    await expect(page.getByText(/Couldn't load/i)).toHaveCount(0);
    await expectGoodLook(page, ti, "full-tanks");
  });

  test("22. Awaiting statement tab shows what is waiting", async ({ page }, ti) => {
    await openFuel(page, "logs");
    await press(page, /^Awaiting statement/, "tab");
    await expect(page.getByText(/waiting/i).filter({ visible: true }).first()).toBeVisible();
    await expectGoodLook(page, ti, "awaiting");
  });
});

test.describe("Fuel Integrity", () => {
  test("23. Fuel Integrity shows flags with Open / Resolved / All filters", async ({ page }, ti) => {
    await openFuel(page, "integrity");
    if (isPhone(page)) await press(page, /^Filters/);
    for (const n of [/^Open/, /^Resolved/, /^All/]) {
      await expect((isPhone(page) ? openDialog(page) : page).getByRole("button", { name: n }).filter({ visible: true }).first()).toBeVisible();
    }
    await expectGoodLook(page, ti, "integrity");
  });

  test("24. A flag opens with Accept, Escalate and Edit fill (nothing pressed)", async ({ page }, ti) => {
    await openFuel(page, "integrity");
    await press(page, /J\$[\d,.]+ (.+ )?Open$/i);
    await expect(openDialog(page).getByRole("button", { name: /^Accept/ })).toBeVisible();
    await expect(openDialog(page).getByRole("button", { name: /^Escalate/ })).toBeVisible();
    await expect(openDialog(page).getByRole("button", { name: /Edit fill/ })).toBeVisible();
    await expectGoodLook(page, ti, "flag");
    await closeTop(page);
  });

  test("25. A legend card explains the flag; Hide legend hides the cards", async ({ page }, ti) => {
    await openFuel(page, "integrity");
    if (isPhone(page)) await press(page, /^Fuel Integrity/);
    await press(page, /^Integrity/);
    await expect(title(page, /Integrity \/ exception/)).toBeVisible();
    await expectGoodLook(page, ti, "legend");
    await closeTop(page);
    if (isPhone(page)) return; // the cards live behind the page's name there
    await press(page, "Hide legend");
    await expect(page.getByRole("button", { name: /^Integrity/ })).toHaveCount(0);
  });

  test("26. Selecting a flag shows the bulk bar; unselecting clears it", async ({ page }, ti) => {
    await openFuel(page, "integrity");
    if (isPhone(page)) await press(page, "Select");
    const box = page.getByRole("button", { name: /^Select 4|^Select [A-Z0-9]/ }).or(page.getByRole("checkbox", { name: /^Select / })).filter({ visible: true }).first();
    await box.click();
    await page.waitForTimeout(700);
    await expect(page.getByText(/1 selected|selected/i).filter({ visible: true }).first()).toBeVisible();
    await expectGoodLook(page, ti, "flag-selected");
    await box.click();
  });

  test("27. Stop to stop tab loads", async ({ page }, ti) => {
    await openFuel(page, "integrity");
    await press(page, "Stop to stop", "tab");
    await expect(page.getByRole("tab", { name: "Stop to stop" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByText(/Couldn't load/i)).toHaveCount(0);
    await expectGoodLook(page, ti, "stop-to-stop");
  });
});

test.describe("Configuration", () => {
  test("28. Configuration opens on Rules with New Policy", async ({ page }, ti) => {
    await openFuel(page, "config");
    await expect(page.getByRole("tab", { name: "Rules" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("button", { name: "New Policy" })).toBeVisible();
    // Second approval was removed (26 Dec 2026), box on the computer and tab on the phone.
    await expect(page.getByText(/Second approval|Threshold \(JMD\)/)).toHaveCount(0);
    await expect(page.getByRole("tab", { name: "Approval" })).toHaveCount(0);
    await expectGoodLook(page, ti, "rules");
  });

  test("29. New Policy opens with Policy Name and coverage rules; Cancel saves nothing", async ({ page }, ti) => {
    await openFuel(page, "config");
    await press(page, "New Policy");
    await expect(title(page, /Create New Policy/)).toBeVisible();
    await expect(openDialog(page).getByText("Policy Name").first()).toBeVisible();
    await expectGoodLook(page, ti, "new-policy");
    await closeTop(page);
    await expect(page.getByText("Create New Policy")).toHaveCount(0);
  });

  test("30. Schedule tab loads", async ({ page }, ti) => {
    await openFuel(page, "config");
    await press(page, "Schedule", "tab");
    await expect(page.getByRole("tab", { name: "Schedule" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByText(/Couldn't load/i)).toHaveCount(0);
    await expectGoodLook(page, ti, "schedule");
  });

  test("31. Tolls tab shows what happens when a dispute doesn't work out", async ({ page }, ti) => {
    await openFuel(page, "config");
    await press(page, "Tolls", "tab");
    await expect(page.getByText(/When a dispute doesn't work out/).first()).toBeVisible();
    await expectGoodLook(page, ti, "tolls");
  });
});

test.describe("Coming back", () => {
  test("32. Reloading a Fuel page keeps you on it", async ({ page }) => {
    await openFuel(page, "integrity");
    await page.reload();
    await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
    await expect(page).toHaveURL(/\/fuel-integrity/);
    await expect(page.getByRole("heading", { name: /^Fuel Integrity$/ }).first()).toBeVisible();
  });

  test("33. Offline: the page says so instead of going blank", async ({ page, context }) => {
    await openFuel(page, "logs");
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await expectNoSignalSign(page);
    await expect(page.getByRole("heading", { name: /^Transaction Logs$/ }).first()).toBeVisible();
    await context.setOffline(false);
  });
});

/** 21 Dec: gas card fills come only from Roam's card statement — Fleet can't type one. */
test.describe("No typed gas card fills", () => {
  const paidByChoices = async (page: Page, trigger: import("@playwright/test").Locator) => {
    await trigger.click();
    await page.waitForTimeout(500);
    const opts = (await page.getByRole("option").filter({ visible: true }).allInnerTexts()).join(" | ");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    return opts;
  };
  const openChoice = async (page: Page, choice: RegExp) => {
    await openFuel(page, "logs");
    await press(page, "Add fuel");
    await openDialog(page).getByRole("button", { name: choice }).click();
    await page.waitForTimeout(1200);
  };

  test("34. Known fill: Paid By has no Gas Card and starts on RideShare Cash", async ({ page }, ti) => {
    await openChoice(page, /^Known fill/);
    const d = openDialog(page);
    const trigger = d.getByRole("combobox").filter({ hasText: /RideShare Cash/ }).first();
    await expect(trigger).toBeVisible();
    await expect(d.getByText(/Gas Card Known fill logs odometer only/)).toHaveCount(0);
    await expect(d.getByLabel(/Cash Amount/)).toBeVisible();
    const opts = await paidByChoices(page, trigger);
    expect(opts).toMatch(/Driver Cash/);
    expect(opts).toMatch(/Company paid/);
    expect(opts).not.toMatch(/Gas Card/);
    await expectGoodLook(page, ti, "known-fill-no-gas-card");
    await closeTop(page);
  });

  test("35. Known fill → Bulk Entry: Paid By has no Gas Card", async ({ page }) => {
    await openChoice(page, /^Known fill/);
    await press(page, /^Bulk Entry$/, "tab");
    const trigger = openDialog(page).getByRole("combobox").filter({ hasText: /RideShare Cash/ }).first();
    await expect(trigger).toBeVisible();
    const opts = await paidByChoices(page, trigger);
    expect(opts).toMatch(/Driver Cash/);
    expect(opts).not.toMatch(/Gas Card/);
    await closeTop(page);
  });

  test("36. Driver claim: Paid By has no Gas Card", async ({ page }) => {
    await openChoice(page, /^Driver claim/);
    const trigger = openDialog(page).getByRole("combobox").filter({ hasText: /Driver Cash/ }).first();
    await expect(trigger).toBeVisible();
    const opts = await paidByChoices(page, trigger);
    expect(opts).toMatch(/RideShare Cash/);
    expect(opts).not.toMatch(/Gas Card/);
    await closeTop(page);
  });

  test("37. Editing a cash fill typed in Fleet: Paid By has no Gas Card", async ({ page }) => {
    test.skip(isPhone(page), "Edit Log is checked on desktop");
    await openFuel(page, "logs");
    const menus = page.getByRole("button", { name: /^Row actions/ }).filter({ visible: true });
    // Early in a week there may be no fills yet: step back up to 3 weeks to find some.
    for (let back = 0; back < 3; back++) {
      if (await menus.first().waitFor({ timeout: 8_000 }).then(() => true, () => false)) break;
      await press(page, "Previous period");
      await page.waitForTimeout(1500);
    }
    const n = Math.min(await menus.count(), 12);
    let opened = false;
    for (let i = 0; i < n && !opened; i++) {
      await menus.nth(i).click();
      await page.waitForTimeout(500);
      const edit = page.getByRole("menuitem", { name: /^Edit Log$/ }).filter({ visible: true }).first();
      if ((await edit.count()) && !(await edit.getAttribute("data-disabled").then((v) => v !== null))) {
        await edit.click();
        await page.waitForTimeout(1200);
        opened = await openDialog(page).getByText(/^Edit known fill$/).isVisible().catch(() => false);
        if (opened && (await openDialog(page).getByRole("combobox").filter({ hasText: /Gas Card/ }).count())) {
          await closeTop(page); // an older gas card fill — not this check
          opened = false;
        }
      } else {
        await page.keyboard.press("Escape");
        await page.waitForTimeout(300);
      }
    }
    test.skip(!opened, "No editable cash fill typed in Fleet this week in the fake data");
    const trigger = openDialog(page)
      .getByRole("combobox")
      .filter({ hasText: /Driver Cash|RideShare Cash|Company paid/ })
      .first();
    const opts = await paidByChoices(page, trigger);
    expect(opts).not.toMatch(/Gas Card/);
    await closeTop(page);
  });
});
