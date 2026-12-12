/**
 * @vitest-environment jsdom
 */
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

const lastFittedForJob = vi.fn();
vi.mock("../../../../services/api", () => ({ api: { lastFittedForJob: (...a: unknown[]) => lastFittedForJob(...a) } }));

import { LastFittedNotice } from "./LastFittedNotice";

const OLD = "92f0de12-7974-4cb5-a2dc-20b72d95f703";
const battery = {
  line_id: OLD,
  performed_at_date: "2026-03-10",
  provider: "Amigo Auto Parts",
  positions: [],
  values_json: { warranty_months: 6, warranty_until: "2026-09-10" },
};

const props = (date: string, onChange: (c: unknown, o: unknown) => void) => ({
  vehicleId: "v1",
  categoryId: "34615e73-0000-4000-8000-000000000000",
  jobName: "Battery",
  date,
  positions: [],
  excludeWorkOrderId: null,
  check: "claim" as const,
  claimOf: OLD,
  onChange,
});

afterEach(() => lastFittedForJob.mockReset());

describe("Log service warranty answer (review fix)", () => {
  it("kept while the old part is still under warranty on the date", async () => {
    lastFittedForJob.mockResolvedValue({ items: [battery] });
    const onChange = vi.fn();
    render(<LastFittedNotice {...props("2026-08-01", onChange)} />);
    expect(await screen.findByTestId("last-fitted-warranty")).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("dropped when the date moves past the warranty, so no claim is saved", async () => {
    lastFittedForJob.mockResolvedValue({ items: [battery] });
    const onChange = vi.fn();
    render(<LastFittedNotice {...props("2026-12-12", onChange)} />);
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(null, null));
    expect(screen.queryByTestId("last-fitted-warranty")).toBeNull();
  });

  it("kept when the lookup fails", async () => {
    lastFittedForJob.mockRejectedValue(new Error("offline"));
    const onChange = vi.fn();
    render(<LastFittedNotice {...props("2026-12-12", onChange)} />);
    await new Promise((r) => setTimeout(r, 400));
    expect(onChange).not.toHaveBeenCalled();
  });
});
