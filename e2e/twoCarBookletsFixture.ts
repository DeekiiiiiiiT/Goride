import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { FullConfig } from "@playwright/test";
import { signInAs } from "./dominionTestcopySignIn";
import { sqlFile } from "./placesChecks";
import { TESTCOPY_SLOT } from "./testcopySlot";
import { testcopyBook } from "../scripts/testcopy-reader.mjs";

export const ANALYST = `test-results/.dominion-testcopy-analyst-${TESTCOPY_SLOT}.json`;

/** Loads the Tank and Roomy versions, and signs the look-only person in. TEST COPY only. */
export default async function setUp(config: FullConfig) {
  loadCars();
  await signInAs("dominionAnalyst", String(config.projects[0]?.use.baseURL ?? ""), ANALYST);
}
export const loadCars = () => sqlFile(readFileSync("e2e/fixtures/dominion-two-car-booklets.sql", "utf8"));

const { PDFDocument, StandardFonts } = createRequire(`${process.cwd()}/apps/admin/package.json`)("@cantoo/pdf-lib");

/** A small made-up booklet: its pages carry the answer the test copy's stand-in reader gives for it. */
export async function booklet(answer: Record<string, unknown>) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const full = { make: "Toyota", model_codes: [], first_edition_date: null, model_year: 2020, country: "Japan", market: "JP", engine_codes: [], engine: null, doc_type: "schedule",
    title: "TC two-car check", page_offset: 0, pages: [{ pdf_page: 1, reason: "intervals" }], fields: {}, ...answer };
  const lines = [`Toyota ${full.model} maintenance schedule. Engine oil replacement 15000 km, brake fluid 24 months. ${Math.random()}`, ...testcopyBook(full).match(/.{1,110}/g)!];
  const page = pdf.addPage([595, 842]);
  lines.forEach((line, i) => page.drawText(line, { x: 20, y: 810 - i * 12, size: 8, font }));
  return { name: "check.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) };
}
