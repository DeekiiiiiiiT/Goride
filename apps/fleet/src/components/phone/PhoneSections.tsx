import React, { useEffect, useRef, useState } from 'react';
import { cn } from '../ui/utils';
import { PhoneFixed, usePhoneFrame } from './PhoneFrame';

/**
 * A long page cut into parts: on a phone one part shows at a time, picked from a row that stays still above it.
 * Tablet and desktop show every part, one under the other, as before.
 */
export function usePhoneSections<T extends string>(label: string, sections: ReadonlyArray<{ id: T; label: string }>) {
  const frame = usePhoneFrame();
  const [current, setCurrent] = useState<T>(sections[0].id);
  const row = useRef<HTMLDivElement>(null);
  const shown = useRef(current);
  const onPhone = frame !== null;
  useEffect(() => {
    if (shown.current === current) return;
    shown.current = current;
    if (!onPhone) return;
    const lists = document.querySelectorAll('[data-frame="scroll"]');
    lists[lists.length - 1]?.scrollTo({ top: 0 });
    row.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [current, onPhone]);
  return {
    show: (id: T) => !frame || current === id,
    go: setCurrent,
    strip: frame ? (
      <PhoneFixed order={5}>
        <div ref={row} role="tablist" aria-label={label} className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]">
          {sections.map((s) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={s.id === current}
              onClick={() => setCurrent(s.id)}
              className={cn(
                'min-h-12 shrink-0 rounded-full px-4 text-[15px] font-semibold',
                s.id === current ? 'bg-gradient-to-r from-[#4f46e5] to-[#0ea5e9] text-white' : 'border border-[#e2e8f0] bg-white text-slate-700',
              )}
            >
              {s.label}
            </button>
          ))}
        </div>
      </PhoneFixed>
    ) : null,
  };
}
