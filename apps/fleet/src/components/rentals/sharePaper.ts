/** Opens or shares a rental PDF. The window is opened before the wait, or the browser blocks it. */
import { Capacitor } from '@capacitor/core';
import { toast } from 'sonner';
import { rentalPdf } from '../../services/rentalsService';
import { saveFile } from '../../utils/saveFile';

const say = (e: unknown) => toast.error(e instanceof Error ? e.message : 'The paper did not open. Try again.');
export async function openPaper(path: string, name: string): Promise<void> {
  const phone = Capacitor.isNativePlatform() || window.matchMedia('(max-width: 767px)').matches;
  const w = phone ? null : window.open('', '_blank');
  try {
    const file = await rentalPdf(path, name);
    if (phone) return await give(file);
    if (!w) return void (await saveFile(file.name, file));
    const url = URL.createObjectURL(file);
    w.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 120_000);
  } catch (e) {
    w?.close();
    say(e);
  }
}
async function give(file: File) {
  // The phone app has its own share window (saveFile opens it, and says so if it can't).
  if (!Capacitor.isNativePlatform() && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: file.name });
      return;
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') return;
      // The tap was too long ago to open the share sheet: save the file instead.
    }
  }
  if ((await saveFile(file.name, file)) === 'saved') toast.success(`${file.name} saved to your downloads.`);
}
export async function sharePaper(path: string, name: string): Promise<void> {
  try {
    await give(await rentalPdf(path, name));
  } catch (e) {
    say(e);
  }
}
