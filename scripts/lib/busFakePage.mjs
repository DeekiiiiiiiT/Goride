/**
 * A made-up bus company page, laid out like JUTC's own, with invented buses and stops (docs/plans/jutc-buses.md).
 * For the checks only. The real page is never kept in this repo, and a test copy never calls the real site.
 */
/** stops: { key: { name, area, lat, lng } }. buses: { id, name, stops: [key], cash, card, c1, c2, type }. */
export function busPage(stops, buses) {
  const list = Object.fromEntries(Object.entries(stops).map(([k, s]) => [k, { id: k, name: s.name, area: s.area, aliases: [], lat: s.lat, lng: s.lng }]));
  const money = (n) => (n === undefined || n === null ? '-' : typeof n === 'string' ? n : `$${n}`);
  const raw = buses.map((b) => ({ id: b.id, displayName: b.name ?? 'A \u2192 B', stops: b.stops, fares: { c1: money(b.c1), c2: money(b.c2), adultSmart: money(b.card), adultCash: money(b.cash) }, frequency: '', hours: '', depot: 'Yard', routeType: b.type ?? 'Regular Route', schedulePdf: '' }));
  return `<html><head><script>var a = "};";</script></head><body><h1>Buses</h1><script>\nconst stops = ${JSON.stringify(list)};\nconst routesData = (function() {\n  var raw = ${JSON.stringify(raw)};\n  return raw;\n})();\n</script></body></html>`;
}
