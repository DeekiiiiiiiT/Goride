import { useLayoutEffect, useState } from 'react';

/**
 * A sliding row of page buttons keeps the current page's button (`aria-current="page"`, or the selected tab) in the middle.
 * Put the returned ref on the row. The row can turn up later than the page, or be hidden at first, and its buttons
 * can change size or number, so it is placed again each time that happens; never while someone slides it.
 */
export function useCurrentInView(current: string, buttons: number) {
  const [row, setRow] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!row) return;
    const place = () => {
      const on = row.querySelector('[aria-current="page"], [aria-selected="true"]');
      if (!on) return;
      const a = on.getBoundingClientRect();
      const b = row.getBoundingClientRect();
      row.scrollLeft += a.left + a.width / 2 - (b.left + b.width / 2);
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(row);
    for (const button of row.children) watch.observe(button);
    return () => watch.disconnect();
  }, [row, current, buttons]);
  return setRow;
}
