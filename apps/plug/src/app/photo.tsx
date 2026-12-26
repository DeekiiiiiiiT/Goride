import type { ReactNode } from 'react';
import { Icon } from './parts';

/** Drawn afresh: the place and time a camera hides in a photo aren't in it, and it's the right way up. */
export async function redraw(file: Blob, most: number): Promise<HTMLCanvasElement> {
  const picture = await createImageBitmap(file), by = Math.min(1, most / Math.max(picture.width, picture.height)), canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(picture.width * by)); canvas.height = Math.max(1, Math.round(picture.height * by));
  canvas.getContext('2d')!.drawImage(picture, 0, 0, canvas.width, canvas.height); picture.close();
  return canvas;
}
const jpeg = (canvas: HTMLCanvasElement, quality: number) => new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('empty'))), 'image/jpeg', quality));
export const smaller = async (file: File, most = 1280) => (await redraw(file, most)).toDataURL('image/jpeg', 0.8);
export const smallerFile = async (file: File, most: number) => new File([await jpeg(await redraw(file, most), 0.88)], 'photo.jpg', { type: 'image/jpeg' });

/** The first page of a PDF, as a photo. */
async function firstPage(file: File): Promise<File> {
  const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  try {
    const page = await pdf.getPage(1), size = page.getViewport({ scale: 1 }), viewport = page.getViewport({ scale: Math.min(3, 2400 / Math.max(size.width, size.height)) }), canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height);
    await page.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport } as Parameters<typeof page.render>[0]).promise;
    return new File([await jpeg(canvas, 0.9)], 'paper.jpg', { type: 'image/jpeg' });
  } finally { void pdf.loadingTask.destroy(); }
}
/** A paper, ready to read. What this phone can't open goes as it is: the reader may know it. */
export async function paperFile(file: File): Promise<File> {
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) return firstPage(file);
  if (!/^image\/(jpe?g|webp)$/.test(file.type)) return file;
  try { return await smallerFile(file, 2400); } catch { return file; }
}

/** A button that opens the camera or the phone's files. */
export const PickBtn = ({ icon, children, label, kind = '', camera, pdf, busy, onFile }: { icon: string; children?: ReactNode; label: string; kind?: string; camera?: boolean; pdf?: boolean; busy?: boolean; onFile: (file: File) => void }) => (
  <label className={`rp-btn rp-file ${kind}`} aria-busy={busy || undefined}><Icon name={icon} />{children}<input type="file" aria-label={label} disabled={busy} accept={pdf ? 'image/*,application/pdf' : 'image/*'} {...(camera ? { capture: 'environment' as const } : {})} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) onFile(file); }} /></label>
);
