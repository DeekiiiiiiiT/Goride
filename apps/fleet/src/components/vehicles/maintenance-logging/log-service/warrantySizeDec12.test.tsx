/**
 * @vitest-environment jsdom
 */
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  claimFrom,
  claimedText,
  replacementText,
  warrantyState,
  warrantyStatusText,
} from "./warrantyPeriod";
import { PartPickLines } from "./PartPickLines";
import { JobWarrantyLines } from "./JobWarrantyLines";
import { lastFittedFrom, pickLastFitted } from "./LastFittedNotice";
import { WarrantyDialog } from "./WarrantyDialog";
import { WarrantyClaimDialog } from "./WarrantyClaimDialog";

describe("warranty status", () => {
  const w = { months: 6, until: "2026-09-10" };
  it("active until the end date itself, then ended", () => {
    expect(warrantyState(w, "2026-09-10")).toBe("active");
    expect(warrantyState(w, "2026-09-11")).toBe("ended");
    expect(warrantyState({ months: 6, until: null }, "2026-09-11")).toBe("unknown");
    expect(warrantyStatusText(w, "2026-12-12")).toBe("Warranty ended 10 Sep 2026 (6 months)");
    expect(warrantyStatusText(w, "2026-06-01")).toBe("Under warranty until 10 Sep 2026 (6 months)");
  });

  it("claim text", () => {
    const c = claimFrom({ claimId: "c1", claimedOn: "2026-12-12", outcome: "replaced_free", originalDate: "2026-03-10" })!;
    expect(claimedText(c)).toBe("Warranty claimed 12 Dec 2026 · Replaced free");
    expect(replacementText(c)).toBe("Warranty replacement for the one fitted 10 Mar 2026");
    expect(claimFrom(null)).toBeNull();
    expect(claimFrom({ outcome: "x" })).toBeNull();
  });

  it("history lines: ended in grey, claim shown", () => {
    render(
      <JobWarrantyLines
        values={{ warranty_months: 6, warranty_until: "2026-09-10", warranty_from: "Amigo Auto Parts", warranty_terms: "claim within 7 days" }}
        today="2026-12-12"
        claim={claimFrom({ claimId: "c1", claimedOn: "2026-08-01", outcome: "waiting" })}
      />,
    );
    expect(screen.getByTestId("warranty-ended").textContent).toContain("Warranty ended 10 Sep 2026");
    expect(screen.getByTestId("warranty-extras").textContent).toBe("From Amigo Auto Parts · claim within 7 days");
    expect(screen.getByTestId("warranty-claimed").textContent).toContain("Waiting on the shop");
  });
});

describe("different size label (history + review)", () => {
  it("shows both sizes and the reason", () => {
    render(
      <PartPickLines
        pick={{
          source: "added",
          name: "Tropical SE-N55 70B24L EFB",
          brand: "",
          number: "",
          key: null,
          notListedFor: "Not what Toyota lists (Battery size: M-42 · EFB).",
          sizeReason: "not_available",
        }}
      />,
    );
    expect(screen.getByTestId("chip-different-size")).toBeTruthy();
    expect(screen.getByTestId("part-pick-different-size").textContent).toContain("Toyota lists M-42 · EFB (B20 case) — fitted B24 case · EFB (bigger)");
    expect(screen.getByTestId("part-pick-size-reason").textContent).toBe("Why: Right size not available");
    expect(screen.queryByTestId("part-pick-not-listed")).toBeNull();
  });

  it("a part with no size on file keeps the grey line", () => {
    render(
      <PartPickLines
        pick={{ source: "added", name: "QTS-10009 Ceramic", brand: "", number: "", key: null, notListedFor: "Not on the parts list for this car." }}
      />,
    );
    expect(screen.queryByTestId("chip-different-size")).toBeNull();
    expect(screen.getByTestId("part-pick-not-listed")).toBeTruthy();
  });
});

describe("last fitted (Log service)", () => {
  const row = (id: string, date: string, positions: string[]) =>
    lastFittedFrom({ line_id: id, performed_at_date: date, positions, provider: "TyreMac", brand: "Yeada", values_json: {} })!;

  it("a tyre job looks at the same wheel only", () => {
    const rows = [row("a", "2026-12-01", ["RR"]), row("b", "2026-01-10", ["LR"])];
    expect(pickLastFitted(rows, ["LR"])?.lineId).toBe("b");
    expect(pickLastFitted(rows, ["LF"])).toBeNull();
    expect(pickLastFitted(rows, [])?.lineId).toBe("a");
  });
});

describe("warranty dialogs (Service history)", () => {
  it("edit: shop + rules, and Remove", () => {
    const onSave = vi.fn();
    const onRemove = vi.fn();
    render(
      <WarrantyDialog
        open
        partName="battery"
        serviceDate="2026-12-09"
        initial={{ months: 12, until: "2027-12-09" }}
        extras={{ from: "Tropical Battery", terms: null }}
        onCancel={vi.fn()}
        onSave={onSave}
        onRemove={onRemove}
      />,
    );
    expect((screen.getByTestId("warranty-from") as HTMLInputElement).value).toBe("Tropical Battery");
    fireEvent.change(screen.getByTestId("warranty-terms"), { target: { value: "claim within 7 days" } });
    fireEvent.click(screen.getByTestId("warranty-choice-18"));
    fireEvent.click(screen.getByTestId("warranty-save"));
    expect(onSave).toHaveBeenCalledWith({ months: 18, until: "2028-06-09" }, { from: "Tropical Battery", terms: "claim within 7 days" });
    fireEvent.click(screen.getByTestId("warranty-remove"));
    expect(onRemove).toHaveBeenCalled();
  });

  it("claim: needs what happened", () => {
    const onSave = vi.fn();
    render(<WarrantyClaimDialog open partName="battery" initial={null} onCancel={vi.fn()} onSave={onSave} />);
    expect((screen.getByTestId("claim-save") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByTestId("claim-outcome-replaced_free"));
    fireEvent.change(screen.getByTestId("claim-date"), { target: { value: "2026-12-12" } });
    fireEvent.click(screen.getByTestId("claim-save"));
    expect(onSave).toHaveBeenCalledWith({ outcome: "replaced_free", claimedOn: "2026-12-12", note: null });
  });
});
