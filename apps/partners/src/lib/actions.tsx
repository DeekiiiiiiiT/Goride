import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { SectionKey } from './sections';
import type { Member, Move } from './types';

/** The sheets that open over any page. Kept in the browser's history, so Back closes the sheet and reload keeps it. */
export type Action =
  | { do: 'sell'; item?: string; /** What this customer had held. */ hold?: string } | { do: 'swaps'; item: string; /** The shop being sold from. */ shop: string | null; back?: { item?: string } } | { do: 'receive'; item?: string; qty?: number } | { do: 'return'; item?: string; move?: Move } | { do: 'transfer'; item?: string }
  | { do: 'correct'; item: string } | { do: 'faulty'; item: string } | { do: 'archive'; item: string } | { do: 'link'; item: string } | { do: 'ask'; item: string }
  | { do: 'undo'; move: Move } | { do: 'sale'; sale: string } | { do: 'receipt'; sale: string } | { do: 'undo-sale'; sale: string }
  | { do: 'photos'; item: string; at?: number; /** Opens at this one. */ photo?: string } | { do: 'plug-refused'; shop: string; last: boolean } | { do: 'add-front'; shop: string } | { do: 'add-photo'; item: string; /** Opened from the photos: they come back after picking. */ back?: boolean }
  | { do: 'hold-ask'; id: string } | { do: 'hold-no'; id: string }
  | { do: 'hold'; item?: string } | { do: 'hold-open'; id: string } | { do: 'hold-edit'; id: string } | { do: 'let-go'; id: string }
  | { do: 'late'; id: string } | { do: 'late-remove'; id: string }
  | { do: 'businesses' } | { do: 'invite' } | { do: 'role'; member: Member } | { do: 'remove'; member: Member } | { do: 'revoke'; id: string; email: string }
  | { do: 'service'; shop: string; service: string } | { do: 'problem-fee'; shop: string } | { do: 'closed-days'; shop: string }
  | { do: 'job-price'; id: string; /** One being changed. */ job?: string } | { do: 'job-photos'; id: string; /** Left out: of the problem. */ job?: string; at?: number }
  | { do: 'job-time' | 'job-no' | 'job-in' | 'job-ready' | 'job-paid' | 'job-cancel'; id: string }
  | { do: 'section-off'; section: SectionKey } | { do: 'close-business' } | { do: 'close-shop'; id: string; name: string }
  | { do: 'send-list'; supplier: string } | { do: 'supplier'; id?: string; /** Opened from another sheet: that one comes back after saving. */ then?: Action } | { do: 'pick-supplier'; item?: string } | { do: 'morning-alerts' } | { do: 'phone-alerts' }
  | { do: 'labels-many' } | { do: 'count-part'; count: string; shop: string; /** Left out: find it first. */ item?: string; find?: string; /** The shelf being counted, to say when a part is kept elsewhere. */ shelf?: string } | { do: 'count-none'; count: string; shelf: string; items: { id: string; name: string }[] }
  | { do: 'count-finish'; count: string } | { do: 'count-drop'; count: string; counted: number }
  | { do: 'new-price'; item: string } | { do: 'undo-prices'; change: string; parts: number } | { do: 'price-history'; item: string }
  | { do: 'stock-filter' } | { do: 'moves-filter' } | { do: 'sales-dates' } | { do: 'no-cost' } | { do: 'download'; what: 'stock' | 'moves'; /** Before closing the business: everything, and the close sheet comes back. */ closing?: boolean };

export function useActions() {
  const nav = useNavigate(); const loc = useLocation();
  const action = (loc.state as { action?: Action } | null)?.action ?? null;
  const open = useCallback((a: Action) => {
    const now = window.history.state?.usr as { action?: Action; camera?: string } | null; const swap = !!(now?.action || now?.camera);
    nav(window.location.pathname + window.location.search, { state: { action: a }, replace: swap });
  }, [nav]);
  const close = useCallback(() => { if ((window.history.state?.usr as { action?: Action } | null)?.action) nav(-1); }, [nav]);
  return { action, open, close };
}
