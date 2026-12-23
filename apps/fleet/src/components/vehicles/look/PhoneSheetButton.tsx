import React, { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { MoneyPopup } from '../../money/moneyLook';
import { usePhoneFrame } from '../../phone/PhoneFrame';

/** A part of the page that is rarely needed. Phone: one row that opens it in a sheet. Tablet and desktop: in place. */
export function PhoneSheetButton({ label, title = label, children }: { label: string; title?: string; children: React.ReactNode }) {
  const phone = usePhoneFrame() !== null;
  const [open, setOpen] = useState(false);
  if (!phone) return <>{children}</>;
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="flex min-h-[56px] w-full items-center justify-between gap-3 rounded-[20px] border border-[#e9ecf5] bg-white px-4 text-left text-[16px] font-semibold text-[#0b1026] shadow-[0_12px_28px_-20px_rgba(79,70,229,0.3)]"
      >
        {label}
        <ChevronRight className="h-5 w-5 shrink-0 text-[#64748b]" aria-hidden />
      </button>
      <MoneyPopup open={open} onOpenChange={setOpen} title={title}>
        <div className="space-y-3">{children}</div>
      </MoneyPopup>
    </>
  );
}
