/**
 * BU-ENG-24 — the buttons on a "Not in catalogue" row.
 *
 * The one-click button exists only when the book proves every fact the car needs; while it works it spins, says
 * "Adding…" and cannot be pressed again. Without those facts the row offers only "Pick the car myself" (the pickers),
 * and the row's own line says which fact is missing (the plan's `sentence`, tested in quickAddCar.test.ts).
 *
 * Rendered to static markup: the component is plain buttons, and admin has `react-dom` but no DOM test library.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NotInCatalogueActions } from "./NotInCatalogueActions";

const noop = () => undefined;

const html = (props: { canAddNow: boolean; busy: boolean }) =>
  renderToStaticMarkup(<NotInCatalogueActions {...props} onAddNow={noop} onOpenForm={noop} />);

describe("the Not in catalogue row's buttons (BU-ENG-24)", () => {
  it("one click adds the car when the book proves it", () => {
    const markup = html({ canAddNow: true, busy: false });
    expect(markup).toContain("Add car to catalogue");
    expect(markup).toContain("mm-batch-add-car-now");
    expect(markup).not.toContain("Pick the car myself");
  });

  it("the same button opens the filled form when the book does not print every fact (BU-ENG-27)", () => {
    const markup = html({ canAddNow: false, busy: false });
    expect(markup).toContain("Add car to catalogue");
    expect(markup).toContain("mm-batch-add-car-form");
    expect(markup).not.toContain("Pick the car myself");
  });

  it("says Adding…, spins and is disabled while the car is being added", () => {
    const markup = html({ canAddNow: true, busy: true });
    expect(markup).toContain("Adding…");
    expect(markup).toContain("animate-spin");
    expect(markup).toContain('disabled=""');
    expect(markup).toContain('aria-busy="true"');
  });
});
