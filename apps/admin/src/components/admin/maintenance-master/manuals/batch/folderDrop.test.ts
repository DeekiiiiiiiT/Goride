import { describe, expect, it } from "vitest";
import { filePickerProps, filesFromDrop, type DropEntryLike } from "./folderDrop";

const fileEntry = (name: string, size: number, type = "application/pdf"): DropEntryLike => ({
  isFile: true,
  isDirectory: false,
  name,
  file: (ok) => ok({ name, size, type }),
});

const dirEntry = (name: string, children: DropEntryLike[]): DropEntryLike => {
  let sent = false;
  return {
    isFile: false,
    isDirectory: true,
    name,
    createReader: () => ({
      readEntries: (ok) => {
        if (sent) {
          ok([]);
          return;
        }
        sent = true;
        ok(children);
      },
    }),
  };
};

const item = (entry: DropEntryLike) => ({ webkitGetAsEntry: () => entry });

describe("a dropped folder (finding 1)", () => {
  it("keeps its PDFs, walks its subfolder, and names the JPG it skipped", async () => {
    const root = dirEntry("Roomy manuals", [
      fileEntry("roomy_2019_om.pdf", 14 * 1024 * 1024),
      dirEntry("sub", [fileEntry("maintenance_list.pdf", 1 * 1024 * 1024)]),
      fileEntry("photo.jpg", 500_000, "image/jpeg"),
    ]);

    const out = await filesFromDrop([item(root)]);
    expect(out.files.map((f) => f.name)).toEqual(["roomy_2019_om.pdf", "maintenance_list.pdf"]);
    expect(out.skipped).toEqual(["photo.jpg was not added: not a PDF."]);
    expect(out.skippedLine).toBe("photo.jpg was not added: not a PDF.");
  });

  it("is walked to the bottom: a folder nested three deep still gives its PDF", async () => {
    const deep = dirEntry("a", [dirEntry("b", [dirEntry("c", [fileEntry("deep_book.pdf", 2 * 1024 * 1024)])])]);
    const out = await filesFromDrop([item(deep)]);
    expect(out.files.map((f) => f.name)).toEqual(["deep_book.pdf"]);
    expect(out.skipped).toEqual([]);
  });

  it("keeps the picker files-only, many at a time", () => {
    const props = filePickerProps();
    expect(props.multiple).toBe(true);
    expect(props.accept).toContain(".pdf");
    expect("webkitdirectory" in props).toBe(false);
  });

  it("names a PDF too big or over the batch in the same one line", async () => {
    const root = dirEntry("big", [fileEntry("huge_880mb.pdf", 120 * 1024 * 1024)]);
    const out = await filesFromDrop([item(root)]);
    expect(out.files).toEqual([]);
    expect(out.skippedLine).toContain("huge_880mb.pdf was not added: bigger than 100 MB.");
  });

  it("a plain file drop (no folder) is read the same way", async () => {
    const out = await filesFromDrop([item(fileEntry("roomy_2019_om.pdf", 10))]);
    expect(out.files.map((f) => f.name)).toEqual(["roomy_2019_om.pdf"]);
  });
});
