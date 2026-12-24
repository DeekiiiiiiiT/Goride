/**
 * Windowed list for long driver tables via @tanstack/react-virtual.
 * Keeps the ContentVisibilityList Props API while only mounting visible rows.
 */
import React, { useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { usePhoneFrame } from '../phone/PhoneFrame';
import { PhoneMore } from '../phone/PhoneMore';

type Props<T> = {
  items: T[];
  estimateRowPx?: number;
  className?: string;
  maxHeightPx?: number;
  /** 'hidden' when an outer box already scrolls sideways (lined-up header + rows). */
  overflowX?: 'auto' | 'hidden';
  renderRow: (item: T, index: number) => React.ReactNode;
  getKey: (item: T, index: number) => string;
};

/** Below this size, virtualization costs more than it saves and breaks jsdom (0px viewport). */
export const VIRTUALIZE_MIN_ITEMS = 40;

/** Header box style that lines up with virtualized rows (they reserve a scrollbar gutter). */
export function headerGutterStyle(itemCount: number): React.CSSProperties | undefined {
  return itemCount >= VIRTUALIZE_MIN_ITEMS ? { overflowY: 'hidden', scrollbarGutter: 'stable' } : undefined;
}

export function ContentVisibilityList<T>({
  items,
  estimateRowPx = 44,
  className,
  maxHeightPx = 480,
  overflowX = 'auto',
  renderRow,
  getKey,
}: Props<T>) {
  const parentRef = useRef<HTMLDivElement>(null);
  // A phone never gets a list that scrolls inside the page: it shows a few and a "Show more" button.
  const phone = usePhoneFrame() !== null;
  const shouldVirtualize = !phone && items.length >= VIRTUALIZE_MIN_ITEMS;

  const virtualizer = useVirtualizer({
    count: shouldVirtualize ? items.length : 0,
    getScrollElement: () => parentRef.current,
    estimateSize: () => estimateRowPx,
    overscan: 8,
    getItemKey: (index) => getKey(items[index], index),
    // jsdom / pre-layout: give a non-zero viewport so rows mount when virtualizing.
    initialRect: { width: 800, height: maxHeightPx },
  });

  if (!shouldVirtualize) {
    return (
      <PhoneMore rows={items} step={10}>
        {(rows) => (
          <div className={className} role="list" data-virtualized="0">
            {rows.map((item, index) => (
              <div key={getKey(item, index)} role="listitem" data-index={index}>
                {renderRow(item, index)}
              </div>
            ))}
          </div>
        )}
      </PhoneMore>
    );
  }

  return (
    <div
      ref={parentRef}
      className={className}
      style={{ maxHeight: maxHeightPx, overflowY: 'auto', overflowX, ...(overflowX === 'hidden' ? { scrollbarGutter: 'stable' as const } : {}) }}
      role="list"
      data-virtualized="1"
    >
      <div
        style={{
          height: `${virtualizer.getTotalSize()}px`,
          width: '100%',
          position: 'relative',
        }}
      >
        {virtualizer.getVirtualItems().map((virtualRow) => {
          const item = items[virtualRow.index];
          return (
            <div
              key={virtualRow.key}
              role="listitem"
              data-index={virtualRow.index}
              ref={virtualizer.measureElement}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                transform: `translateY(${virtualRow.start}px)`,
              }}
            >
              {renderRow(item, virtualRow.index)}
            </div>
          );
        })}
      </div>
    </div>
  );
}
