import React, { useMemo, useState } from 'react';
import { Check, Search } from 'lucide-react';
import { PHONE_COUNTRIES, flagEmoji, type PhoneCountry } from '../../../utils/phoneCountries';
import { Sheet } from '../OpeningKit';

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
    if (!q) return PHONE_COUNTRIES;
    return PHONE_COUNTRIES.filter(c => c.name.toLowerCase().includes(q) || c.dial.startsWith(q) || c.iso2.toLowerCase() === q);
  }, [query]);

  return (
    <Sheet
      open={open}
      onOpenChange={o => {
        if (!o) setQuery('');
        onOpenChange(o);
      }}
      title="Choose your country"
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
