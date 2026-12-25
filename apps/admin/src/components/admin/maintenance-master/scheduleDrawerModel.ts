/** What still stops a schedule from going live, in plain words. Empty = ready. Pure, so it is tested without a screen. */
export type BlockerInput = {
  componentId: string;
  scope: "global" | "platform" | "engine_family" | "variant";
  carVersionId: string;
  platformId: string;
  engineFamilyId: string;
  /** The car lookup ran and the car has no model family / no engine on file. */
  carHasNoModel: boolean;
  carHasNoEngine: boolean;
  intervalKm: string;
  intervalMonths: string;
  sourceType: "maker_manual" | "part_maker" | "roam_policy";
  familyForManual: string;
  manualCount: number;
  manualId: string;
  evidencePage: string;
  oneFigure: boolean;
  severeKm: string;
  severeMonths: string;
  evidenceUrl: string;
};

export const SEVERE_MISSING = "Add the hard use number, or turn on 'The book gives one number'";

/** The four parts of the form: 1 part, 2 cars, 3 how often, 4 source. */
export type FormStep = 1 | 2 | 3 | 4;

export function scheduleBlocker(i: BlockerInput, only?: FormStep): string {
  const steps: Record<FormStep, () => string> = {
    1: () => (i.componentId ? "" : "Choose a part"),
    2: () => {
      if (i.scope === "variant" && !i.carVersionId) return "Pick the car";
      if (i.scope === "platform" && !i.platformId) return i.carVersionId && i.carHasNoModel ? "This car has no model group yet. Choose One version" : "Pick a car of this model";
      if (i.scope === "engine_family" && !i.engineFamilyId) return i.carVersionId && i.carHasNoEngine ? "Roam doesn't know this car's engine yet. Choose One model" : "Pick a car with this engine";
      return "";
    },
    3: () => {
      const numbers = [i.intervalKm, i.intervalMonths, i.severeKm, i.severeMonths].filter((n) => n !== "");
      if (numbers.some((n) => !(Number(n) > 0))) return "A number must be more than 0";
      const normal = i.intervalKm !== "" || i.intervalMonths !== "";
      const hard = i.severeKm !== "" || i.severeMonths !== "";
      // Some books give only a hard use number, so that alone is enough from a car maker.
      if (!normal && !(hard && i.sourceType === "maker_manual" && !i.oneFigure)) return "Add the km or the months";
      if (!i.oneFigure && Number(i.severeKm) > Number(i.intervalKm || Infinity)) return "Hard use can't be longer than normal";
      if (!i.oneFigure && Number(i.severeMonths) > Number(i.intervalMonths || Infinity)) return "Hard use can't be longer than normal";
      return "";
    },
    4: () => {
      if (i.sourceType === "maker_manual") {
        if (i.scope === "global") return "A car maker's number is for one model, not every car";
        if (!i.familyForManual) return "Pick the car first";
        if (!i.manualCount) return "No book for this car yet";
        if (!i.manualId) return "Choose the book";
        if (!(Number(i.evidencePage) >= 1)) return "Add the page";
        if (!i.oneFigure && i.severeKm === "" && i.severeMonths === "") return SEVERE_MISSING;
      }
      if (i.sourceType === "part_maker" && !/^https?:\/\/\S+$/i.test(i.evidenceUrl.trim())) return "Add the link to the page you used";
      return "";
    },
  };
  if (only) return steps[only]();
  return steps[1]() || steps[2]() || steps[3]() || steps[4]();
}
