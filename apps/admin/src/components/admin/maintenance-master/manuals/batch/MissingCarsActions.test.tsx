/**
 * BU-ENG-61 — the button on a Ready row whose 型式 table prints codes the catalogue lacks.
 *
 * The one click exists only when the book proves every fact each missing car needs; while it works it spins, says
 * "Adding…" and cannot be pressed again. Without those facts the same button opens the catalogue's Add vehicle form
 * filled from the book's own row (never a pop-up), exactly like the Not-in-catalogue row's button.
 *
 * Rendered to static markup: the component is plain buttons, and admin has `react-dom` but no DOM test library.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MissingCarsActions } from "./MissingCarsActions";

const noop = () => undefined;

const html = (props: { canAddNow: boolean; busy: boolean }) =>
  renderToStaticMarkup(
    <MissingCarsActions label="Add the missing cars (AXAH52)" {...props} onAddNow={noop} onOpenForm={noop} />,
  );

describe("the Ready row's missing-cars button (BU-ENG-61)", () => {
  it("one click adds the printed cars the catalogue lacks", () => {
    const markup = html({ canAddNow: true, busy: false });
    expect(markup).toContain("Add the missing cars (AXAH52)");
    expect(markup).toContain("mm-batch-add-missing-cars");
    // A real button, never a pop-up: no alert/confirm anywhere in it.
    expect(markup).toContain("<button");
    expect(markup).not.toContain("window.confirm");
  });

  it("opens the filled form when the book leaves a fact missing", () => {
    const markup = html({ canAddNow: false, busy: false });
    expect(markup).toContain("Add the missing cars (AXAH52)");
    expect(markup).toContain("mm-batch-add-missing-cars-form");
  });

  it("says Adding…, spins and is disabled while it works", () => {
    const markup = html({ canAddNow: true, busy: true });
    expect(markup).toContain("Adding…");
    expect(markup).toContain("animate-spin");
    expect(markup).toContain('disabled=""');
    expect(markup).toContain('aria-busy="true"');
  });
});
