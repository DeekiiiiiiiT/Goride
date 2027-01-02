/**
 * Fleet Admin on a phone: one top bar (☰ or ←, the page title, one ⋯ action), set by the page.
 * Drawn for the Gas cards page (docs/stitch/jaa-pull-fleet-admin-phone-prompt.txt); every page gets the bar.
 */
import React, { createContext, useContext, useEffect, useState } from 'react';

export const useIsPhone = () => useNarrower(768);
/** The screen is narrower than this. */
export function useNarrower(than: number): boolean {
  const query = `(max-width: ${than - 1}px)`;
  const [phone, setPhone] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setPhone(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return phone;
}

export type PhoneBar = { title?: string; onBack?: () => void; action?: React.ReactNode } | null;

const Ctx = createContext<{ bar: PhoneBar; setBar: (b: PhoneBar) => void }>({ bar: null, setBar: () => {} });

export function PhoneBarProvider({ children }: { children: React.ReactNode }) {
  const [bar, setBar] = useState<PhoneBar>(null);
  return <Ctx.Provider value={{ bar, setBar }}>{children}</Ctx.Provider>;
}

export const usePhoneBarValue = () => useContext(Ctx).bar;

/** A page sets its phone bar while it is shown. */
export function usePhoneBar(bar: PhoneBar, deps: React.DependencyList) {
  const { setBar } = useContext(Ctx);
  useEffect(() => {
    if (!bar) return; // a page with nothing to say leaves the bar to the part inside it
    setBar(bar);
    return () => setBar(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
