import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, WifiOff } from 'lucide-react';
import { useOffline } from '../providers/OfflineProvider';

/**
 * One calm banner under the title bar. Offline keeps whatever was last loaded on screen;
 * back online offers Try again, which reloads only the reads that failed.
 */
export function OfflineBanner() {
  const { isOnline } = useOffline();
  const queryClient = useQueryClient();
  const wasOffline = useRef(false);
  const [backOnline, setBackOnline] = useState(false);

  useEffect(() => {
    if (!isOnline) {
      wasOffline.current = true;
      setBackOnline(false);
      return;
    }
    if (wasOffline.current) {
      wasOffline.current = false;
      setBackOnline(true);
      const id = window.setTimeout(() => setBackOnline(false), 8000);
      return () => window.clearTimeout(id);
    }
  }, [isOnline]);

  if (!isOnline) {
    return (
      <div
        role="status"
        className="flex shrink-0 items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-[14px] font-medium text-amber-900"
      >
        <WifiOff className="h-4 w-4 shrink-0" aria-hidden />
        You're offline. Showing what was last loaded.
      </div>
    );
  }
  if (backOnline) {
    return (
      <div
        role="status"
        className="flex shrink-0 items-center gap-2 border-b border-emerald-200 bg-emerald-50 px-4 py-1.5 text-[14px] font-medium text-emerald-900"
      >
        <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
        <span className="flex-1">Back online.</span>
        <button
          type="button"
          className="min-h-[40px] rounded-xl border-[1.5px] border-emerald-300 bg-white px-4 text-[14px] font-semibold text-emerald-800 hover:bg-emerald-100"
          onClick={() => {
            void queryClient.refetchQueries({
              type: 'active',
              predicate: (q) => q.state.status === 'error',
            });
            setBackOnline(false);
          }}
        >
          Try again
        </button>
      </div>
    );
  }
  return null;
}
