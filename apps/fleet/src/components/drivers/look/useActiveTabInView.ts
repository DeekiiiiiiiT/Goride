import { useEffect, useRef } from 'react';

/**
 * Phone tab rows scroll sideways. Keep the chosen tab on screen (Stitch shows it in view),
 * on first paint and whenever the chosen tab changes. Only the row scrolls, never the page.
 * Put the returned ref on an element that wraps the [role=tablist].
 */
export function useActiveTabInView<T extends HTMLElement = HTMLDivElement>() {
  const ref = useRef<T>(null);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const list = root.querySelector<HTMLElement>('[role="tablist"]');
    if (!list) return;

    const reveal = () => {
      if (list.scrollWidth <= list.clientWidth) return;
      const tab = list.querySelector<HTMLElement>('[role="tab"][data-state="active"]');
      if (!tab) return;
      const left = tab.getBoundingClientRect().left - list.getBoundingClientRect().left + list.scrollLeft;
      const right = left + tab.offsetWidth;
      if (left < list.scrollLeft) list.scrollLeft = Math.max(0, left - 16);
      else if (right > list.scrollLeft + list.clientWidth) list.scrollLeft = right - list.clientWidth + 16;
    };

    reveal();
    const observer = new MutationObserver(reveal);
    observer.observe(list, { subtree: true, attributes: true, attributeFilter: ['data-state'] });
    // The tabs get wider when the app's own letters arrive.
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(reveal);
    for (const tab of list.children) sizes?.observe(tab);
    return () => {
      observer.disconnect();
      sizes?.disconnect();
    };
  }, []);

  return ref;
}
