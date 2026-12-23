const HOME = (import.meta.env.VITE_PARTNERS_MEDIA || 'https://media.roamfleet.co').replace(/\/+$/, '');
/** The database keeps names only; the address is made here. */
export const photoUrl = (key: string) => `${HOME}/${key.split('/').map(encodeURIComponent).join('/')}`;
