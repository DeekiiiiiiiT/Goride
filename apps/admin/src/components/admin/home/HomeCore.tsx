/** The turned ring in the middle of Home: everything waiting, split into its two parts. */
const point = (r: number, turn: number) => {
  const a = turn * Math.PI * 2 - Math.PI / 2;
  return `${(200 + Math.cos(a) * r).toFixed(2)} ${(200 + Math.sin(a) * r).toFixed(2)}`;
};
const arc = (from: number, to: number) => `M${point(162, from)}A162 162 0 ${to - from > 0.5 ? 1 : 0} 1 ${point(162, to)}`;
const TEETH = Array.from({ length: 120 }, (_, i) => `M${point(i % 10 ? 188 : 181, i / 120)}L${point(194, i / 120)}`);
const thin = TEETH.filter((_, i) => i % 10).join('');
const thick = TEETH.filter((_, i) => !(i % 10)).join('');

export function HomeCore({ places, vehicles, blank = false }: { places: number | null; vehicles: number | null; blank?: boolean }) {
  const total = places === null || vehicles === null ? null : places + vehicles;
  // Each part keeps a sliver of ring, so one of 200 still shows.
  const share = total ? Math.min(0.94, Math.max(0.06, (places ?? 0) / total)) : 0;
  const both = !!places && !!vehicles;
  return (
    <span className="dv-ring-face">
      <svg viewBox="0 0 400 400" fill="none" aria-hidden>
        <defs>
          <radialGradient id="dv-glow"><stop offset="0" stopColor="#ff5a90" stopOpacity=".34" /><stop offset=".6" stopColor="#7c5cff" stopOpacity=".12" /><stop offset="1" stopColor="#7c5cff" stopOpacity="0" /></radialGradient>
          <linearGradient id="dv-metal" x1="0" y1="0" x2="1" y2="1"><stop stopColor="var(--dv-panel2)" /><stop offset=".5" stopColor="var(--dv-line)" /><stop offset="1" stopColor="var(--dv-panel)" /></linearGradient>
        </defs>
        <circle cx="200" cy="200" r="235" fill="url(#dv-glow)" />
        <g className="dv-turn" stroke="var(--dv-ctl)"><path d={thin} strokeWidth="1.3" /><path d={thick} strokeWidth="2.6" /></g>
        <circle cx="200" cy="200" r="162" stroke="url(#dv-metal)" strokeWidth="31" />
        <circle cx="200" cy="200" r="178" stroke="var(--dv-line)" />
        <circle cx="200" cy="200" r="146" stroke="var(--dv-line)" />
        <g strokeWidth="15" strokeLinecap="round">
          {both ? <><path d={arc(0.018, share - 0.018)} stroke="var(--dv-places)" /><path d={arc(share + 0.018, 0.982)} stroke="var(--dv-vehicles)" /></> : null}
          {total && !both ? <circle cx="200" cy="200" r="162" stroke={places ? 'var(--dv-places)' : 'var(--dv-vehicles)'} /> : null}
        </g>
        <circle cx="200" cy="200" r="134" fill="var(--dv-panel)" stroke="var(--dv-line)" />
        <g className="dv-turn is-back" stroke="var(--dv-line)" strokeWidth="1.5">
          {Array.from({ length: 9 }, (_, i) => <path key={i} transform={`rotate(${i * 40} 200 200)`} d="M200 200C214 160 250 116 306 118" />)}
        </g>
        <circle cx="200" cy="200" r="86" fill="var(--dv-panel)" opacity=".86" />
      </svg>
      <span className={`dv-ring-num${(total ?? 0) > 999 ? ' is-long' : ''}`}>
        {blank ? null : <>{total === null ? '–' : total.toLocaleString('en-US')}<small>{total === null ? 'not loaded' : 'waiting'}</small></>}
      </span>
    </span>
  );
}
