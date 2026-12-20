import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { VehiclesAddCarFlow } from "./VehiclesAddCarFlow";
import type { CatalogMakerSummary } from "../vehiclesCatalogApi";

const makers = Array.from({ length: 30 }, (_, i) => ({ make: `Maker${i}`, logo_storage_path: null })) as unknown as CatalogMakerSummary[];
const base = {
  makers,
  items: [],
  logoByMake: new Map<string, string | null>(),
  sisters: [],
  onBack: () => {},
  onOpenCar: () => {},
  onSubmit: async () => {},
};

describe("Add a car", () => {
  it("starts on the maker step: 24 makers + Show all, Another maker, no hidden save text", () => {
    const html = renderToStaticMarkup(<VehiclesAddCarFlow {...base} />);
    expect(html).toContain("Which maker?");
    expect(html.match(/data-testid="add-maker-tile"/g)?.length).toBe(24);
    expect(html).toContain("Show all 30 makers");
    expect(html).toContain("Another maker");
    expect(html).toContain("Step 1 of 6");
    expect(html).not.toContain("Save to 0 cars");
  });

  it("with a preset maker + model opens Years empty (no Roomy values) and Next is off", () => {
    const html = renderToStaticMarkup(<VehiclesAddCarFlow {...base} presetMake="Toyota" presetModel="Roomy" />);
    expect(html).toContain("Which years?");
    expect(html).not.toContain('value="2016"');
    expect(html).not.toContain("M900A");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*data-testid="add-next"/);
  });
});
