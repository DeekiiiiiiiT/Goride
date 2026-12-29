// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { readCataloguePage, unpackPage } from "./cataloguePage";

// Small made-up pages in the two sites' own shape. Never the real saved pages: those carry the owner's sign-in.
const AMA = "https://www.amayama.com/en/genuine-catalogs/epc/toyota-japan/tank-roomy/m900a/1";
const YOSHI = "https://yoshiparts.com/parts/car/toyota";
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const qp = (s: string) => s.replace(/[=\u0080-\uffff]/g, (c) => [...new TextEncoder().encode(c)].map((b) => `=${b.toString(16).toUpperCase().padStart(2, "0")}`).join(""));

function mhtml(url: string, html: string, images: string[]) {
  const b = "----B--x----";
  return new File([
    [
      "From: <Saved by Blink>", `Snapshot-Content-Location: ${url}`, "MIME-Version: 1.0", `Content-Type: multipart/related;\r\n\tboundary="${b}"`, "", "",
      `--${b}`, "Content-Type: text/html", "Content-Transfer-Encoding: quoted-printable", `Content-Location: ${url}`, "", qp(html),
      ...images.flatMap((src) => [`--${b}`, "Content-Type: image/png", "Content-Transfer-Encoding: base64", `Content-Location: ${src}`, "", PNG]),
      `--${b}--`, "",
    ].join("\r\n"),
  ], "page.mhtml");
}

const amaCard = (chapter: string, n: string, name: string) =>
  `<div class="epcVariation__schema"><div><a href="${AMA}/${chapter}/${n}?frame_no=M900A-1"><img src="https://img.test/${n}.png"></a></div><div><a href="${AMA}/${chapter}/${n}?frame_no=M900A-1">${n} - ${name}</a></div></div>`;
const amaPage = (count = 24) => `<html><head><title>Toyota Tank/Roomy M900A-AGBGE, 11.2016 - 09.2020</title></head><body>
  <a href="${AMA}/engine?frame_no=1">Engine</a><p>me@example.com</p><div class="epcVariation__details">M900A-AGBGE Engine: 1KRFE me@example.com</div>
  <div>${amaCard("engine", "maintenance_parts", "Maintenance parts")}${Array.from({ length: count }, (_, i) => amaCard(i < 12 ? "engine" : "electric", String(1101 + i), `Section ${i} & more`)).join("")}</div></body></html>`;

describe("saved catalogue pages", () => {
  it("Amayama: number, name, chapter, link without the frame number, and its drawing", async () => {
    const images = Array.from({ length: 24 }, (_, i) => `https://img.test/${1101 + i}.png`);
    const page = await readCataloguePage(mhtml(`${AMA}?frame_no=M900A-1`, amaPage(), images));
    if (page.kind !== "main") throw new Error(page.kind);
    expect(page.sections).toHaveLength(24);
    expect(page.sections[0]).toEqual({ number: "1101", name: "Section 0 & more", chapter: "engine", url: `${AMA}/engine/1101`, drawing: "https://img.test/1101.png" });
    expect(page.sections[23].chapter).toBe("electrical");
    expect(page.drawings.size).toBe(24);
    expect(page.drawings.get("https://img.test/1101.png")!.type).toBe("image/png");
    expect(page.heading).toContain("M900A-AGBGE");
    expect(page.heading).not.toContain("@");
    expect(page.fingerprint).toMatch(/^[0-9a-f]{64}$/);
  });

  it("YoshiParts: names with no number, each with the drawing on its own card", async () => {
    const card = (i: number) => `<div class="clickable-card"><div><img src="https://epc.test/${i}.png"></div><div><a href="${YOSHI}/products/roomy/x/${i}_1?vin=1">Part – ${i}</a><div>(1611- )</div></div></div>`;
    const html = `<html><head><title>Toyota Roomy</title></head><body><h1>Toyota Roomy M900A</h1><p>Modification M900A-AGBGE</p><div>${Array.from({ length: 21 }, (_, i) => card(i)).join("")}</div></body></html>`;
    const page = await readCataloguePage(mhtml(`${YOSHI}/diagrams/roomy/x`, html, ["https://epc.test/0.png"]));
    if (page.kind !== "main") throw new Error(page.kind);
    expect(page.sections).toHaveLength(21);
    expect(page.sections[0]).toEqual({ number: null, name: "Part – 0", chapter: null, url: `${YOSHI}/products/roomy/x/0_1`, drawing: "https://epc.test/0.png" });
    // Its picture wasn't in the file, so it isn't promised.
    expect(page.sections[1].drawing).toBeNull();
    expect(page.heading).toContain("Modification M900A-AGBGE");
  });

  it("a page with only a few sections is a section page", async () => {
    expect((await readCataloguePage(mhtml(`${AMA}/engine/1101`, amaPage(3), []))).kind).toBe("section");
    // Even when its menu lists every section.
    expect((await readCataloguePage(mhtml(`${AMA}/engine/1101?frame_no=1`, amaPage(), []))).kind).toBe("section");
  });

  it("a plain .html main page works, without drawings", async () => {
    const page = await readCataloguePage(new File([`<!DOCTYPE html><!-- saved from url=(0099)${AMA}?frame_no=1 -->${amaPage()}`], "a.html"));
    if (page.kind !== "main") throw new Error(page.kind);
    expect(page.sections).toHaveLength(24);
    expect(page.drawings.size).toBe(0);
  });

  it("another site's main page is named as one that can't be read yet", async () => {
    const wall = Array.from({ length: 25 }, (_, i) => `<a href="/c/${i}"><img src="/i/${i}.png">Group ${i}</a>`).join("");
    const page = await readCataloguePage(mhtml("https://partsouq.test/catalog", `<html><body>${wall}</body></html>`, []));
    expect(page).toMatchObject({ kind: "stop", code: "no_reader" });
  });

  it("a file that isn't a web page is refused", async () => {
    expect(await readCataloguePage(new File(["%PDF-1.7"], "a.pdf"))).toMatchObject({ kind: "stop", code: "not_web_page" });
    expect(unpackPage(new TextEncoder().encode("hello"))).toBeNull();
  });
});
