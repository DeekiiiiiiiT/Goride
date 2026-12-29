/**
 * Reads a saved catalogue page in the browser (docs/plans/parts-catalogue-layout.md §5–§7). A main page lists every
 * section with its drawing: it is unpacked here, so no AI is used and only its facts and drawings are sent.
 * Any other page is a section page and goes to the normal "saved page" reader.
 */
import type { ChapterKey } from "./carChapters";

export type PageSection = { number: string | null; name: string; chapter: ChapterKey | null; url: string; drawing: string | null };
export type MainPageRead = {
  kind: "main";
  site: string;
  url: string;
  heading: string;
  fingerprint: string;
  sections: PageSection[];
  /** The drawings inside the file, by their web address. Empty when the page was saved without its pictures. */
  drawings: Map<string, Blob>;
};
export type CataloguePageRead =
  | MainPageRead
  | { kind: "section" }
  | { kind: "stop"; code: "not_web_page" | "too_big" | "no_reader"; detail: string };

const MAX_FILE = 60 * 1024 * 1024;
const MAIN_PAGE_SECTIONS = 20;
const CHAPTER_WORD: Record<string, ChapterKey> = { engine: "engine", chassis: "chassis", body: "body", electric: "electrical", electrical: "electrical" };

type Reader = {
  /** The section link's own pattern on this site. */
  link: RegExp;
  /** Where the page says which car it is for. */
  heading: (doc: Document) => string;
};
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const READERS: Record<string, Reader> = {
  "amayama.com": {
    link: /\/(engine|chassis|body|electric)\/([A-Za-z0-9_-]{2,20})\/?$/,
    heading: (doc) => [text(doc.querySelector("title")), ...[...doc.querySelectorAll(".epcVariation__details")].slice(0, 1).map(text)].join(" "),
  },
  "yoshiparts.com": {
    link: /\/parts\/car\/[^/]+\/products\/.+/,
    heading: (doc) => {
      const all = text(doc.body);
      const h1 = text(doc.querySelector("h1"));
      const at = h1 ? all.indexOf(h1) : -1;
      return [text(doc.querySelector("title")), all.slice(Math.max(0, at), Math.max(0, at) + 1500)].join(" ");
    },
  },
};

const siteOf = (url: string) => {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
};
/** A link without the frame number some sites add to it. */
const bare = (href: string, base: string) => {
  try {
    const u = new URL(href, base);
    return u.protocol === "https:" ? `${u.origin}${u.pathname}` : "";
  } catch {
    return "";
  }
};

/* ---------- the file ---------- */
type Unpacked = { html: string; url: string; files: Map<string, { type: string; bytes: () => Uint8Array }> };

const latin1 = new TextDecoder("latin1");
const toBytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 255);
function quotedPrintable(s: string): Uint8Array {
  return toBytes(s.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16))));
}

/** Opens a "Webpage, Single File" (.mhtml) or a plain .html page. Null when it is neither. */
export function unpackPage(bytes: Uint8Array): Unpacked | null {
  const raw = latin1.decode(bytes);
  const head = raw.slice(0, 4000);
  if (!/^(?:From:|MIME-Version:|Snapshot-Content-Location:)/im.test(head)) {
    if (!/<(?:!doctype html|html|head|body)\b/i.test(head)) return null;
    const html = new TextDecoder().decode(bytes);
    return { html, url: /<!--\s*saved from url=\(\d+\)(https?:\/\/\S+?)\s*-->/i.exec(head)?.[1] ?? "", files: new Map() };
  }
  const boundary = /boundary="?([^"\r\n;]+)"?/i.exec(head)?.[1];
  if (!boundary) return null;
  const files: Unpacked["files"] = new Map();
  let html = "";
  for (const part of raw.split(`--${boundary}`).slice(1)) {
    const cut = /\r?\n\r?\n/.exec(part);
    if (!cut) continue;
    const h = part.slice(0, cut.index).replace(/\r?\n[ \t]+/g, " ");
    const body = part.slice(cut.index + cut[0].length);
    const type = (/^Content-Type:\s*([^;\r\n]+)/im.exec(h)?.[1] ?? "").trim().toLowerCase();
    const location = (/^Content-Location:\s*(\S+)/im.exec(h)?.[1] ?? "").trim();
    const coding = (/^Content-Transfer-Encoding:\s*(\S+)/im.exec(h)?.[1] ?? "").toLowerCase();
    const open = () => (coding === "base64" ? toBytes(atob(body.replace(/[^A-Za-z0-9+/=]/g, ""))) : coding === "quoted-printable" ? quotedPrintable(body) : toBytes(body));
    if (type === "text/html" && !html) html = new TextDecoder().decode(open());
    else if (type.startsWith("image/") && location && !files.has(location)) files.set(location, { type, bytes: open });
  }
  if (!html) return null;
  return { html, url: /^Snapshot-Content-Location:\s*(\S+)/im.exec(head)?.[1] ?? "", files };
}

