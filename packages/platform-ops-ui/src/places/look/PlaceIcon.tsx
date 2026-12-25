import type { CSSProperties } from "react";
import { Shapes } from "lucide-react";
import { iconUrl } from "./placeIcons";

const SIZE = { peek: [28, 18], small: [36, 22], row: [44, 28], card: [44, 28], type: [56, 36], hero: [72, 48] } as const;

/** A colour picture on a soft tile in its group's colour. Always sits beside its name, so it is hidden from screen readers. */
export function PlaceIcon({ name, colour, size = "row" }: { name: string | null; colour?: string; size?: keyof typeof SIZE }) {
  const [tile, icon] = SIZE[size];
  const style = { width: tile, height: tile, ...(colour ? { "--pm-group": colour } : {}) } as CSSProperties;
  return (
    <span className={`pm-tile pm-tile-${size}${name ? "" : " pm-tile-none"}`} style={style} title={name ? undefined : "No icon yet"} aria-hidden="true">
      {name ? <img src={iconUrl(name)} alt="" width={icon} height={icon} /> : <Shapes size={Math.round(icon * 0.8)} />}
    </span>
  );
}
