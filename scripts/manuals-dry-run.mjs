/**
 * R9-3 — the manuals dry run: what does this folder of books say?
 *
 *   node scripts/manuals-dry-run.mjs "C:\path\to\Owner Manual\Honda"
 *
 * Every PDF under the folder is opened on THIS machine, its pages' text is read with pdf.js and its cMaps (so Japanese
 * pages become real text), and the same `readBookFacts` the browser uses before an upload says what the book gives. One
 * line per file: file · pages · facts found · facts missing · reader used. A file the reader refuses as not a car manual
 * (owner, 4 Dec) is named with its kind and its plain reason, and counted at the end — a real owner's manual folder must
 * give 0.
 *
 * No AI call, no upload, no network, nothing written: the PDFs never leave the machine and are never put in the repo.
 * Run it on a new maker's folder before the owner adds it, to see which facts its books give and which its reader misses.
 *
 * The facts module is the app's own file (Node strips its types), so this script can never drift from Dominion.
 */
import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const repoRoot = path.resolve(import.meta.dirname, "..");
const factsModule = path.join(
  repoRoot,
  "apps/admin/src/components/admin/maintenance-master/manuals/bookFacts.ts",
);
const pdfjsDir = path.join(repoRoot, "apps/admin/node_modules/pdfjs-dist");
const cmapsDir = path.join(pdfjsDir, "cmaps");
const fontsDir = path.join(pdfjsDir, "standard_fonts");

/**
 * The facts a "complete enough" book gives: its name, a size and a powertrain (the R9-3 done check). Each is met by ANY
 * of its facts (R9-3-03, Claude review: the first version asked for every one, so 0 of 131 Honda books counted).
 */
const CORE_FACTS = {
  name: ["make", "model"],
  size: ["engine_cc", "engine_sizes"],
  powertrain: ["powertrain", "powertrain_clue"],
};
/** The core facts a book lacks: "name" needs make AND model; "size" and "powertrain" need any one of theirs. */
function missingCore(given) {
  const out = [];
  if (!CORE_FACTS.name.every((name) => given.includes(name))) out.push("name");
  if (!CORE_FACTS.size.some((name) => given.includes(name))) out.push("size");
  if (!CORE_FACTS.powertrain.some((name) => given.includes(name))) out.push("powertrain");
  return out;
}

function usage() {
  console.log("Usage: node scripts/manuals-dry-run.mjs <folder of PDFs>");
  console.log("");
  console.log("Reads every PDF in the folder (and under it) locally: no AI, no upload, no network.");
}

async function pdfFiles(root) {
  const out = [];
  const walk = async (dir) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.isFile() && /\.pdf$/i.test(entry.name)) out.push(full);
    }
  };
  await walk(root);
  return out.sort((a, b) => a.localeCompare(b));
}

/** A fact is "found" when it carries a value (an empty list is a fact the book gave nothing for). */
function found(fact) {
  if (!fact || typeof fact !== "object" || !("value" in fact)) return false;
  const value = fact.value;
  if (value == null) return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "object") return Object.keys(value).length > 0;
  return true;
}

/**
 * Every page's text, plus the text runs for the pages a reader needs the layout of (each `仕様：<grade>` header and the
 * back pages' edition line) — exactly what `identifyPdf` hands `readBookFacts`, without any of the reader's work.
 */
async function readBook(doc) {
  const pages = [];
  const lastPages = new Set();
  for (let n = Math.max(1, doc.numPages - 2); n <= doc.numPages; n += 1) lastPages.add(n);
  const gradePages = new Set();

  for (let n = 1; n <= doc.numPages; n += 1) {
    const page = await doc.getPage(n);
    const content = await page.getTextContent();
    const text = content.items
      .map((item) => ("str" in item ? item.str : ""))
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    // R9-2-01: only a page that prints a 仕様：<grade> header — the one form the grade reader reads.
    if (/仕\s*様\s*[:：]/.test(String(text).normalize("NFKC"))) gradePages.add(n);
    const items = content.items
      .filter((item) => "str" in item && String(item.str ?? "").trim() !== "")
      .map((item) => ({ str: item.str, x: item.transform[4], y: item.transform[5], width: item.width }));
    pages.push({ pdf_page: n, text, items: gradePages.has(n) || lastPages.has(n) ? items : undefined });
    page.cleanup();
  }
  return pages;
}

