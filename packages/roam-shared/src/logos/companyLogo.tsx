/** One company's logo, kept in Dominion → Logos and shown in every app (docs/plans/dominion-logos.md). */
import React, { useEffect, useState, type ReactNode } from 'react';

export type LogoGroup = 'car_maker' | 'bank' | 'gas_station' | 'place' | 'part_brand' | 'ride_app';
export type CompanyLogo = { group: LogoGroup; name: string; aliases: string[]; logo: string | null };

/** "Scotia bank " and "Scotiabank" are the same company. */
export const plainName = (name: string) =>
  name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

export const namesOf = (company: Pick<CompanyLogo, 'name' | 'aliases'>) => [company.name, ...company.aliases].map(plainName).filter(Boolean);

/** The company's logo address, by any of its names. */
export function logoOf(items: CompanyLogo[] | undefined, group: LogoGroup, name: string | null | undefined): string | null {
  const wanted = plainName(name ?? '');
  if (!wanted) return null;
  return items?.find((one) => one.group === group && one.logo && namesOf(one).includes(wanted))?.logo ?? null;
}

/** The logo on a white tile, or `children` when there is none or it can't load (no signal). */
export function LogoTile({ src, size, className = '', children }: { src: string | null; size: number; className?: string; children?: ReactNode }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [src]);
  if (!src || broken) return <>{children}</>;
  return (
    <span
      aria-hidden
      className={className}
      style={{ display: 'inline-flex', flex: 'none', alignItems: 'center', justifyContent: 'center', width: size, height: size, overflow: 'hidden', borderRadius: Math.round(size * 0.28), border: '1px solid rgba(15, 23, 42, 0.12)', background: '#ffffff' }}
    >
      <img src={src} alt="" decoding="async" onError={() => setBroken(true)} style={{ width: '88%', height: '88%', objectFit: 'contain' }} />
    </span>
  );
}
