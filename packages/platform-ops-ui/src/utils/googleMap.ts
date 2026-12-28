/** The normal Google map with a pin at a spot, for a new tab: to look around and recognise the place only. Nothing of Google's comes back to us. */
export const googleMapUrl = (lat: number, lng: number): string => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}`;
