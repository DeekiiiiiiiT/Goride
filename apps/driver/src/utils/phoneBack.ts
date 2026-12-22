/**
 * The phone's own Back button (Android). It does what the driver would tap on screen: close what is on top,
 * else the screen's Back arrow, else go to Home. Returns false on Home, where Back leaves the app.
 */
const shown = (el: Element) => el.getClientRects().length > 0 && (el as HTMLElement).dataset.state !== 'closed';

const BACK = 'button[aria-label="Back"]:not([disabled])';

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
    const back = [...sheet.querySelectorAll<HTMLElement>(BACK)].filter(shown).pop();
    if (back) back.click();
    // Every sheet already closes on Escape, and stays while it is saving. Same rule here.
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
