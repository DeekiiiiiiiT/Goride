import React from 'react';
import { ChevronRight, HandCoins } from 'lucide-react';
import { MIN_PAY, payableWeeks, toSend, useDriverPay } from '../../hooks/useDriverPay';
import { jmd } from '../cockpit/money';
import { shortWeek } from '../fleet/settlement/payWords';

/**
 * Money the driver still has to pay their fleet. It floats over Home and can't be closed: it goes when the
 * weeks are paid, or once they tell the fleet they sent it. Sticky, so it never hides the end of the page.
 */
export function PayFleetBubble({ onPay }: { onPay: () => void }) {
  const { info } = useDriverPay();
  const weeks = payableWeeks(info);
  const total = toSend(info, weeks).due;
  if (total < MIN_PAY) return null;
  return (
    <div className="pointer-events-none sticky bottom-3 z-[5] mt-auto flex justify-center pt-1">
      <button type="button" onClick={onPay} className="ck-pay-bubble pointer-events-auto" data-testid="pay-bubble">
        <span className="ck-pay-bubble-icon" aria-hidden>
          <HandCoins className="h-6 w-6" />
        </span>
        <span className="min-w-0 flex-1 text-left leading-tight">
          <span className="block text-[14px] font-semibold">Pay your fleet</span>
          <span className="ck-num block text-[20px] font-extrabold">{jmd(total)}</span>
          <span className="block text-[13px] font-medium">{weeks.length > 1 ? `${weeks.length} weeks` : shortWeek(weeks[0].week)}</span>
        </span>
        <ChevronRight className="h-6 w-6 shrink-0" aria-hidden />
      </button>
    </div>
  );
}
