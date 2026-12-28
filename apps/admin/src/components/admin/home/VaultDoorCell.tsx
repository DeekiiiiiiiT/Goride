import type { CSSProperties } from 'react';
import { Car, Coins, Database, Fuel, Map as MapIcon, MapPinCheck, type LucideIcon } from 'lucide-react';

const LOOK: Record<string, { icon: LucideIcon; color: string }> = {
  stations: { icon: Fuel, color: '--dv-stations' },
  tolls: { icon: Coins, color: '--dv-tolls' },
  maps: { icon: MapIcon, color: '--dv-places' },
  vehicles: { icon: Car, color: '--dv-vehicles' },
  places: { icon: MapPinCheck, color: '--dv-quality' },
};
export const datasetLook = (dataset: string | undefined) => LOOK[dataset ?? ''] ?? { icon: Database, color: '--dv-muted' };

/** One kind of data on Home: a small vault door. Its score is the lit part of the dial's rim. */
export function VaultDoorCell({
  dataset, label, score, detail, index, wide, blank = false, onOpen,
}: {
  dataset: string;
  label: string;
  score: number | null | undefined;
  detail?: string | null;
  index: number;
  wide: boolean;
  blank?: boolean;
  onOpen?: () => void;
}) {
  const { icon: Icon, color } = datasetLook(dataset);
  const scored = typeof score === 'number';
  const sub = blank ? null : detail ?? (scored ? null : 'Not scored yet');
  const body = (
    <>
      <span className="dv-cell-in" aria-hidden />
      <span className="dv-cell-door">
        <span className="dv-dial">
          <svg viewBox="0 0 66 66" fill="none" strokeWidth="4" aria-hidden>
            <circle cx="33" cy="33" r="30" stroke="color-mix(in srgb, var(--dv-text) 14%, transparent)" />
            {scored && score > 0 ? <circle cx="33" cy="33" r="30" stroke="var(--c)" strokeLinecap="round" pathLength="100" strokeDasharray={`${Math.min(100, score)} 100`} /> : null}
          </svg>
          <b>{blank ? '' : scored ? Math.round(score) : '–'}</b>
        </span>
        <span className="dv-cell-name"><Icon aria-hidden />{label}{sub ? <small>{sub}</small> : null}</span>
      </span>
    </>
  );
  const props = {
    className: `dv-cell${wide ? ' is-wide' : ''}`,
    style: { '--c': scored || blank ? `var(${color})` : 'var(--dv-muted)', '--i': index } as CSSProperties,
  };
  if (blank) return <span {...props}>{body}</span>;
  return (
    <button type="button" {...props} data-testid={`home-door-${dataset}`} aria-label={`${label}: ${scored ? `score ${Math.round(score)}` : 'not scored yet'}${detail ? `, ${detail}` : ''}`} onClick={onOpen}>
      {body}
    </button>
  );
}
