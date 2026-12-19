import React from 'react';
import { Loader2 } from 'lucide-react';

export function TollV2MatcherBanner() {
  return (
    <div
      className="mb-4 flex items-center gap-3 rounded-2xl border border-[#e0e7ff] bg-[#f5f6fe] px-4 py-3 text-[15px] text-[#0b1026]"
      data-testid="toll-v2-matcher-busy"
    >
      <Loader2 className="h-5 w-5 animate-spin text-[#4f46e5]" aria-hidden />
      <h3 className="font-semibold text-[#0b1026]">
        Matching in progress…
        <span className="sr-only"> New files are being lined up with trips.</span>
      </h3>
    </div>
  );
}
