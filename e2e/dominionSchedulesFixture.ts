import { readFileSync } from "node:fs";
import { sqlFile } from "./placesChecks";

/** Loads the fake cars, books and schedules before any Service schedules check. TEST COPY only. */
export default function loadSchedules() {
  sqlFile(readFileSync("e2e/fixtures/dominion-schedules.sql", "utf8"));
}
