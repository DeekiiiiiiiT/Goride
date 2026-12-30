/** @vitest-environment jsdom */
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ask = vi.hoisted(() => vi.fn());
vi.mock("../../../../services/api", () => ({
  api: new Proxy({} as Record<string, unknown>, { get: (_t, name) => (name === "requestFindPart" ? ask : async () => ({ items: [] })) }),
}));

import { EverydayFindPartsFlow } from "./EverydayFindPartsFlow";

const button = () => screen.getByRole("button", { name: /Ask Roam to find it/ });

describe("Ask for a part", () => {
  beforeEach(() => {
    ask.mockReset();
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <EverydayFindPartsFlow cars={[{ vehicleId: "v1", make: "Toyota", model: "Roomy", year: 2020, licensePlate: "TEST1" }] as never} capture={{ step: "request" } as never} />
      </QueryClientProvider>,
    );
  });
  afterEach(cleanup);

  it("a refused request says so on the screen, and a second try can go through", async () => {
    ask.mockRejectedValueOnce(new Error("Forbidden")).mockResolvedValueOnce({ ok: true });
    fireEvent.click(button());
    expect((await screen.findByRole("alert")).textContent).toContain("We couldn't send your request");
    expect(screen.queryByText("Forbidden")).toBeNull();
    fireEvent.click(button());
    expect(await screen.findByText("Request sent")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("with no signal it fails at once instead of staying on Sending", async () => {
    onlineManager.setOnline(false);
    try {
      ask.mockRejectedValueOnce(new Error("Failed to fetch"));
      fireEvent.click(button());
      expect((await screen.findByRole("alert")).textContent).toContain("Try again");
    } finally {
      onlineManager.setOnline(true);
    }
  });
});
