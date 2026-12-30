/**
 * Address for the public OSRM map-matching server.
 * It is someone else's server, so it gets only what matching needs: points rounded to about a
 * metre and seconds since the first point. No real clock times, no driver, trip or company.
 */
export function osrmMatchUrl(points: ReadonlyArray<{ lat: unknown; lon: unknown; timestamp: unknown }>): string {
  const round = (value: unknown) => Number(Number(value).toFixed(5));
  const second = (value: unknown) => Math.floor(Number(value) / 1000);
  const start = points.length ? second(points[0].timestamp) : 0;
  const coords = points.map((p) => `${round(p.lon)},${round(p.lat)}`).join(";");
  const seconds = points.map((p) => second(p.timestamp) - start).join(";");
  // 60 m forgives ordinary GPS drift.
  const radiuses = points.map(() => "60").join(";");
  return `https://router.project-osrm.org/match/v1/driving/${coords}?timestamps=${seconds}&radiuses=${radiuses}` +
    "&overview=full&geometries=geojson&steps=false";
}
