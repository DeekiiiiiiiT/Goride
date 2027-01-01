import type { FullConfig } from "@playwright/test";
import ownerSignIn, { signInAs } from "./dominionTestcopySignIn";

export const ANALYST = "test-results/.dominion-testcopy-analyst.json";

/** The owner and the look-only teammate, one after the other: a 6-digit code works once, so the sizes can't each sign in. */
export default async function signIn(config: FullConfig) {
  await ownerSignIn(config);
  await signInAs("dominionAnalyst", String(config.projects[0]?.use.baseURL ?? ""), ANALYST);
}
