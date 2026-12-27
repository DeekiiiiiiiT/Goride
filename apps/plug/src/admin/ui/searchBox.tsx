import { useEffect, useRef, useState } from 'react';
import { useDelayed } from '../lib/device';
import { cx, Icon } from './kit';

/** Search words live in the address; what's typed goes there a moment later. */
export function SearchBox({ label, value, onValue, className, focus, wait = 300 }: { label: string; value: string; onValue: (v: string) => void; className?: string; focus?: boolean; wait?: number }) {
  const [q, setQ] = useState(value); const typed = useDelayed(q, wait); const last = useRef(value); const box = useRef<HTMLInputElement>(null);
  useEffect(() => { if (focus) box.current?.focus(); }, [focus]);
  useEffect(() => { if (typed.trim() !== last.current) { last.current = typed.trim(); onValue(typed.trim()); } }, [typed]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (value !== last.current) { last.current = value; setQ(value); } }, [value]);
  return <div role="search" className={cx('relative min-w-0', className)}><Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" /><input ref={box} type="search" autoComplete="off" aria-label={label} placeholder={label} value={q} onChange={(e) => setQ(e.target.value)} className="field !pl-11 !pr-12" />{q ? <button type="button" aria-label="Clear" onClick={() => { setQ(''); last.current = ''; onValue(''); box.current?.focus(); }} className="absolute right-0 top-0 grid h-12 w-12 place-items-center rounded-xl text-muted hover:text-primary"><Icon name="close" /></button> : null}</div>;
}
