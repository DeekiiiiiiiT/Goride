/**
 * The "not added" notice (owner, 30 Nov): one short line for the 20-file limit, and an eye button for the list.
 * The owner's real batch: 28 Noah files dropped, 20 taken, these 8 left out.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NotAddedNotice, notAddedFiles, notAddedLine } from "./NotAddedNotice";

const LIMIT = [
  "NOAH_OM_JP_M28A58_2_2407.pdf",
  "NOAH_OM_JP_M28A69_2_2511.pdf",
  "NOAH_OM_JP_M28A81_1_2605.pdf",
  "NOAH-HEV_OM_JP_M28A30_1_2312.pdf",
  "NOAH-HEV_OM_JP_M28A67_2_2511.pdf",
  "NOAH-HEV_OM_JP_M28A73_2_2506.pdf",
  "NOAH-HEV_OM_JP_M28A79_1_2605.pdf",
  "NOAH-HEV_OM_JP_M28842_4_2307.pdf",
].map((name) => `${name} was not added: 20 files at most.`);

describe("the not-added notice", () => {
  it("says the limit once, never every file name", () => {
    expect(notAddedLine(LIMIT)).toBe("Only 20 files can be added at a time. 8 files were not added.");
    const html = renderToStaticMarkup(<NotAddedNotice skipped={LIMIT} />);
    expect(html).toContain("Only 20 files can be added at a time. 8 files were not added.");
    expect(html).not.toContain("NOAH_OM_JP_M28A58_2_2407.pdf");
    expect(html).toContain("See which");
    expect(html).toContain("visibility");
  });

  it("the overlay lists each file and why", () => {
    expect(notAddedFiles(LIMIT)[0]).toEqual({ name: "NOAH_OM_JP_M28A58_2_2407.pdf", reason: "20 files at most" });
    expect(notAddedFiles(LIMIT)).toHaveLength(8);
  });

  it("other reasons: one count, and the limit named when it is one of them", () => {
    expect(notAddedLine(["a.jpg was not added: not a PDF."])).toBe("1 file was not added.");
    expect(notAddedLine([LIMIT[0], "a.jpg was not added: not a PDF."])).toBe(
      "Only 20 files can be added at a time. 2 files were not added, some for other reasons.",
    );
    expect(notAddedFiles(["a.jpg was not added: not a PDF."])[0]).toEqual({ name: "a.jpg", reason: "not a PDF" });
  });

  it("shows nothing when every file was taken", () => {
    expect(renderToStaticMarkup(<NotAddedNotice skipped={[]} />)).toBe("");
  });
});
