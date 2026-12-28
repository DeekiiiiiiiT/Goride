/** Google Street View at a spot, for a new tab: to recognise the place only. Nothing of Google's comes back to us. */
export const streetViewUrl = (lat: number, lng: number): string => `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${encodeURIComponent(`${lat},${lng}`)}`;
