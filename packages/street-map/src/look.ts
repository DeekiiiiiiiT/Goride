import { CenteredTextSymbolizer, CircleSymbolizer, GroupSymbolizer, LineLabelSymbolizer, LineSymbolizer, OffsetTextSymbolizer, PolygonSymbolizer, exp, linear, type Feature, type LabelRule, type PaintRule } from 'protomaps-leaflet';

/** The map in Roam Plug's Transit signs look (docs/app-pack/themes/transit-signs): quiet ground, so pins and routes stand out. */
const LIGHT = {
  land: '#eef2f8', built: '#e6ebf4', green: '#d3ecd9', sand: '#f5ecd2', grey: '#e2e7f0', sea: '#b5d6f6', river: '#9cc6ef', house: '#dbe2ee', houseEdge: '#c9d3e3',
  edge: '#c3cede', lane: '#ffffff', big: '#ffffff', bigEdge: '#aab8cd', fast: '#ffdc8a', fastEdge: '#d9a63a', path: '#a3b0c6', rail: '#8f9db5', border: '#7c8aa5',
  town: '#0c1630', street: '#46536e', seaName: '#1d5c97', spot: '#5d6b86', halo: '#ffffff',
};
const DARK: typeof LIGHT = {
  land: '#141d33', built: '#19233c', green: '#17372f', sand: '#3a3425', grey: '#1e2944', sea: '#0c2f58', river: '#15447a', house: '#222e4b', houseEdge: '#2e3c5e',
  edge: '#0a1122', lane: '#34435f', big: '#475878', bigEdge: '#0a1122', fast: '#8a6c2b', fastEdge: '#2b210b', path: '#4d5c7c', rail: '#5c6b8c', border: '#7f90b3',
  town: '#eef3ff', street: '#c3cee4', seaName: '#8fc1f5', spot: '#9fb0cf', halo: '#0a1122',
};
const is = (...kinds: string[]) => (_: number, f: Feature) => kinds.includes(String(f.props.kind));
const fill = (dataLayer: string, color: string, filter?: PaintRule['filter'], minzoom?: number): PaintRule => ({ dataLayer, symbolizer: new PolygonSymbolizer({ fill: color }), filter, minzoom });
type Widths = number[][];
/** `more` is the edge on both sides, in the same units as the road. */
const line = (color: string, widths: Widths, filter: NonNullable<PaintRule['filter']>, more = 0, minzoom?: number): PaintRule => ({ dataLayer: 'roads', minzoom, filter, symbolizer: new LineSymbolizer({ color, width: (z: number) => exp(1.6, widths)(z) + more, lineCap: 'round', lineJoin: 'round' }) });
const FAST: Widths = [[5, 0.8], [11, 2.6], [15, 7], [18, 22]], BIG: Widths = [[8, 0.6], [12, 2], [15, 6], [18, 19]], LANE: Widths = [[12, 0.6], [15, 3.4], [18, 14]], DRIVE: Widths = [[14, 0.5], [16, 2.4], [18, 7]];
const drive = (_: number, f: Feature) => f.props.kind === 'minor_road' && f.props.kind_detail === 'service', lane = (_: number, f: Feature) => ['minor_road', 'other'].includes(String(f.props.kind)) && f.props.kind_detail !== 'service';

function ground(c: typeof LIGHT): PaintRule[] {
  return [
    fill('earth', c.land),
    fill('landuse', c.built, is('residential', 'neighbourhood', 'commercial', 'industrial')),
    fill('landcover', c.green, is('forest', 'grassland')),
    fill('landuse', c.green, is('park', 'forest', 'wood', 'nature_reserve', 'national_park', 'protected_area', 'grass', 'meadow', 'garden', 'golf_course', 'cemetery', 'pitch', 'playground', 'recreation_ground', 'village_green')),
    fill('landuse', c.sand, is('beach', 'sand')),
    fill('landuse', c.grey, is('hospital', 'school', 'university', 'college', 'aerodrome', 'runway', 'taxiway', 'railway', 'pedestrian', 'parking', 'stadium')),
    { dataLayer: 'water', symbolizer: new PolygonSymbolizer({ fill: c.sea }), filter: (_, f) => f.geomType === 3 },
    { dataLayer: 'water', minzoom: 9, symbolizer: new LineSymbolizer({ color: c.river, width: (z: number) => exp(1.6, [[9, 0.5], [18, 9]])(z) }), filter: (_, f) => f.geomType === 2 },
    { dataLayer: 'buildings', minzoom: 15, symbolizer: new PolygonSymbolizer({ fill: c.house, stroke: c.houseEdge, width: 0.6 }) },
    { dataLayer: 'roads', minzoom: 15, filter: is('path'), symbolizer: new LineSymbolizer({ dash: [4, 3], color: c.path, dashColor: c.path, width: 1.4, dashWidth: 1.4 }) },
    { dataLayer: 'roads', minzoom: 11, filter: is('rail'), symbolizer: new LineSymbolizer({ dash: [7, 5], color: c.rail, dashColor: c.rail, width: 1.6, dashWidth: 1.6 }) },
    line(c.edge, DRIVE, drive, 1.4, 16), line(c.edge, LANE, lane, 1.6, 13), line(c.bigEdge, BIG, is('major_road'), 1.8, 10), line(c.fastEdge, FAST, is('highway'), 2, 8),
    line(c.lane, DRIVE, drive, 0, 15), line(c.lane, LANE, lane, 0, 12), line(c.big, BIG, is('major_road'), 0, 7), line(c.fast, FAST, is('highway'), 0, 5),
    { dataLayer: 'boundaries', symbolizer: new LineSymbolizer({ color: c.border, dash: [6, 4], width: 1 }), filter: is('country') },
  ];
}

