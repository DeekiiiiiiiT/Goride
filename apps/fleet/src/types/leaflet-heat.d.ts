// A module file (it imports), so `declare module 'leaflet'` below ADDS to @types/leaflet instead of replacing it.
import 'leaflet';

declare module 'leaflet' {
  function heatLayer(
    latlngs: Array<[number, number, number?]>,
    options?: Record<string, unknown>,
  ): Layer;
}
