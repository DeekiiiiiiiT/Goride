// Stitch: Roam Fleet sign-in flow — screen 8 (Signing you in)
import React from 'react';
import { Car } from 'lucide-react';

export function FleetSigningIn({ label = 'Signing you in…' }: { label?: string }) {
  return (
    <main
      className="flex min-h-[100dvh] flex-col items-center justify-center bg-[#ffffff] safe-t safe-x safe-b dark:bg-[#0b0b14]"
      aria-busy="true"
    >
      <style>{`@keyframes roam-fleet-slide{0%{transform:translateX(-100%)}100%{transform:translateX(250%)}}`}</style>
      <div className="flex h-14 w-14 animate-pulse items-center justify-center rounded-2xl bg-[#030213] dark:bg-[#4f46e5]">
        <Car className="h-7 w-7 text-[#ffffff]" aria-hidden />
      </div>
      <p className="mt-6 text-[17px] font-medium text-[#0f172a] dark:text-[#f8fafc]" role="status">
        {label}
      </p>
      <div className="mt-4 h-1 w-40 overflow-hidden rounded-full bg-[#eef2ff] dark:bg-[#1e1b4b]" aria-hidden>
        <div
          className="h-full w-2/5 rounded-full bg-[#4f46e5] dark:bg-[#818cf8]"
          style={{ animation: 'roam-fleet-slide 1.2s ease-in-out infinite' }}
        />
      </div>
    </main>
  );
}
