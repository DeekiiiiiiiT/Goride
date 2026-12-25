import { readFileSync } from "node:fs";
import { sqlFile } from "./placesChecks";

/** Loads the fake map and places once, before any Places and Maps check. TEST COPY only. */
import { resetMap } from "./dominionMapFixture";

export default function loadPlaces() {
  sqlFile(readFileSync("e2e/fixtures/dominion-places.sql", "utf8"));
  resetMap();
}
