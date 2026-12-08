/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Job, JobsPayload } from "./jobsApi";

vi.mock("./jobsApi", async (importOriginal) => {
  const real = await importOriginal<typeof import("./jobsApi")>();
  return { ...real, mergeJobInto: vi.fn(), undoJobMerge: vi.fn() };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import { toast } from "sonner";
import * as api from "./jobsApi";
import { CompareDialog } from "./CompareDialog";

const job = (id: string, name: string, extra: Partial<Job> = {}): Job => ({
  id, code: id, opCode: null, name, description: "d", iconKey: "filter", isPart: true, defaultAction: "replace",
  homeGroupId: "fil", status: "active", used: false, alsoDo: [], suggestedBy: [], items: [], ...extra,
});

const data: JobsPayload = {
  groups: [{ id: "fil", code: "sys_filters", name: "Filters", iconKey: "filter" }],
  sectionGroups: [],
  jobs: [job("ace", "Air cleaner element"), job("eaf", "Engine Air Filter", { alsoCalled: ["air cleaner"] }), job("svc", "Fluids", { isPart: false })],
  supplies: [],
  units: [],
  lookAlikes: [{ aId: "ace", bId: "eaf" }],
};

afterEach(cleanup);

describe("CompareDialog merge", () => {
  it("keeps the chosen job and merges the other into it", async () => {
    vi.mocked(api.mergeJobInto).mockResolvedValue({ mergeId: "m1", moved: 12, skipped: 0 });
    const onChanged = vi.fn();
    render(<CompareDialog token="t" data={data} canWrite onClose={() => {}} onRetire={() => {}} onChanged={onChanged} />);
    expect(screen.getByText("air cleaner")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: /Same job — keep this one/ })[1]);
    expect(screen.getByRole("alertdialog", { name: "Keep Engine Air Filter?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Merge into Engine Air Filter/ }));
    await waitFor(() => expect(api.mergeJobInto).toHaveBeenCalledWith("t", "ace", "eaf"));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it("says so when the old name could not be kept as another name", async () => {
    vi.mocked(api.mergeJobInto).mockResolvedValue({ mergeId: "m2", moved: 3, skipped: 0, aliasAdded: false });
    render(<CompareDialog token="t" data={data} canWrite onClose={() => {}} onRetire={() => {}} onChanged={() => {}} />);
    fireEvent.click(screen.getAllByRole("button", { name: /Same job — keep this one/ })[1]);
    fireEvent.click(screen.getByRole("button", { name: /Merge into Engine Air Filter/ }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    const [title, opts] = vi.mocked(toast.success).mock.calls.at(-1)!;
    expect(title).toBe("Air cleaner element is merged into Engine Air Filter");
    expect(String((opts as { description?: string }).description)).toContain("already used by another job");
  });

  it("does not offer a merge between a part and a service", () => {
    const mixed = { ...data, lookAlikes: [{ aId: "ace", bId: "svc" }] };
    render(<CompareDialog token="t" data={mixed} canWrite onClose={() => {}} onRetire={() => {}} onChanged={() => {}} />);
    for (const b of screen.getAllByRole("button", { name: /Same job — keep this one/ })) expect((b as HTMLButtonElement).disabled).toBe(true);
  });
});
