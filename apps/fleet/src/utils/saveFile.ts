/**
 * The one way Roam Fleet saves a file. A browser downloads it. The phone app can't (a download link does nothing
 * there), so the file goes to the phone's own share window: Drive, email, WhatsApp, and so on.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { toast } from 'sonner';

/** saved: in the browser's downloads. shared: handed to another app. closed: nothing picked. failed: the person was told. */
export type SaveResult = 'saved' | 'shared' | 'closed' | 'failed';
export interface FileToSave { name: string; content: Blob | string; type?: string }

const FAILED = 'The file could not be shared. Try again.';
const FOLDER = 'papers';
/** Sent to the phone in pieces, so a big backup never has to fit in one message. A multiple of 3 keeps each piece whole. */
const PIECE = 768 * 1024;
const OLD_MS = 60 * 60 * 1000;
const ENDINGS: Record<string, string> = {
  'text/csv': '.csv', 'application/pdf': '.pdf', 'application/json': '.json', 'application/zip': '.zip', 'image/jpeg': '.jpg', 'image/png': '.png',
};

const blobOf = (f: FileToSave) => (typeof f.content === 'string' ? new Blob([f.content], { type: f.type ?? 'text/csv;charset=utf-8;' }) : f.content);

/** A name the phone can store: no folders in it, not too long, and an ending other apps know. */
export function phoneFileName(name: string, type = ''): string {
  const ending = ENDINGS[type.split(';')[0].trim().toLowerCase()] ?? '';
  const clean = name.replace(/[\\/:*?"<>|#%\p{Cc}]+/gu, '-').replace(/^[.\s]+|[.\s]+$/g, '');
  const dot = clean.lastIndexOf('.');
  const own = dot > 0 ? clean.slice(dot) : '';
  // The name's own ending wins (.json stays .json). Otherwise it gets the one for its type: "week 1.5" is no ending.
  const has = Object.values(ENDINGS).includes(own.toLowerCase()) || (!ending && own !== '' && own.length <= 6);
  const tail = has ? own : ending;
  const stem = has ? clean.slice(0, dot) : clean;
  return `${Array.from(stem).slice(0, 80).join('').trim() || 'file'}${tail}`;
}

const asBase64 = (piece: Blob) => new Promise<string>((done, failed) => {
  const read = new FileReader();
  read.onload = () => done(String(read.result).split(',')[1] ?? '');
  read.onerror = () => failed(read.error ?? new Error('unreadable'));
  read.readAsDataURL(piece);
});

async function handToPhone(files: FileToSave[]): Promise<SaveResult> {
  const [{ Directory, Filesystem }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
  const directory = Directory.Cache;
  // Earlier files were handed over long ago: they don't pile up. Recent ones stay, another app may still be reading them.
  const before = await Filesystem.readdir({ path: FOLDER, directory }).then((r) => r.files, () => [] /* the first time there is no folder */);
  for (const f of before) {
    if (Date.now() - Number(f.name) < OLD_MS) continue;
    const path = `${FOLDER}/${f.name}`;
    await (f.type === 'directory' ? Filesystem.rmdir({ path, directory, recursive: true }) : Filesystem.deleteFile({ path, directory }))
      .catch(() => undefined /* tidying never stops a save */);
  }
  const folder = `${FOLDER}/${Date.now()}`;
  const uris: string[] = [];
  for (const f of files) {
    const blob = blobOf(f);
    const path = `${folder}/${phoneFileName(f.name, blob.type)}`;
    const { uri } = await Filesystem.writeFile({ path, directory, recursive: true, data: await asBase64(blob.slice(0, PIECE)) });
    for (let at = PIECE; at < blob.size; at += PIECE) {
      await Filesystem.appendFile({ path, directory, data: await asBase64(blob.slice(at, at + PIECE)) });
    }
    uris.push(uri);
  }
  try {
    await Share.share({ title: files.length === 1 ? files[0].name : `${files.length} files`, files: uris });
    return 'shared';
  } catch (e) {
    // Closing the share window without picking anything is not a fault.
    if (e instanceof Error && /cancel/i.test(e.message)) return 'closed';
    throw e;
  }
}

function download(f: FileToSave) {
  const url = URL.createObjectURL(blobOf(f));
  const a = Object.assign(document.createElement('a'), { href: url, download: f.name, rel: 'noopener' });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Several files go in one share window on the phone, and as one download each in a browser. Never throws: it says what went wrong. */
export async function saveFiles(files: FileToSave[]): Promise<SaveResult> {
  if (!files.length) return 'closed';
  if (!Capacitor.isNativePlatform()) {
    files.forEach(download);
    return 'saved';
  }
  try {
    return await handToPhone(files);
  } catch (e) {
    console.error('[saveFile] the phone could not take the file', e);
    toast.error(FAILED);
    return 'failed';
  }
}

/** Text is saved as a CSV unless a type is given. */
export const saveFile = (name: string, content: Blob | string, type?: string): Promise<SaveResult> => saveFiles([{ name, content, type }]);

/** A file that lives at a link (a stored document), fetched first so the phone can share the file itself. */
export async function saveFromLink(name: string, url: string): Promise<SaveResult> {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await saveFile(name, await res.blob());
  } catch (e) {
    console.error('[saveFile] the stored file did not load', e);
    toast.error('The file did not load. Check your connection and try again.');
    return 'failed';
  }
}

/** True when the file went somewhere, so the screen may carry on (close its window, say it is done). */
export const wentOut = (r: SaveResult) => r === 'saved' || r === 'shared';

/** android/.../PrintPagePlugin.java */
type PrintPagePlugin = { print(o: { name: string }): Promise<void> };
let printer: PrintPagePlugin | undefined;

/** Print, or save as PDF. The phone app has no window.print, so it opens the phone's own print window. */
export async function printPage(name: string): Promise<void> {
  if (!Capacitor.isNativePlatform()) return window.print();
  try {
    printer ??= registerPlugin<PrintPagePlugin>('PrintPage');
    await printer.print({ name: phoneFileName(name) });
  } catch (e) {
    console.error('[saveFile] the phone could not print', e);
    toast.error('The print window did not open. Try again.');
  }
}
