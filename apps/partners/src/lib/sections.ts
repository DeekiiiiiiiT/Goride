import type { Membership } from './types';

/** What a business does on Roam Plug. The rest are named so people know they're coming. */
export type SectionKey = 'auto_parts' | 'mechanics';
/** checking: Roam hasn't answered. no: Roam refused, with why. on: approved, so customers see it. */
export type SectionState = { state: 'off' | 'checking' | 'no' | 'on'; why: string | null };
export const SECTIONS: { key: SectionKey; name: string; pick: string; icon: string }[] = [
  { key: 'mechanics', name: 'Mechanics', pick: 'Mechanic or tyre shop', icon: 'build' }, { key: 'auto_parts', name: 'Auto parts', pick: 'Auto parts store', icon: 'album' },
];
export const SOON = [{ name: 'Facilities', icon: 'apartment' }, { name: 'Online services', icon: 'laptop_mac' }];
/** A device can still hold the answer of an older server, which only says on or off. */
export const stateOf = (b: Pick<Membership, 'sections' | 'sectionStates'>, key: SectionKey): SectionState => b.sectionStates?.[key] ?? { state: b.sections[key] ? 'on' : 'off', why: null };
export const does = (b: Pick<Membership, 'sections' | 'sectionStates'>, key: SectionKey) => stateOf(b, key).state !== 'off';
/** Said before a shop is made. The switch is on the shop's own page afterwards. */
export const plugLine = (parts: boolean, garage: boolean) => `Customers see this shop${parts && garage ? ", its services, prices and what's in stock" : garage ? ', its services and prices' : ", its prices and what's in stock"} on Roam Plug. You can turn it off.`;

export type GarageStep = { key: 'business' | 'map' | 'hours' | 'phone' | 'photo' | 'mechanics' | 'services' | 'orders'; state: 'done' | 'waiting' | 'no' | 'todo'; why: string | null };
/** `fix`: the button for the next thing to do. Nothing to press while Roam checks. */
export const STEPS: Record<GarageStep['key'], { name: string; icon: string; fix?: string }> = {
  business: { name: 'Business approved', icon: 'storefront' }, map: { name: 'Shop on the map', icon: 'location_on', fix: 'Put your shop on the map' }, hours: { name: 'Opening hours', icon: 'schedule', fix: 'Set your opening hours' },
  phone: { name: 'Phone number', icon: 'call', fix: 'Add a phone number' }, photo: { name: 'Photo of the shop front', icon: 'photo_camera', fix: 'Add a photo of the shop front' }, mechanics: { name: 'Mechanics approved', icon: 'build', fix: 'Open Sections' },
  services: { name: 'Your services and prices', icon: 'handyman', fix: 'Set your services' }, orders: { name: 'Take orders', icon: 'receipt_long', fix: 'Take orders' },
};
