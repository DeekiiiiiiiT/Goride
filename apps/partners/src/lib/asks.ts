import type { Ask, AskReason, Item } from './types';

/** Parts Roam was asked to list (plan §16.18). */
export const askReason: Record<AskReason, string> = { number_not_found: 'Number not found', not_a_car_part: 'Not a car part', wrong_maker: 'Wrong maker' };
export type AskGroup = { state: Ask['state']; name: string; asks: Ask[] };
const NAMES: [Ask['state'], string][] = [['added', 'Ready to link'], ['waiting', 'Waiting'], ['no', "Can't be added"]];
/** Ready to link first. Empty groups are left out. */
export const groupAsks = (asks: Ask[]): AskGroup[] => NAMES.map(([state, name]) => ({ state, name, asks: asks.filter((a) => a.state === state) })).filter((g) => g.asks.length);

export type AskForm = { name: string; maker: string; partNumber: string; car: string };
export const askForm = (i: Pick<Item, 'name' | 'brand' | 'partNumber' | 'ask'>): AskForm => (i.ask ? { name: i.ask.name, maker: i.ask.maker, partNumber: i.ask.partNumber, car: i.ask.car ?? '' } : { name: i.name, maker: i.brand ?? '', partNumber: i.partNumber ?? '', car: '' });
export function askProblems(f: AskForm): Partial<Record<keyof AskForm, string>> {
  const p: Partial<Record<keyof AskForm, string>> = {};
  if (!f.name.trim()) p.name = 'Enter what the part is.';
  if (!f.maker.trim()) p.maker = 'Enter who makes it.';
  if (!/\d/.test(f.partNumber) || f.partNumber.replace(/[^a-z0-9]/gi, '').length < 3) p.partNumber = 'Enter the number on the part or its box.';
  return p;
}
