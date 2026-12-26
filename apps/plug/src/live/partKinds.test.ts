import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AREAS, partKind } from './partKinds';

const group = (name: string, slug?: string) => partKind(name, slug).group;
describe('what a part looks like', () => {
  it('goes by its name first, then by the area Roam put it in', () => {
    expect(['Front brake pads', 'Rear brake shoe set', 'Brake fluid DOT 4', 'Oil filter', 'Cabin air filter', 'Spark plug', 'Wiper blade', 'Engine oil 5W-30, 4 L', 'Wheel bearing', 'Tyre 175/65R14', 'Radiator hose', 'Brake light bulb'].map((n) => group(n))).toEqual(['brakes', 'brakes', 'brakes', 'filters', 'filters', 'engine', 'lights', 'engine', 'suspension', 'tyres', 'cooling', 'lights']);
    expect([group('Thing', 'elec'), group('Thing', 'body-door'), group('Thing', 'new-one'), group('Thing')]).toEqual(['electrical', 'body', 'other', 'other']);
  });
  it('never finds a word inside another', () => { expect(['Door trim', 'Primer', 'Padlock'].map((n) => group(n))).toEqual(['body', 'other', 'other']); });
  it('has every picture', () => {
    const names = ['oil filter', 'cabin filter', 'fuel filter', 'air filter', 'filter', 'brake fluid', 'brake hose', 'brake', 'spark plug', 'wiper', 'battery', 'fuse', 'clutch', 'coolant', 'belt', 'shock', 'tyre', 'bulb', 'engine oil', 'grease', 'compressor', 'gasket', 'mirror'];
    const icons = [...AREAS, ...names.map((n) => partKind(n))].map((k) => (k.icon.includes('/') ? k.icon : `places/${k.icon}`));
    expect(icons.filter((i) => !existsSync(new URL(`../../public/icons/${i}.svg`, import.meta.url)))).toEqual([]);
  });
});
