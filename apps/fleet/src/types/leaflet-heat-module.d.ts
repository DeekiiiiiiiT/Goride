// The heatmap plugin has no types of its own. A plain (non-module) file, so this declares a new module.
declare module 'leaflet.heat' {
  // Side-effect module: extends L with heatLayer (typed in leaflet-heat.d.ts)
  const heat: unknown;
  export default heat;
}
