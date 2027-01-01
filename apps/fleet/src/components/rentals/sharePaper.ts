/** Opens or shares a rental PDF. The window is opened before the wait, or the browser blocks it. */
import { Capacitor } from '@capacitor/core';
import { toast } from 'sonner';
import { rentalPdf } from '../../services/rentalsService';

const say = (e: unknown) => toast.error(e instanceof Error ? e.message : 'The paper did not open. Try again.');
function keep(file: File) {
  const url = URL.createObjectURL(file), a = Object.assign(document.createElement('a'), { href: url, download: file.name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
/** The phone app can't save or share the way a browser does: the paper goes to the phone's own share window instead. */
async function handToPhone(file: File): Promise<void> {
  const [{ Directory, Filesystem }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
  const data = await new Promise<string>((done, failed) => {
    const read = new FileReader();
    read.onload = () => done(String(read.result).split(',')[1] ?? '');
    read.onerror = () => failed(new Error('The paper did not open. Try again.'));
    read.readAsDataURL(file);
  });
  // The last paper was handed over long ago: no renter's papers pile up on the phone.
  await Filesystem.rmdir({ path: 'papers', directory: Directory.Cache, recursive: true }).catch(() => undefined /* the first time there is no folder to clear */);
  const { uri } = await Filesystem.writeFile({ path: `papers/${file.name}`, data, directory: Directory.Cache, recursive: true });
  const fault = await Share.share({ title: file.name, files: [uri] }).then(() => null, (e: unknown) => (e instanceof Error ? e.message : 'unknown'));
  // Closing the share window without picking anything is not a fault.
  if (fault !== null && !/cancel/i.test(fault)) throw new Error('The paper did not open. Try again.');
}
export async function openPaper(path: string, name: string): Promise<void> {
  const phone = Capacitor.isNativePlatform() || window.matchMedia('(max-width: 767px)').matches;
  const w = phone ? null : window.open('', '_blank');
  try {
    const file = await rentalPdf(path, name);
    if (phone) return await give(file);
    if (!w) return keep(file);
    const url = URL.createObjectURL(file);
    w.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 120_000);
  } catch (e) {
    w?.close();
    say(e);
  }
}
async function give(file: File) {
  if (Capacitor.isNativePlatform()) return handToPhone(file);
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: file.name });
      return;
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') return;
      // The tap was too long ago to open the share sheet: save the file instead.
    }
  }
  keep(file);
  toast.success(`${file.name} saved to your downloads.`);
}
export async function sharePaper(path: string, name: string): Promise<void> {
  try {
    await give(await rentalPdf(path, name));
  } catch (e) {
    say(e);
  }
}
