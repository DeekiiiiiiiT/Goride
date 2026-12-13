/**
 * F4 (docs/service-papers-scan-plan.md): Log service step 1 — "How do you want to start?".
 * "Scan the bill" opens the camera / file picker and the read fills date, mileage, shop and currency on this same
 * step, with the paper attached. "Type it in" changes nothing. Words from docs/stitch/service-papers-fleet-prompt.txt.
 */
import React, { useRef } from "react";
import { Camera, Loader2, Pencil } from "lucide-react";

export function LogServiceStartChoice({
  scanning,
  scanned,
  onScanFile,
}: {
  scanning: boolean;
  /** A bill is attached (read or not): the Scan tile shows as chosen. */
  scanned: boolean;
  onScanFile: (e: React.ChangeEvent<HTMLInputElement>) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const tile =
    "flex min-h-[44px] w-full items-start gap-4 rounded-xl border p-5 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1a1b22]";
  return (
    <section className="mb-6" data-testid="log-service-start-choice">
      <h3 className="font-semibold text-on-surface">How do you want to start?</h3>
      <div className="mt-3 grid gap-4 sm:grid-cols-2">
        <button
          type="button"
          disabled={scanning}
          onClick={() => fileRef.current?.click()}
          className={`${tile} ${scanned ? "border-[#1a1b22] bg-indigo-50/50 dark:border-white dark:bg-indigo-950/30" : "border-outline-variant bg-surface-container-lowest hover:bg-surface-container-low"}`}
        >
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-[#1a1b22] dark:bg-indigo-950/50 dark:text-white">
            {scanning ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Camera className="h-5 w-5" aria-hidden />}
          </span>
          <span>
            <span className="block font-medium text-on-surface">Scan the bill</span>
            <span className="mt-1 block text-sm text-on-surface-variant">Photograph what the shop gave you and we'll fill this in.</span>
          </span>
        </button>
        {/* "Type it in" is the start when no bill is scanned: shown as chosen, nothing else to do. */}
        <button
          type="button"
          aria-pressed={!scanned}
          className={`${tile} ${!scanned ? "border-[#1a1b22] bg-indigo-50/50 dark:border-white dark:bg-indigo-950/30" : "border-outline-variant bg-surface-container-lowest hover:bg-surface-container-low"}`}
        >
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-[#1a1b22] dark:bg-indigo-950/50 dark:text-white">
            <Pencil className="h-5 w-5" aria-hidden />
          </span>
          <span>
            <span className="block font-medium text-on-surface">Type it in</span>
            <span className="mt-1 block text-sm text-on-surface-variant">Enter the date and mileage yourself.</span>
          </span>
        </button>
      </div>
      <input ref={fileRef} type="file" accept="image/*,application/pdf" className="hidden" onChange={onScanFile} data-testid="log-service-start-scan-input" />
    </section>
  );
}
