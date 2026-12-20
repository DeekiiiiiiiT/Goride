/** @vitest-environment jsdom */
import React, { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VehicleCatalogEditDialog, emptyForm, type FormState } from "./VehicleCatalogEditDialog";
import { VehicleCatalogImportDialog } from "./VehicleCatalogImportDialog";
import { VehicleCatalogTable } from "./VehicleCatalogTable";
import type { VehicleCatalogRecord } from "../../../types/vehicleCatalog";

afterEach(cleanup);

function setViewport(phone: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: phone,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

function Harness({ editing = "car-1", error = null, onSave = () => {}, onOpenChange = () => {}, initial }: {
  editing?: string | null;
  error?: string | null;
  onSave?: () => void;
  onOpenChange?: (o: boolean) => void;
  initial?: Partial<FormState>;
}) {
  const [form, setForm] = useState<FormState>({ ...emptyForm(), model: "Roomy", production_start_year: "2016", production_end_year: "2020", ...initial });
  return (
    <VehicleCatalogEditDialog
      open
      onOpenChange={onOpenChange}
      editingId={editing}
      form={form}
      setForm={setForm}
      update={(key) => (value) => setForm((f) => ({ ...f, [key]: value }))}
      saving={false}
      error={error}
      onSave={onSave}
    />
  );
}

describe("Edit details (desktop)", () => {
  it("shows the five sections, plain labels, and keeps Save off until something changes", () => {
    setViewport(false);
    const onSave = vi.fn();
    render(<Harness onSave={onSave} />);
    expect(screen.getByText("Edit details")).toBeTruthy();
    for (const s of ["car", "years", "body", "engine", "wheels"]) expect(screen.getByTestId(`edit-section-${s}`)).toBeTruthy();
    expect(screen.queryByTestId("edit-section-bike")).toBeNull();
    expect(screen.getByText("Frame code")).toBeTruthy();
    expect(screen.getByText("Trim code")).toBeTruthy();
    expect(screen.getByText("No changes yet")).toBeTruthy();
    const save = screen.getByTestId("edit-save") as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Trim", { selector: "input" }), { target: { value: "Custom G" } });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("body and size uses the plain weight words with units inside", () => {
    setViewport(false);
    render(<Harness />);
    fireEvent.click(screen.getByTestId("edit-section-body"));
    for (const w of ["Empty weight", "Full weight", "Most it carries", "Most it tows", "Seats"]) expect(screen.getByText(w)).toBeTruthy();
    fireEvent.click(screen.getByTestId("edit-section-engine"));
    expect(screen.getByText("Distance on a full tank")).toBeTruthy();
  });

  it("years: last year before first shows a coral line; Still being made clears the end", () => {
    setViewport(false);
    render(<Harness />);
    fireEvent.click(screen.getByTestId("edit-section-years"));
    fireEvent.change(screen.getByTestId("edit-end-year"), { target: { value: "2014" } });
    expect(screen.getByTestId("edit-end-year-error").textContent).toBe("Can't be before 2016.");
    fireEvent.click(screen.getByTestId("edit-still-made"));
    expect(screen.queryByTestId("edit-end-year-error")).toBeNull();
    expect((screen.getByTestId("edit-end-year") as HTMLSelectElement).disabled).toBe(true);
  });

  it("motorbike adds its own section; the error prop shows above the buttons; Escape closes", () => {
    setViewport(false);
    const onOpenChange = vi.fn();
    render(<Harness error="Couldn't save. Nothing was changed." onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByTestId("edit-type-motorcycle"));
    expect(screen.getByTestId("edit-section-bike")).toBeTruthy();
    expect(screen.getByTestId("edit-error").textContent).toContain("Couldn't save");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("add mode says Add a car and Create, and is never blocked by 'No changes'", () => {
    setViewport(false);
    render(<Harness editing={null} />);
    expect(screen.getByText("Add a car")).toBeTruthy();
    const save = screen.getByTestId("edit-save") as HTMLButtonElement;
    expect(save.textContent).toContain("Create");
    expect(save.disabled).toBe(false);
  });
});

describe("Edit details (phone)", () => {
  it("opens on the sections list with summaries; a section is its own page with Done", () => {
    setViewport(true);
    render(<Harness initial={{ chassis_code: "M900A" }} />);
    expect(screen.getByTestId("edit-section-car").textContent).toContain("M900A");
    fireEvent.click(screen.getByTestId("edit-section-years"));
    expect(screen.getByTestId("edit-done")).toBeTruthy();
    fireEvent.click(screen.getByTestId("edit-done"));
    expect(screen.getByTestId("edit-save")).toBeTruthy();
  });
});

const car = (id: string, extra: Partial<VehicleCatalogRecord> = {}) =>
  ({ id, make: "Toyota", model: "Passo", production_start_year: 2016, production_end_year: null, ...extra }) as VehicleCatalogRecord;

describe("Import and tools list", () => {
  it("shows Retired for a retired row and Active otherwise", () => {
    render(
      <VehicleCatalogTable
        items={[car("a"), car("b", { status: "retired" } as Partial<VehicleCatalogRecord>)]}
        onView={() => {}}
        onEdit={() => {}}
        onDelete={() => {}}
      />,
    );
    expect(screen.getAllByText("Retired").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Active").length).toBeGreaterThan(0);
  });
});

describe("Import dialog", () => {
  it("check it: counts and Import N; done: tiles and Undo", () => {
    const { rerender } = render(
      <VehicleCatalogImportDialog
        open
        importStep="preview"
        importPreview={[
          { rowIndex: 2, payload: {} },
          { rowIndex: 3, payload: null, parseError: "no first year" },
        ] as never}
        unknownHeaders={[]}
        importProgress={null}
        importOutcome={null}
        onOpenChange={() => {}}
        onClose={() => {}}
        onRunImport={() => {}}
        importClasses={new Map([[2, { kind: "new" }]]) as never}
        fileName="cars.csv"
      />,
    );
    expect(screen.getByText("cars.csv")).toBeTruthy();
    expect(screen.getByTestId("import-run").textContent).toBe("Import 1");
    expect(screen.getByText("Line 3: no first year")).toBeTruthy();
    rerender(
      <VehicleCatalogImportDialog
        open
        importStep="result"
        importPreview={null}
        unknownHeaders={[]}
        importProgress={null}
        importOutcome={{ imported: 1, updated: 0, failed: 1, errors: ["Row 4: failed"], schemaWarnings: ["run the reload"] }}
        onOpenChange={() => {}}
        onClose={() => {}}
        onRunImport={() => {}}
        onUndoBatch={() => {}}
      />,
    );
    expect(screen.getByTestId("import-result-partial")).toBeTruthy();
    expect(screen.getByTestId("import-undo")).toBeTruthy();
    expect(screen.getByTestId("import-columns-not-stored")).toBeTruthy();
  });
});
