/**
 * The phone's own Back button (Android). It does what the person would tap on screen: close what is on top,
 * else the screen's Back arrow, else go to the Dashboard. Returns false there, where Back leaves the app.
 * It works from the page itself, so a new screen needs nothing, as long as:
 *  - everything opened on top has role="dialog", "alertdialog" or "menu", and a Back or Close button, or closes on Escape;
 *  - the screen's Back arrow is a button named "Back", or has data-page-back (PhoneTitle does this);
 *  - Dashboard in the bottom bar has data-home, and aria-current="page" while open.
 * While the "Working…" cover (data-busy-cover) is on top, Back does nothing: leaving would look like a cancel.
 */
const BACK = 'button[aria-label="Back"]:not([disabled]), button[data-page-back]:not([disabled])';
const CLOSE = ['[aria-label="Close"]', '[aria-label="Close dialog"]', '[aria-label="Close drawer"]', '[aria-label="Close kit editor"]', '[data-close]']
  .map((what) => `button${what}:not([disabled])`)
  .join(', ');
const ON_TOP = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';

const shown = (el: Element) => el.getClientRects().length > 0 && (el as HTMLElement).dataset.state !== 'closed';

/** How high an element is stacked: the highest z-index on it or around it. */
function layerOf(el: Element): number {
  let top = 0;
  for (let e: Element | null = el; e; e = e.parentElement) top = Math.max(top, Number.parseInt(getComputedStyle(e).zIndex, 10) || 0);
  return top;
}

export function pressPhoneBack(doc: Document = document): boolean {
  const last = (from: ParentNode, what: string) => [...from.querySelectorAll<HTMLElement>(what)].filter(shown).pop();
  const top = [...doc.querySelectorAll(ON_TOP)]
    .filter(shown)
    .reduce<Element | null>((best, el) => (!best || layerOf(el) >= layerOf(best) ? el : best), null);
  const cover = [...doc.querySelectorAll('[data-busy-cover]')].find(shown);
  if (cover && (!top || layerOf(cover) >= layerOf(top))) return true;
  // Nothing to close and nothing behind it to use ("Update to keep going"): Back leaves the app.
  if (top?.hasAttribute('data-back-leaves')) return false;
  if (top) {
    const out = last(top, BACK) ?? last(top, CLOSE);
    if (out) out.click();
    // No button for it (a menu, a question): Escape. A sheet that is saving stays open either way.
    else (top.contains(doc.activeElement) ? doc.activeElement! : top).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    return true;
  }
  const back = last(doc, BACK);
  if (back) {
    back.click();
    return true;
  }
  const home = last(doc, 'nav [data-home]');
  if (home && home.getAttribute('aria-current') !== 'page') {
    home.click();
    return true;
  }
  return false;
}
