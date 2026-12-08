/**
 * @vitest-environment jsdom
 *
 * Jobs redesign done-test 2 (docs/jobs-section-full-review.md §5): home shows one tile per group with jobs,
 * a tile opens that group, the round Back steps up, and filter pills change the list.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Job, JobsPayload } from "./jobsApi";
import { JobsTab } from "./JobsTab";

vi.mock("./jobsApi", async (importOriginal) => {
  const real = await importOriginal<typeof import("./jobsApi")>();
  return { ...real, fetchJobs: vi.fn() };
});
import * as api from "./jobsApi";

const job = (id: string, name: string, homeGroupId: string, extra: Partial<Job> = {}): Job => ({
  id,
  code: id,
  opCode: null,
  name,
  description: "d",
  iconKey: "wrench",
  isPart: true,
  defaultAction: "replace",
  homeGroupId,
  status: "active",
  used: false,
  alsoDo: [],
  suggestedBy: [],
  items: [],
  ...extra,
});

const data: JobsPayload = {
  groups: [
    { id: "eng", code: "sys_engine", name: "Engine", iconKey: "gears" },
    { id: "fil", code: "sys_filters", name: "Filters", iconKey: "filter" },
    { id: "imp", code: "imp-car-specs", name: "Car specs", iconKey: "straighten" },
  ],
  sectionGroups: [
    {
      id: "g1",
      groupId: "eng",
      code: "ext",
      name: "External bolt-on",
      sortOrder: 10,
      sections: [{ id: "s1", sectionGroupId: "g1", groupId: "eng", code: "air", name: "Air Intake", description: "Air in", iconKey: "wind", sortOrder: 10, jobIds: ["tb"] }],
    },
  ],
  jobs: [
    job("tb", "Throttle Body Cleaning", "eng", { isPart: false, defaultAction: "clean" }),
    job("pcv", "PCV Valve", "eng", { description: "" }),
    job("af", "Engine Air Filter", "fil"),
  ],
  supplies: [],
  units: [],
  lookAlikes: [],
};

afterEach(cleanup);

describe("JobsTab home", () => {
  it("shows a tile per group with jobs, opens a group, and Back steps up", async () => {
    vi.mocked(api.fetchJobs).mockResolvedValue(data);
    let stepUp: (() => boolean) | null = null;
    render(<JobsTab token="t" canWrite registerBack={(fn) => (stepUp = fn)} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Open Engine" })).toBeTruthy());
    expect(screen.getByRole("button", { name: "Open Filters" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open Car specs" })).toBeNull();
    expect(screen.getByText("1 have no description")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Open Engine" }));
    expect(screen.getByRole("heading", { name: "Engine", level: 1 })).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: /^Not in a section/ }));
    expect(screen.getByText(/Not in a section yet · 1 job/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add to a section" })).toBeTruthy();

    expect(stepUp!()).toBe(true);
    await waitFor(() => expect(screen.getByRole("button", { name: "Open Filters" })).toBeTruthy());
    expect(stepUp!()).toBe(false);
  });

  it("search lists jobs with where they sit and an Edit button in each row", async () => {
    vi.mocked(api.fetchJobs).mockResolvedValue(data);
    render(<JobsTab token="t" canWrite />);
    await waitFor(() => expect(screen.getByPlaceholderText("Search jobs, codes…")).toBeTruthy());
    fireEvent.change(screen.getByPlaceholderText("Search jobs, codes…"), { target: { value: "throttle" } });
    expect(screen.getByText(/1 job match/)).toBeTruthy();
    expect(screen.getByText("Engine › Air Intake")).toBeTruthy();
    const row = screen.getByText("Throttle Body Cleaning").closest("li")!;
    expect(row.querySelector("button")?.textContent).toBe("Edit");
  });

  it("the No description pill shows only jobs without one", async () => {
    vi.mocked(api.fetchJobs).mockResolvedValue(data);
    render(<JobsTab token="t" canWrite />);
    await waitFor(() => expect(screen.getByRole("button", { name: "No description 1" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "No description 1" }));
    expect(screen.getByText("PCV Valve")).toBeTruthy();
    expect(screen.queryByText("Engine Air Filter")).toBeNull();
  });
});
