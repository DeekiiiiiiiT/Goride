import React from 'react';
import { ChevronRight, Navigation } from 'lucide-react';
import { useNavigationPreference } from '../../contexts/NavigationPreferenceContext';

type Props = {
  onClick: () => void;
};

export function NavigationSettingsRow({ onClick }: Props) {
  const { label } = useNavigationPreference();
  return (
    <button type="button" onClick={onClick} className="ck-glass flex min-h-20 w-full items-center gap-4 rounded-3xl px-4 py-3 text-left">
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[var(--ck-mint)] bg-[var(--ck-chip-active-bg)] ck-accent">
        <Navigation className="h-5 w-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[18px] font-semibold ck-text">Navigation</span>
        <span className="block text-[15px] ck-muted">{label}</span>
      </span>
      <ChevronRight className="h-5 w-5 shrink-0 ck-muted" aria-hidden />
    </button>
  );
}
