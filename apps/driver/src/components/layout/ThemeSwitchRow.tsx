import { Moon } from 'lucide-react';
import { cn } from '@roam/ui';
import { useTheme } from '../../contexts/ThemeContext';

/** Dark mode on or off: in the side menu and in Settings. */
export function ThemeSwitchRow({ className }: { className?: string }) {
  const { theme, toggleTheme } = useTheme();
  const dark = theme === 'dark';
  return (
    <button
      type="button"
      role="switch"
      aria-checked={dark}
      aria-label="Dark mode"
      onClick={toggleTheme}
      className={cn('flex w-full items-center gap-3 text-left text-[16px] ck-text', className)}
    >
      <Moon className="h-5 w-5 shrink-0" aria-hidden />
      <span className="flex-1">Dark mode</span>
      <span
        className={cn(
          'flex h-7 w-12 shrink-0 items-center rounded-full border p-0.5 transition-colors',
          dark ? 'justify-end border-[var(--ck-mint)] bg-[var(--ck-chip-active-bg)]' : 'border-[var(--ck-raised-border)] bg-[var(--ck-raised)]',
        )}
        aria-hidden
      >
        <span className={cn('h-5 w-5 rounded-full', dark ? 'bg-[var(--ck-mint)]' : 'bg-[var(--ck-raised-border)]')} />
      </span>
    </button>
  );
}