function factNames(facts, test) {
  return Object.entries(facts)
    .filter(([name, fact]) => name !== "missing" && test(fact))
    .map(([name]) => name);
}

function readerNames(facts) {
  const rules = new Set();
  for (const [name, fact] of Object.entries(facts)) {
    if (name === "missing") continue;
    if (!found(fact)) continue;
    const rule = String(fact.rule ?? "").trim();
    if (rule) rules.add(rule);
  }
  return [...rules].sort();
}

async function main() {
  const folder = process.argv[2];
  if (!folder || folder === "--help" || folder === "-h") {
    usage();
    process.exit(folder ? 0 : 1);
  }
  const root = path.resolve(folder);
  const info = await stat(root).catch(() => null);
  if (!info || !info.isDirectory()) {
    console.error(`Not a folder: ${root}`);
    process.exit(1);
  }

  const files = await pdfFiles(root);
  if (!files.length) {
    console.log(`No PDF found under ${root}`);
    process.exit(0);
  }

  const pdfjs = await import(pathToFileURL(path.join(pdfjsDir, "legacy/build/pdf.mjs")).href);
  let readBookFacts;
  try {
    // Dominion's own reader, imported from the app: one record of what a book says, never a copy that can drift.
    ({ readBookFacts } = await import(pathToFileURL(factsModule).href));
  } catch (err) {
    console.error("This script reads Dominion's own bookFacts.ts, so it needs Node 22.18 or newer (type stripping).");
    console.error(`Node ${process.version} could not load it: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }

  console.log(`Reading ${files.length} PDF${files.length === 1 ? "" : "s"} in ${root}`);
  console.log("Local only: no AI, no upload, no network. Facts read by Dominion's own readBookFacts.");
  console.log("");

  let complete = 0;
  let failed = 0;
  /** The files the reader refuses as not a car manual at all (owner, 4 Dec): a real manuals folder must give none. */
  const notManuals = [];
  for (const file of files) {
    const label = path.relative(root, file) || path.basename(file);
    try {
      const bytes = await readFile(file);
      const doc = await pdfjs.getDocument({
        data: new Uint8Array(bytes),
        cMapUrl: cmapsDir + path.sep,
        cMapPacked: true,
        standardFontDataUrl: fontsDir + path.sep,
        isEvalSupported: false,
        verbosity: 0,
      }).promise;
      const pages = await readBook(doc);
      const pageCount = doc.numPages;
      const metadata = await doc.getMetadata().catch(() => null);
      const facts = readBookFacts(pages, metadata?.info ?? {});
      await doc.destroy();

      const given = factNames(facts, found);
      const missing = Array.isArray(facts.missing) ? facts.missing : [];
      const readers = readerNames(facts);
      const core = missingCore(given);
      if (!core.length) complete += 1;
      // The owner's 4 Dec rule, in the same reader the upload uses: a file that is not a car manual is refused, not read.
      const refused = facts.not_a_manual?.value ?? null;
      if (refused) notManuals.push({ label, kind: String(refused.kind ?? ""), reason: String(refused.reason ?? "") });

      console.log(`${label} · ${pageCount} pages · facts found ${given.length} · facts missing ${missing.length ? missing.join(", ") : "none"} · readers ${readers.join(", ") || "none"}`);
      if (refused) console.log(`  NOT A CAR MANUAL (${refused.kind}): ${refused.reason}`);
      if (core.length) console.log(`  (no ${core.join(", ")})`);
    } catch (err) {
      failed += 1;
      console.log(`${label} · could not be read: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  console.log("");
  console.log(
    `${files.length} file${files.length === 1 ? "" : "s"} · ${complete} with a name, a size and a powertrain` +
      ` · ${notManuals.length} not a car manual` +
      `${failed ? ` · ${failed} could not be opened` : ""}`,
  );
  for (const one of notManuals) console.log(`  NOT A CAR MANUAL: ${one.label} (${one.kind})`);
}

await main();
