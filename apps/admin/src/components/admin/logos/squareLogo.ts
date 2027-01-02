/** Makes any logo picture a square PNG on white with even space round it, so they all sit the same in every app. */
const OUT = 512, WORK = 1024, MAX_FILE = 15 * 1024 * 1024;
const pale = (r: number, g: number, b: number) => r > 242 && g > 242 && b > 242;

export type Squared = { picture: string; /** Small to start with, so it may look soft. */ small: boolean };

/** Some computers don't know what an .svg is and give it no type; the browser then won't draw it. */
const typed = (file: File) => (!file.type && /\.svg$/i.test(file.name) ? new File([file], file.name, { type: "image/svg+xml" }) : file);

function open(file: File): Promise<HTMLImageElement> {
  return new Promise((done, fail) => {
    const address = URL.createObjectURL(file), image = new Image();
    image.onload = () => { done(image); setTimeout(() => URL.revokeObjectURL(address), 10_000); };
    image.onerror = () => { URL.revokeObjectURL(address); fail(new Error("Can't be opened. Use PNG, JPG, WebP or SVG.")); };
    image.src = address;
  });
}

export async function squareLogo(given: File): Promise<Squared> {
  const file = typed(given);
  if (file.size > MAX_FILE) throw new Error("Too big. Use one under 15 MB.");
  const image = await open(file);
  const drawn = file.type === "image/svg+xml", long = Math.max(image.naturalWidth, image.naturalHeight);
  if (!long) throw new Error("This SVG has no size. Use a PNG.");
  // Drawings can be any size; photos are never made bigger here.
  const scale = drawn ? WORK / long : Math.min(1, WORK / long);
  const canvas = document.createElement("canvas");
  const w = canvas.width = Math.max(1, Math.round(image.naturalWidth * scale)), h = canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const ink = canvas.getContext("2d", { willReadFrequently: true })!;
  ink.drawImage(image, 0, 0, w, h);
  const px = ink.getImageData(0, 0, w, h).data;

  // Cut off the empty edge: see-through or white.
  let left = w, top = h, right = -1, bottom = -1;
  const shows = (x: number, y: number) => { const i = (y * w + x) * 4; return px[i + 3] > 24 && !pale(px[i], px[i + 1], px[i + 2]); };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (shows(x, y)) {
    if (x < left) left = x; if (x > right) right = x; if (y < top) top = y; if (y > bottom) bottom = y;
  }
  if (right < 0) throw new Error("It's all white, so it won't show. Use a coloured one.");
  const cw = right - left + 1, ch = bottom - top + 1;
  // A full coloured box goes to the edge; anything else gets a little air.
  const box = shows(left, top) && shows(right, top) && shows(left, bottom) && shows(right, bottom);
  const room = OUT * (box ? 1 : 0.9), fit = Math.min(room / cw, room / ch);
  const out = document.createElement("canvas");
  out.width = out.height = OUT;
  const pen = out.getContext("2d")!;
  pen.fillStyle = "#ffffff";
  pen.fillRect(0, 0, OUT, OUT);
  pen.imageSmoothingQuality = "high";
  pen.drawImage(canvas, left, top, cw, ch, (OUT - cw * fit) / 2, (OUT - ch * fit) / 2, cw * fit, ch * fit);
  return { picture: out.toDataURL("image/png"), small: !drawn && Math.max(cw, ch) < 160 };
}
