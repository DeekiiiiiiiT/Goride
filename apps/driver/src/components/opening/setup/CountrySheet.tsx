import React, { useMemo, useState } from 'react';
import { Check, Search } from 'lucide-react';
import { PHONE_COUNTRIES, flagEmoji, type PhoneCountry } from '../../../utils/phoneCountries';
import { Sheet } from '../OpeningKit';

/** Shown first (after the driver's own country) when nothing is typed: where most Roam drivers' numbers come from. */
const COMMON_ISO2 = ['JM', 'US', 'CA', 'TT', 'GB'];

export function CountrySheet({
  open,
  onOpenChange,
  selected,
  onSelect,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selected: PhoneCountry;
  onSelect: (c: PhoneCountry) => void;
}) {
  const [query, setQuery] = useState('');
  const list = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^\+/, '');
    if (!q) {
      const pinned = [selected.iso2, ...COMMON_ISO2.filter(i => i !== selected.iso2)]
        .map(i => PHONE_COUNTRIES.find(c => c.iso2 === i))
        .filter((c): c is PhoneCountry => Boolean(c));
      const pinnedIso = new Set(pinned.map(c => c.iso2));
      return [...pinned, ...PHONE_COUNTRIES.filter(c => !pinnedIso.has(c.iso2))];
    }
    return PHONE_COUNTRIES.filter(c => c.name.toLowerCase().includes(q) || c.dial.startsWith(q) || c.iso2.toLowerCase() === q);
  }, [query, selected.iso2]);

  return (
    <Sheet
      open={open}
      onOpenChange={o => {
        if (!o) setQuery('');
        onOpenChange(o);
      }}
      title="Choose your country"
      className="ro-sheet--half"
    >
      <div className="ro-search">
        <Search size={18} aria-hidden />
        <input
          className="ro-input"
          type="search"
          aria-label="Search country or code"
          placeholder="Search country or code"
          value={query}
          onChange={e => setQuery(e.target.value)}
        />
      </div>
      <ul className="ro-list" role="listbox" aria-label="Countries">
        {list.map(c => {
          const isSel = c.iso2 === selected.iso2;
          return (
            <li key={c.iso2}>
              <button
                type="button"
                role="option"
                aria-selected={isSel}
                className="ro-list__row"
                onClick={() => {
                  onSelect(c);
                  setQuery('');
                  onOpenChange(false);
                }}
              >
                <span className="ro-list__flag" aria-hidden>
                  {flagEmoji(c.iso2)}
                </span>
                {c.name}
                <span className="ro-list__dial">+{c.dial}</span>
                {isSel && <Check size={20} aria-hidden style={{ color: 'var(--ro-link)' }} />}
              </button>
            </li>
          );
        })}
        {list.length === 0 && (
          <li className="ro-helper" style={{ padding: '16px 8px' }}>
            No country matches “{query}”. Try another name or code.
          </li>
        )}
      </ul>
    </Sheet>
  );
}
