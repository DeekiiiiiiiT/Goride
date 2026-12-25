import type { MapShape } from "../world-maps/jamaica-map/jamaicaMapApi";
import { parishPaths } from "./parishPaths";

/**
 * Jamaica drawn from the live parish borders. A picture, not a map to move around: no map service is loaded.
 * With `shade` (0 to 1 by parish name) darker means more. Clicking a parish is a mouse shortcut for the list beside it.
 */
export function ParishMap({ shapes, shade, picked, onPick }: { shapes: MapShape[]; shade?: Record<string, number>; picked?: string; onPick?: (parish: string) => void }) {
  const { width, height, paths } = parishPaths(shapes);
  if (!paths.length) return null;
  return (
    <svg className={`pm-island${shade ? " pm-island-shaded" : ""}`} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Jamaica, ${paths.length} parishes`}>
      {paths.map((parish) => (
        <path key={parish.pcode} d={parish.d} fillRule="evenodd" data-picked={picked === parish.name || undefined} onClick={onPick ? () => onPick(parish.name) : undefined}
          style={shade ? { fill: `color-mix(in srgb, var(--pm-shade1) ${Math.round((shade[parish.name] || 0) * 100)}%, var(--pm-shade0))` } : undefined}>
          {shade ? <title>{parish.name}</title> : null}
        </path>
      ))}
    </svg>
  );
}
