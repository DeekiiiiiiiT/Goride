import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { cx, Icon, Thing, type ThingName } from './kit';

export type Light = 'ok' | 'low' | 'out' | 'off';
const LIGHT: Record<Light, string> = { ok: 'bg-[#1fa463]', low: 'bg-[#f59e0b]', out: 'bg-[#f0455f]', off: 'bg-[#9aa0c3]' };
export type Station = { key: string; thing?: ThingName; icon?: string; label: string; value: ReactNode; light?: Light; to?: string };
/** The wall board: stops on the yellow line, each with its light. Across on a big screen, down on a phone. `numbers`: big numbers, always across. */
export function Board({ label, stations, numbers }: { label: string; stations: Station[]; numbers?: boolean }) {
  const down = !numbers;
  return (
    <section aria-label={label} className="hero px-4 py-3 md:px-6 md:py-6">
      <ul className={cx('relative flex before:absolute before:rounded-full before:bg-signal before:content-[\'\']', down ? 'flex-col before:bottom-7 before:left-[13px] before:top-7 before:w-1 md:flex-row md:before:bottom-auto md:before:left-[8%] md:before:right-[8%] md:before:top-[74px] md:before:h-1 md:before:w-auto' : 'before:left-[12%] before:right-[12%] before:top-[26px] before:h-1 md:before:top-[30px]')}>
        {stations.map((s, i) => {
          const light = s.light ? <span aria-hidden="true" className="relative grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white"><span className={cx('light-on h-4 w-4 rounded-full', LIGHT[s.light])} style={{ animationDelay: `${i * 110}ms` }} /></span> : null;
          const look = cx('relative flex min-w-0 rounded-2xl focus-visible:outline-signal', down ? 'min-h-14 items-center gap-3 md:min-h-0 md:flex-col md:gap-3 md:px-1 md:py-2 md:text-center' : 'flex-col items-center gap-2 py-2 text-center', s.to && 'hover:bg-white/10');
          const inside = numbers
            ? <><span className="grid h-10 w-10 place-items-center rounded-full bg-white text-[#2a248c] md:h-12 md:w-12"><Icon name={s.icon!} size={24} /></span><span className="num text-[26px] font-extrabold leading-none md:text-[34px]">{s.value}</span><span className="text-[13px] md:text-[15px]">{s.label}</span></>
            : <><span className="contents md:hidden">{light}</span>{s.thing ? <Thing name={s.thing} size={44} /> : <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[14px] bg-white/15"><Icon name={s.icon!} size={24} /></span>}<span className="hidden md:block">{light}</span><span className="min-w-0 flex-1 font-semibold md:flex-none">{s.label}</span><span className="num shrink-0 text-[15px] font-bold max-md:max-w-[45%] max-md:text-right md:-mt-2 md:text-signal">{s.value}</span></>;
          return <li key={s.key} data-testid={`stop-${s.key}`} data-light={s.light} className="min-w-0 md:flex-1 max-md:[&:not(.across)]:flex-initial" style={numbers ? { flex: 1 } : undefined}>{s.to ? <Link to={s.to} className={look}>{inside}</Link> : <div className={look}>{inside}</div>}</li>;
        })}
      </ul>
    </section>
  );
}
/** A number with its picture. */
export const NumberCard = ({ thing, n, label }: { thing: ThingName; n: string; label: string }) => <div className="card flex items-center gap-4 p-4 max-md:flex-col max-md:items-start max-md:gap-2 md:p-5"><Thing name={thing} size={52} /><span className="min-w-0"><span className="num block text-[28px] font-extrabold leading-none">{n}</span><span className="text-[14px] text-muted">{label}</span></span></div>;
/** A thick rounded bar. Nothing known yet: a dot. */
export const Bar = ({ part, className }: { part: number | null; className?: string }) => <span aria-hidden="true" className={cx('block h-3 overflow-hidden rounded-full bg-raised', className)}><span className="grow-in block h-full min-w-3 rounded-full bg-primary" style={{ width: part === null ? 12 : `${Math.max(3, Math.min(100, part * 100))}%` }} /></span>;
