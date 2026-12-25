import type { MapShape } from "../world-maps/jamaica-map/jamaicaMapApi";

const WIDTH = 400;

/** Turn the parish borders into flat outlines that fill a 400-wide picture. */
export function parishPaths(shapes: MapShape[]): { width: number; height: number; paths: { pcode: string; name: string; d: string }[] } {
  const parishes = shapes.filter((shape) => shape.admin_level === 1).map((shape) => ({
    pcode: shape.pcode,
    name: shape.name,
    rings: (shape.rings || []).map((ring) => (ring.polygon || []).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))).filter((ring) => ring.length > 2),
  })).filter((parish) => parish.rings.length);
  let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity;
  for (const parish of parishes) for (const ring of parish.rings) for (const p of ring) {
    west = Math.min(west, p.lng); east = Math.max(east, p.lng);
    south = Math.min(south, p.lat); north = Math.max(north, p.lat);
  }
  if (!(east > west) || !(north > south)) return { width: WIDTH, height: 0, paths: [] };
  const squeeze = Math.cos(((south + north) / 2) * Math.PI / 180);
  const scale = WIDTH / ((east - west) * squeeze);
  const spot = (p: { lat: number; lng: number }) => `${((p.lng - west) * squeeze * scale).toFixed(1)},${((north - p.lat) * scale).toFixed(1)}`;
  return {
    width: WIDTH,
    height: Math.round((north - south) * scale),
    paths: parishes.map((parish) => ({ pcode: parish.pcode, name: parish.name, d: parish.rings.map((ring) => `M${ring.map(spot).join("L")}Z`).join("") })),
  };
}
