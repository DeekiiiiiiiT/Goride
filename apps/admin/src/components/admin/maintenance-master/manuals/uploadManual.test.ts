/**
 * R8-04 — what `uploadManual` sends: a locked book goes as the light copy Dominion makes, an unlocked one unchanged.
 *
 * The book is built in the test (no manuals in the repo). Only pdf.js is faked — the document that says whether the file
 * is locked (`EncryptFilterName`); the copy and both hashes are the real ones, so the fingerprints below are the real
 * ones the server will be handed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { PDFDocument, StandardFonts } from "@cantoo/pdf-lib";
import { uploadManual, type UploadStart } from "./manualsApi";

/** What the browser's pdf.js says about the file being uploaded. */
const pdfInfo = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
/** Whether making the light copy fails — the browser ran out of memory, say. */
const copyFailure = vi.hoisted(() => ({ value: false }));

vi.mock("./pdfTools", async (importOriginal) => {
  const real = await importOriginal<typeof import("./pdfTools")>();
  return {
    ...real,
    // Only the pdf.js document is faked: the file hashing stays the real one.
    openPdfBytes: (async () => ({
      getMetadata: async () => ({ info: pdfInfo.value }),
      loadingTask: { destroy: async () => undefined },
    })) as unknown as typeof real.openPdfBytes,
  };
});

vi.mock("./lightCopy", async (importOriginal) => {
  const real = await importOriginal<typeof import("./lightCopy")>();
  return {
    ...real,
    makeLightCopy: async (bytes: ArrayBuffer | Uint8Array) => {
      if (copyFailure.value) throw new Error("Not enough memory to prepare the file.");
      return await real.makeLightCopy(bytes);
    },
  };
});

const MANUAL_ID = "44444444-4444-4444-8444-444444444444";
const PUT_URL = "https://files.example/upload";
const PLATFORM = "33333333-3333-4333-8333-333333333333";

const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(Buffer.from(bytes)).digest("hex");

type Call = { url: string; method: string; body: unknown };
let calls: Call[];

/** A made-up two-page book, optionally locked the way a maker's book is (no password, no editing). */
async function book(opts: { locked?: boolean } = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 2; i += 1) {
    doc.addPage([420, 595]).drawText(`Maintenance table page ${i}`, { x: 40, y: 520, size: 14, font });
  }
  if (opts.locked) doc.encrypt({ userPassword: "", ownerPassword: "maker-only", permissions: { modifying: false } });
  return await doc.save();
}

function startFor(bytes: Uint8Array): UploadStart {
  return {
    platform_id: PLATFORM,
    make: "Honda",
    model: "Fit",
    market: "JP",
    title: "Honda Fit 2014 owner's manual",
    file_sha256: sha256(bytes),
    page_count: 2,
    page_from: 1,
    page_to: 2,
    file_bytes: bytes.length,
    doc_type: "owners_manual",
    pages: [1, 2],
    page_offset: 0,
  };
}

async function send(bytes: Uint8Array): Promise<{ stages: string[]; file: File; manualId: string | null }> {
  const stages: string[] = [];
  const file = new File([new Uint8Array(bytes)], "fit.pdf", { type: "application/pdf" });
  const result = await uploadManual("test-token", startFor(bytes), file, (stage) => stages.push(stage));
  return { stages, file, manualId: result.manualId };
}

const startBody = (): Record<string, unknown> => JSON.parse(String(calls[0]?.body ?? "{}")) as Record<string, unknown>;
const putBody = (): unknown => calls[1]?.body;

beforeEach(() => {
  calls = [];
  copyFailure.value = false;
  pdfInfo.value = {};
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), method: String(init?.method ?? "GET"), body: init?.body });
    if (String(url).endsWith("/upload-url")) {
      return new Response(JSON.stringify({ manual: { id: MANUAL_ID }, upload_url: PUT_URL }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (String(url) === PUT_URL) return new Response(null, { status: 200 });
    return new Response(JSON.stringify({ manual: { id: MANUAL_ID }, queued: 2 }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("uploadManual and a locked book (R8-04)", () => {
  it("sends the light copy, and both fingerprints: the copy's as stored_sha256, the owner's file's as file_sha256", async () => {
    const original = await book({ locked: true });
    pdfInfo.value = { EncryptFilterName: "Standard" };
    const { stages, file, manualId } = await send(original);

    const start = startBody();
    const body = putBody();

    // `file_sha256` stays the owner's own file, so "Already in library" and the library grouping keep finding it.
    expect(start.file_sha256).toBe(sha256(original));
    // What is PUT is the copy, and the server is told the copy's own hash to check the stored file against.
    expect(body).toBeInstanceOf(Uint8Array);
    const copy = body as Uint8Array;
    expect(copy).not.toBe(file);
    expect(start.stored_sha256).toBe(sha256(copy));
    expect(start.stored_sha256).not.toBe(start.file_sha256);
    // The copy is the whole book, and it is no longer the locked original.
    expect(sha256(copy)).not.toBe(sha256(original));

    // The row says "Preparing the file…" while the copy is made, and only then.
    expect(stages).toEqual(["preparing", "starting", "sending", "queueing"]);
    expect(manualId).toBe(MANUAL_ID);
    expect(calls.map((call) => call.method)).toEqual(["POST", "PUT", "POST"]);
  });

  it("sends the original unchanged when the copy fails", async () => {
    const original = await book({ locked: true });
    pdfInfo.value = { EncryptFilterName: "Standard" };
    copyFailure.value = true;
    const { stages, file, manualId } = await send(original);

    expect(startBody().stored_sha256).toBeUndefined();
    expect(putBody()).toBe(file);
    // The book still goes: a copy that fails must never stop an upload.
    expect(stages).toContain("preparing");
    expect(manualId).toBe(MANUAL_ID);
  });
});

describe("uploadManual and an unlocked book (R8-04)", () => {
  it("sends the owner's file untouched, with no stored hash", async () => {
    const original = await book();
    pdfInfo.value = {};
    const { stages, file, manualId } = await send(original);

    const start = startBody();
    expect(start.stored_sha256).toBeUndefined();
    expect(start.file_sha256).toBe(sha256(original));
    expect(putBody()).toBe(file);
    // Nothing is prepared: a Toyota book takes exactly the road it took before.
    expect(stages).toEqual(["starting", "sending", "queueing"]);
    expect(manualId).toBe(MANUAL_ID);
  });

  it("sends the original when pdf.js cannot describe the file at all", async () => {
    const original = await book();
    // An empty metadata answer: no lock is claimed, so no copy is made.
    pdfInfo.value = { Producer: "Acrobat" };
    const { file } = await send(original);
    expect(startBody().stored_sha256).toBeUndefined();
    expect(putBody()).toBe(file);
  });
});
