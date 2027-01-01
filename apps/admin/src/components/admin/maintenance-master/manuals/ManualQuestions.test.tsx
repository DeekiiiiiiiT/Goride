// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ getManualQuestions: vi.fn(), answerCarQuestion: vi.fn(), explainWording: vi.fn(), getAnswersGiven: vi.fn(), askWordingAgain: vi.fn() }));
vi.mock("./manualsApi", async (real) => ({ ...(await real<Record<string, unknown>>()), ...api }));
vi.mock("./PdfPagePreview", () => ({ PdfPagePreview: ({ page }: { page: number }) => <div>page {page} picture</div> }));
import { ManualQuestions, ManualQuestionsBanner } from "./ManualQuestions";

const yn = [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }];
const viscous = { key: "viscous_4wd", name: "Viscous 4WD", question: "Is the 4WD viscous?", answers: yn };
const line = { manual_id: "m1", manual_title: "Honda 2025", job: "Differential oil", remark: "REAL TIME AWD", interval_km: 60000, interval_months: null, evidence_page: 7 };
const full = {
  facts: [{ ...viscous, cars: [{ ids: ["c1", "c2"], name: "Honda Fit", detail: "GS6 · 4WD", lines: [line] }] }],
  wordings: [{ printed: "With snow package", job: "Winch grease", lines: 2, beside: null, manual_id: "m1", manual_title: "Honda 2025", evidence_page: 4 }],
  kinds: [viscous], count: 2, answered: true,
};
const given = {
  cars: [{ fact: "viscous_4wd", question: "Is the 4WD viscous?", ids: ["c8", "c9"], name: "Honda Vezel", detail: "RV4", value: "yes", label: "Yes" }],
  wordings: [{ key: "tow kit", printed: "Tow kit", meaning: "Every car", by_roam: true }],
};
const none = { facts: [], wordings: [], kinds: [viscous], count: 0, answered: false };
const show = (canAnswer = true) => render(<ManualQuestions token="t" canAnswer={canAnswer} onBack={() => {}} onChanged={changed} />);
const changed = vi.fn();
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => { api.getManualQuestions.mockResolvedValue(full); api.answerCarQuestion.mockResolvedValue({ cars: 2 }); api.explainWording.mockResolvedValue({ key: "snow package" }); api.askWordingAgain.mockResolvedValue({ printed: "With snow package" }); api.getAnswersGiven.mockResolvedValue(given); });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("manual questions", () => {
  it("answers every version of a car at once, says what it did, and can take it back", async () => {
    show();
    await screen.findByText("Is the 4WD viscous?");
    expect(screen.getByText("GS6 · 4WD · 2 versions")).toBeTruthy();
    api.getManualQuestions.mockResolvedValue({ ...full, facts: [], count: 1 });
    press("No");
    await screen.findByText("Honda Fit: No. 1 service line sorted.");
    expect(api.answerCarQuestion).toHaveBeenCalledWith("t", { cars: ["c1", "c2"], fact: "viscous_4wd", value: "no" });
    expect(changed).toHaveBeenCalledTimes(1);
    press("Undo");
    await screen.findByText("Answer taken back.");
    expect(api.answerCarQuestion).toHaveBeenLastCalledWith("t", { cars: ["c1", "c2"], fact: "viscous_4wd", value: null });
  });
  it("explains wording with a known fact, a new question, or as plain description", async () => {
    show();
    await screen.findByText("What does “With snow package” mean?");
    press("Every car"); press("Save");
    await waitFor(() => expect(api.explainWording).toHaveBeenLastCalledWith("t", { printed: "With snow package", about: "words" }));
    await screen.findByText(/is explained/);
    press("Undo");
    await waitFor(() => expect(api.askWordingAgain).toHaveBeenLastCalledWith("t", "snow package"));
    await screen.findByText("Answer taken back.");
    press("Only some cars");
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("What decides it?"), { target: { value: "+" } });
    fireEvent.change(screen.getByLabelText("Ask it as a yes or no question"), { target: { value: "Does it have the snow package?" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Yes" }).at(-1)!);
    press("Save");
    await waitFor(() => expect(api.explainWording).toHaveBeenLastCalledWith("t", { printed: "With snow package", about: "car", answers: ["yes"], new_question: "Does it have the snow package?" }));
  });
  it("shows the page over the screen", async () => {
    show();
    await screen.findByText("Is the 4WD viscous?");
    fireEvent.click(screen.getAllByRole("button", { name: /See the page/ })[0]);
    expect(screen.getByText("page 7 picture")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Close" }).at(-1)!);
    expect(screen.queryByText("page 7 picture")).toBeNull();
  });
  it("keeps the question when an answer is not saved", async () => {
    api.answerCarQuestion.mockRejectedValue(new Error("One of these cars is no longer in the catalogue"));
    show();
    await screen.findByText("Is the 4WD viscous?");
    press("Yes");
    expect((await screen.findByRole("alert")).textContent).toContain("no longer in the catalogue");
    expect(screen.getByText("Is the 4WD viscous?")).toBeTruthy();
  });
  it("offers another try when it cannot load, and says when nothing is left", async () => {
    api.getManualQuestions.mockRejectedValueOnce(new Error("offline"));
    show();
    await screen.findByRole("alert");
    api.getManualQuestions.mockResolvedValue(none);
    press("Try again");
    await screen.findByText("Nothing to answer");
  });
  it("lists the answers given, and asks any of them again", async () => {
    show();
    await screen.findByText("Is the 4WD viscous?");
    expect(api.getAnswersGiven).not.toHaveBeenCalled();
    press(/Answers given/);
    await screen.findByText("Is the 4WD viscous? Yes");
    expect(screen.getByText("Worked out by Roam")).toBeTruthy();
    press("Ask again: Honda Vezel");
    await screen.findByText("Honda Vezel is asked again.");
    expect(api.answerCarQuestion).toHaveBeenLastCalledWith("t", { cars: ["c8", "c9"], fact: "viscous_4wd", value: null });
    press("Ask again: “Tow kit”");
    await screen.findByText("“Tow kit” is asked again.");
    expect(api.askWordingAgain).toHaveBeenLastCalledWith("t", "tow kit");
    await waitFor(() => expect(api.getAnswersGiven).toHaveBeenCalledTimes(3));
  });
  it("finds an answer in a long list, and can load the list again", async () => {
    api.getAnswersGiven.mockRejectedValueOnce(new Error("offline"));
    show();
    await screen.findByText("Is the 4WD viscous?");
    press(/Answers given/);
    await screen.findByText("offline");
    api.getAnswersGiven.mockResolvedValue({ ...given, wordings: Array.from({ length: 9 }, (_, i) => ({ key: `k${i}`, printed: `Kit ${i}`, meaning: "Every car", by_roam: false })) });
    press("Try again");
    fireEvent.change(await screen.findByLabelText("Find an answer"), { target: { value: "kit 7" } });
    expect(screen.getAllByRole("button", { name: /^Ask again/ })).toHaveLength(1);
    fireEvent.change(screen.getByLabelText("Find an answer"), { target: { value: "zzz" } });
    expect(screen.getByText("Nothing matches.")).toBeTruthy();
  });
  it("lets others read but not answer", async () => {
    show(false);
    await screen.findByText("Only an owner can answer these.");
    expect((screen.getByRole("button", { name: "No" }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("shows the banner only when something is asked", async () => {
    render(<ManualQuestionsBanner token="t" refreshKey={0} onOpen={() => {}} />);
    await screen.findByText("2 quick questions about your cars");
    cleanup();
    api.getManualQuestions.mockResolvedValue(none);
    render(<ManualQuestionsBanner token="t" refreshKey={0} onOpen={() => {}} />);
    await waitFor(() => expect(api.getManualQuestions).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId("mm-questions-banner")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    cleanup();
    api.getManualQuestions.mockResolvedValue({ ...none, answered: true });
    const open = vi.fn();
    render(<ManualQuestionsBanner token="t" refreshKey={0} onOpen={open} />);
    fireEvent.click(await screen.findByRole("button", { name: /Answers about your cars/ }));
    expect(open).toHaveBeenCalled();
  });
});
