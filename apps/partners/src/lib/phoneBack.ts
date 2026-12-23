/**
 * Android's Back button: closes what is on top, else goes to the page before, else to Home. Returns false where Back leaves
 * the app: on Home and on the sign-in page. (Same idea as Driver's utils/phoneBack.ts; here pages live in the history.)
 */
const shown = (el: Element) => el.getClientRects().length > 0 && (el as HTMLElement).dataset.state !== 'closed';
const layer = (el: Element) => { let top = 0; for (let e: Element | null = el; e; e = e.parentElement) top = Math.max(top, Number.parseInt(getComputedStyle(e).zIndex, 10) || 0); return top; };

export function pressBack(go: (path: string) => void): boolean {
  const top = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], [role="menu"]')].filter(shown)
    .reduce<Element | null>((t, el) => (!t || layer(el) >= layer(t) ? el : t), null);
  if (top) {
    const close = [...top.querySelectorAll<HTMLElement>('button[aria-label="Close"]:not([disabled])')].filter(shown).pop();
    // A menu or a tip has no button for it: Escape. A sheet that is saving stays open either way.
    if (close) close.click(); else (top.contains(document.activeElement) ? document.activeElement! : top).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    return true;
  }
  const at = window.location.pathname;
  if (at === '/' || at === '/sign-in') return false;
  if ((window.history.state as { idx?: number } | null)?.idx) window.history.back();
  else {
    // Opened from a link: the page's own back arrow knows its parent.
    const arrow = [...document.querySelectorAll<HTMLElement>('button[aria-label^="Back"]:not([disabled])')].filter(shown).pop();
    if (arrow) arrow.click(); else go('/');
  }
  return true;
}
