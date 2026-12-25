const HOME = (import.meta.env.VITE_PARTNERS_MEDIA || 'https://media.roamfleet.co').replace(/\/+$/, '');
/** The server sends file names only; the address is made here. */
export const photoUrl = (key: string) => `${HOME}/${key.split('/').map(encodeURIComponent).join('/')}`;
export type ShopPhoto = { big: string; small: string; width: number; height: number };
