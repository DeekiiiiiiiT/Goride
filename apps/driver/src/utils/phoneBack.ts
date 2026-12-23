/**
 * The phone's own Back button (Android). It does what the driver would tap on screen: close what is on top,
 * else the screen's Back arrow, else go to Home. Returns false on Home, where Back leaves the app.
 */
const shown = (el: Element) => el.getClientRects().length > 0 && (el as HTMLElement).dataset.state !== 'closed';

const BACK = 'button[aria-label="Back"]:not([disabled])';
const CLOSE = 'button[aria-label="Close"]:not([disabled])';

/** How high an element is stacked: the highest z-index on it or around it. */
function layerOf(el: Element): number {
  let top = 0;
  for (let e: Element | null = el; e; e = e.parentElement) top = Math.max(top, Number.parseInt(getComputedStyle(e).zIndex, 10) || 0);
  return top;
}

export function pressPhoneBack(doc: Document = document): boolean {
  const sheet = [...doc.querySelectorAll('[role="dialog"], [role="alertdialog"]')]
    .filter(shown)
    .reduce<Element | null>((top, el) => (!top || layerOf(el) >= layerOf(top) ? el : top), null);

  if (sheet) {
    const tap = (what: string) => [...sheet.querySelectorAll<HTMLElement>(what)].filter(shown).pop();
    const out = tap(BACK) ?? tap(CLOSE);
    if (out) out.click();
    // No button for it (a tip, a question): Escape. A sheet that is saving stays open either way.
    else {
      const from = sheet.contains(doc.activeElement) ? doc.activeElement! : sheet;
      from.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    }
    return true;
  }

  const back = [...doc.querySelectorAll<HTMLElement>(BACK)].filter(shown).pop();
  if (back) {
    back.click();
    return true;
  }

  const home = [...doc.querySelectorAll<HTMLElement>('nav button[data-home]')].filter(shown).pop();
  if (home && home.getAttribute('aria-current') !== 'page') {
    home.click();
    return true;
  }
  return false;
}
