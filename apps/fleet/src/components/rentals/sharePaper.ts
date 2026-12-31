/** Opens or shares a rental PDF. The window is opened before the wait, or the browser blocks it. */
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
export async function openPaper(path: string, name: string): Promise<void> {
  const phone = window.matchMedia('(max-width: 767px)').matches;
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