/* ---------- the main page ---------- */
/** Every section on the page, in the page's own order. Reads links, not a site's styling, so a restyle doesn't break it. */
export function readSections(doc: Document, site: string, pageUrl: string): PageSection[] {
  const reader = READERS[site];
  if (!reader) return [];
  const found = new Map<string, PageSection>();
  for (const a of doc.querySelectorAll("a[href]")) {
    const url = bare(a.getAttribute("href") ?? "", pageUrl);
    if (!url || siteOf(url) !== site) continue;
    const m = reader.link.exec(new URL(url).pathname);
    if (!m) continue;
    const label = text(a);
    const numbered = /^([A-Za-z0-9_-]{2,20})\s+-\s+(.+)$/.exec(label);
    const row = found.get(url) ?? { number: null, name: "", chapter: CHAPTER_WORD[m[1]] ?? null, url, drawing: null };
    if (CHAPTER_WORD[m[1]]) {
      row.number = m[2];
      if (numbered && numbered[1] === m[2]) row.name = numbered[2].trim();
    } else if (label) row.name = label;
    row.drawing ??= drawingNear(a, pageUrl);
    found.set(url, row);
  }
  // The maker's own list only: "maintenance_parts" is the site's shortcut, not one of its sections.
  return [...found.values()].filter((s) => s.name && (s.number === null || /\d/.test(s.number)));
}

/** The picture on the same card as this link: inside it, or in the nearest box around it that holds just one card. */
function drawingNear(a: Element, base: string): string | null {
  let box: Element | null = a;
  for (let i = 0; box && i < 4; i++, box = box.parentElement) {
    const images = box.querySelectorAll("img[src]");
    if (images.length > 1) return null;
    if (images.length === 1) {
      try {
        const u = new URL(images[0].getAttribute("src") ?? "", base);
        return u.protocol === "https:" ? u.href.slice(0, 400) : null;
      } catch {
        return null;
      }
    }
  }
  return null;
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", bytes as unknown as BufferSource);
  return [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

export async function readCataloguePage(file: File): Promise<CataloguePageRead> {
  if (file.size > MAX_FILE) return { kind: "stop", code: "too_big", detail: "Pages up to 60 MB can be read." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const page = unpackPage(bytes);
  if (!page) return { kind: "stop", code: "not_web_page", detail: "Save the page with Ctrl+S, as Webpage, Single File." };
  const doc = new DOMParser().parseFromString(page.html, "text/html");
  // A plain .html page can lose its address: its own links still say which site it is.
  const url = page.url || (doc.querySelector('link[rel="canonical"]')?.getAttribute("href") ?? "");
  const site = siteOf(url);
  // A section's own page can list every other section in its menu: its address decides, as on the server.
  if (READERS[site]?.link.test(new URL(url).pathname)) return { kind: "section" };
  const sections = readSections(doc, site, url);
  if (sections.length < MAIN_PAGE_SECTIONS) {
    return looksLikeAnotherMainPage(doc, site, url)
      ? { kind: "stop", code: "no_reader", detail: "Main pages from Amayama and YoshiParts can be read." }
      : { kind: "section" };
  }
  const drawings = new Map<string, Blob>();
  for (const s of sections) {
    const kept = s.drawing ? page.files.get(s.drawing) : undefined;
    if (kept) drawings.set(s.drawing!, new Blob([kept.bytes() as unknown as BlobPart], { type: kept.type }));
    // Only drawings that came with the file are promised, so "still to save" is always something that can be saved.
    else s.drawing = null;
  }
  return {
    kind: "main",
    site,
    url,
    heading: READERS[site].heading(doc).replace(/[^\s@]+@[^\s@]+/g, "").slice(0, 6000),
    fingerprint: await sha256(bytes),
    sections,
    drawings,
  };
}

/** Another site's main page: a wall of pictures that are each a link, with no part numbers in sight. */
function looksLikeAnotherMainPage(doc: Document, site: string, url: string): boolean {
  if (READERS[site] || !url) return false;
  const cards = [...doc.querySelectorAll("a[href] img")].length;
  const numbers = (text(doc.body).match(/\b\d{5}-[A-Z0-9]{5,6}\b/g) ?? []).length;
  return cards >= MAIN_PAGE_SECTIONS && numbers < 3;
}
