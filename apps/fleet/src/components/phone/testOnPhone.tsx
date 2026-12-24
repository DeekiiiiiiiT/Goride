import React from 'react';
import { PhoneFrameProvider, usePhoneShell } from './PhoneFrame';

/** Tests: puts the page in a phone-sized window with the frame's slots, so the top-bar icons and fixed parts are drawn. */
export function OnTestPhone({ children }: { children: React.ReactNode }) {
  window.innerWidth = 393;
  window.matchMedia ??= ((q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  return (
    <PhoneFrameProvider>
      <Slots />
      {children}
    </PhoneFrameProvider>
  );
}

function Slots() {
  const { title, onBack, slotRefs } = usePhoneShell();
  return (
    <>
      {onBack ? <button type="button" aria-label="Back" onClick={onBack} /> : null}
      {title ? <h1>{title}</h1> : null}
      <div ref={slotRefs.search} />
      <div ref={slotRefs.actions} />
      <div ref={slotRefs.more} />
      <div ref={slotRefs.fixed} />
      <div ref={slotRefs.footer} />
    </>
  );
}
