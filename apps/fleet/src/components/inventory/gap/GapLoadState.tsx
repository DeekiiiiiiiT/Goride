import type { ReactNode } from 'react';
import { ListSkeleton } from '../../ui/LoadingSkeletons';

export function GapLoadState({
  loading,
  error,
  onRetry,
  children,
}: {
  loading: boolean;
  error: string | null;
  onRetry?: () => void;
  children: ReactNode;
}) {
  if (loading) {
    // Placeholder lines where the dialog body will appear (no centred spinner).
    return <ListSkeleton rows={3} itemClassName="h-12" className="min-h-[120px]" />;
  }
  if (error) {
    return (
      <div className="rounded-[16px] bg-[#fff1f2] border border-[#fecdd3] p-4 text-[#9f1239]">
        <p className="font-body-sm text-body-sm">{error}</p>
        {onRetry ? (
          <button
            type="button"
            className="mt-3 h-11 px-4 rounded-[14px] bg-surface-container-lowest text-[14px] font-semibold text-on-surface"
            onClick={onRetry}
          >
            Try again
          </button>
        ) : null}
      </div>
    );
  }
  return <>{children}</>;
}

export function GapSubmitError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="mb-4 rounded-[16px] border border-[#fecdd3] bg-[#fff1f2] px-4 py-3 text-[#9f1239] text-[14px]"
    >
      {message}
    </div>
  );
}
