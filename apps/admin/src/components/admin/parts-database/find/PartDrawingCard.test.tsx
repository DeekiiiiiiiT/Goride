/**
 * @vitest-environment jsdom
 *
 * The part page's catalogue drawing: shown when kept, label chip, step through several, large view,
 * the area icon when there is none, and a Try again when it can't load.
 */
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const api = vi.hoisted(() => ({ listPartDrawings: vi.fn(), fetchPartDrawingUrl: vi.fn() }));
vi.mock("../../part-pictures/partPicturesApi", () => api);

import { PartDrawingCard } from "./PartDrawingCard";

// jsdom has no blob URLs.
URL.revokeObjectURL = vi.fn();

const world = { from: "#f43f5e", to: "#f97316", icon: "car_repair" };
function show(partIds = ["p1", "p2"]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <PartDrawingCard partIds={partIds} world={world} areaName="Brakes" />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("PartDrawingCard", () => {
  it("shows the kept drawing with its callout, and opens it large", async () => {
    api.listPartDrawings.mockResolvedValue({ items: [{ id: "d1", kind: "part", label: "04465", contentType: "image/png" }] });
    api.fetchPartDrawingUrl.mockResolvedValue("blob:d1");
    show();
    const img = await screen.findByRole("img", { name: /catalogue drawing, part 04465/i });
    expect(img.getAttribute("src")).toBe("blob:d1");
    expect(screen.getByText(/on the drawing: 04465/i)).toBeTruthy();
    expect(api.listPartDrawings).toHaveBeenCalledWith(["p1", "p2"]);
    fireEvent.click(screen.getByRole("button", { name: /open the drawing large/i }));
    expect(await screen.findByTestId("fp-drawing-large")).toBeTruthy();
  });

  it("steps through several drawings", async () => {
    api.listPartDrawings.mockResolvedValue({ items: [
      { id: "d1", kind: "part", label: "04465", contentType: "image/png" },
      { id: "d2", kind: "page", label: null, contentType: "image/png" },
    ] });
    api.fetchPartDrawingUrl.mockImplementation(async (d: { id: string }) => `blob:${d.id}`);
    show();
    await screen.findByText("1 of 2");
    fireEvent.click(screen.getByRole("button", { name: /next drawing/i }));
    await screen.findByText("2 of 2");
    await waitFor(() => expect(api.fetchPartDrawingUrl).toHaveBeenCalledWith(expect.objectContaining({ id: "d2" })));
  });

  it("no drawing kept → the area icon and name, no error", async () => {
    api.listPartDrawings.mockResolvedValue({ items: [] });
    show();
    await screen.findByText("Brakes");
    expect(screen.queryByTestId("fp-drawing-image")).toBeNull();
    expect(screen.queryByTestId("fp-drawing-error")).toBeNull();
  });

  it("can't load → Try again", async () => {
    api.listPartDrawings.mockRejectedValueOnce(new Error("down")).mockResolvedValue({ items: [] });
    show();
    fireEvent.click(await screen.findByRole("button", { name: /try again/i }));
    await waitFor(() => expect(screen.queryByTestId("fp-drawing-error")).toBeNull());
  });
});