const NAME = ['name:en', 'name'], TOWN = "'Outfit', system-ui, sans-serif", TEXT = "'Inter', system-ui, sans-serif";
/** What someone would look for by eye. Places Roam Plug has a pin for are left to the pins. */
const SPOTS = ['school', 'college', 'university', 'hospital', 'place_of_worship', 'mall', 'marketplace', 'stadium', 'park', 'townhall', 'courthouse', 'beach', 'museum', 'attraction', 'bus_station', 'aerodrome'];
const CLOSE_SPOTS = ['clinic', 'library', 'supermarket', 'playground', 'cemetery', 'post_office', 'hotel', 'cinema', 'fire_station'];
const rank = (a: Record<string, unknown>, b: Record<string, unknown>) => Number(a.min_zoom ?? 99) - Number(b.min_zoom ?? 99);
const size = (z: number, f?: Feature) => { const big = Number(f?.props.population_rank ?? 0); return big > 9 ? linear([[6, 14], [12, 19]])(z) : big > 6 ? linear([[8, 13], [14, 16]])(z) : 13; };

function names(c: typeof LIGHT): LabelRule[] {
  const street = (kinds: string[], minzoom: number, px: number): LabelRule => ({ dataLayer: 'roads', minzoom, filter: is(...kinds), sort: rank, symbolizer: new LineLabelSymbolizer({ labelProps: NAME, fill: c.street, stroke: c.halo, width: 3, font: `600 ${px}px ${TEXT}` }) });
  return [
    { dataLayer: 'places', maxzoom: 7, filter: is('country'), sort: rank, symbolizer: new CenteredTextSymbolizer({ labelProps: NAME, fill: c.town, stroke: c.halo, width: 3, font: `700 14px ${TOWN}` }) },
    { dataLayer: 'places', minzoom: 7, filter: is('locality'), sort: rank, symbolizer: new CenteredTextSymbolizer({ labelProps: NAME, fill: c.town, stroke: c.halo, width: 3, lineHeight: 1.15, font: (z, f) => `700 ${size(z, f)}px ${TOWN}` }) },
    street(['highway', 'major_road'], 13, 13),
    { dataLayer: 'places', minzoom: 14, filter: is('neighbourhood', 'macrohood'), sort: rank, symbolizer: new CenteredTextSymbolizer({ labelProps: NAME, fill: c.town, stroke: c.halo, width: 3, lineHeight: 1.15, font: `600 13px ${TOWN}` }) },
    street(['minor_road', 'other'], 16, 12),
    { dataLayer: 'pois', minzoom: 16, filter: (z, f) => Boolean(f.props.name) && (SPOTS.includes(String(f.props.kind)) || (z > 16 && CLOSE_SPOTS.includes(String(f.props.kind)))), sort: rank, symbolizer: new GroupSymbolizer([new CircleSymbolizer({ radius: 3, fill: c.spot, stroke: c.halo, width: 1.5 }), new OffsetTextSymbolizer({ labelProps: NAME, fill: c.spot, stroke: c.halo, width: 3, offsetX: 7, offsetY: 5, lineHeight: 1.15, maxLineChars: 16, font: `500 12px ${TEXT}` })]) },
    { dataLayer: 'water', filter: (_, f) => f.geomType === 1, symbolizer: new CenteredTextSymbolizer({ labelProps: NAME, fill: c.seaName, lineHeight: 1.3, font: `italic 600 13px ${TEXT}` }) },
  ];
}
export const lookFor = (dark: boolean, places = true) => { const c = dark ? DARK : LIGHT; return { paintRules: ground(c), labelRules: names(c).filter((r) => places || r.dataLayer !== 'places') }; };
