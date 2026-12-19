import { Check } from 'lucide-react';
import { headingFont } from '../settlementsLook';

export function AllDoneStep({ driverName }: { driverName: string }) {
  const name = driverName.trim() || 'Driver';
  return (
    <div className="flex flex-col items-center gap-3 py-4 text-center">
      <span aria-hidden className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-[#d1fae5] text-[#047857]">
        <span className="inline-flex h-9 w-9 items-center justify-center rounded-full border-[2.5px] border-current">
          <Check className="h-5 w-5" strokeWidth={3} />
        </span>
      </span>
      <p className="text-[24px] font-extrabold text-[#0b1026] dark:text-slate-50" style={headingFont}>
        All done
      </p>
      <p className="max-w-md text-[15px] leading-[22px] text-[#475569] dark:text-slate-300">
        Past-week clean-up for {name} is finished. Balances now include the older weeks you kept and the fuel corrections. The missing payments are in the payment history.
      </p>
    </div>
  );
}
