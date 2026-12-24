import React, { useState } from 'react';
import { usePhoneFrame } from './PhoneFrame';

/**
 * A long list on a phone: the first `step` rows, then one "Show more" button that adds as many again.
 * Tablet and desktop get every row, as before.
 */
export function PhoneMore<T>({ rows, step = 6, children }: { rows: T[]; step?: number; children: (rows: T[]) => React.ReactNode }) {
  const phone = usePhoneFrame() !== null;
  const [count, setCount] = useState(step);
  if (!phone || rows.length <= count) return <>{children(rows)}</>;
  return (
    <>
      {children(rows.slice(0, count))}
      <button
        type="button"
        onClick={() => setCount((n) => n + step)}
        className="mt-4 min-h-12 w-full rounded-[14px] border-[1.5px] border-[#d7dbe8] bg-white px-4 text-[15px] font-semibold text-slate-900"
      >
        Show more · {(rows.length - count).toLocaleString('en-US')} left
      </button>
    </>
  );
}
