import React, { useId, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { AlertCircle, ArrowLeft, Check, Eye, EyeOff, LogOut, Moon, Sun, X } from 'lucide-react';
import { useTheme } from '../../contexts/ThemeContext';
import './opening.css';

/** Welcome background: an empty island road at dawn. No people (owner rule, 14 Dec). */
export const SPLASH_PHOTO = '/images/welcome-road.svg';

/* ── Brand ─────────────────────────────────────────────────────────────── */

/** Roam Driver mark: one road ribbon drawn as an "R", ending in a mint navigation arrow. */
export function RoamDriverMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden
      className={className}
    >
      <path
        d="M19 53V19.5C19 16.5 21 14.5 24 14.5H34.5C41.4 14.5 46.5 19.4 46.5 26.2C46.5 33 41.4 37.8 34.5 37.8H28L39 48.5"
        stroke="#ffffff"
        strokeWidth="8.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M38.2 43.6L53 53.2L35.8 54.6L38.2 43.6Z" fill="#85f8c4" stroke="#85f8c4" strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}

export function BrandTile({ size = 40 }: { size?: number }) {
  return (
    <span className="ro-brandtile" style={{ width: size, height: size }} aria-hidden>
      <RoamDriverMark size={Math.round(size * 0.68)} />
    </span>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return <span className={`ro-wordmark ${className ?? ''}`}>Roam Driver</span>;
}

/* ── Theme ─────────────────────────────────────────────────────────────── */

export function ThemeIconButton({ glass = false }: { glass?: boolean }) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';
  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label="Change theme"
      title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      className={`ro-iconbtn ${glass ? 'ro-iconbtn--glass' : 'ro-iconbtn--plain'}`}
    >
      {isDark ? <Sun size={22} aria-hidden /> : <Moon size={22} aria-hidden />}
    </button>
  );
}

/* ── Page shells ───────────────────────────────────────────────────────── */

export function BrandPanel() {
  return (
    <aside className="ro-brand" aria-hidden>
      <img className="ro-brand__photo" src={SPLASH_PHOTO} alt="" decoding="async" />
      <div className="ro-brand__overlay" />
      <div className="ro-brand__top" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <RoamDriverMark size={40} />
        <Wordmark />
      </div>
      <div className="ro-brand__bottom">
        <p className="ro-brand__headline">Your drive, your way.</p>
        <p className="ro-brand__line">Sign in to see your trips and earnings.</p>
      </div>
    </aside>
  );
}

type OpeningPageProps = {
  /** Left side of the nav row (Back, Sign out). Shown in the phone top bar and above the web form column. */
  nav?: React.ReactNode;
  children: React.ReactNode;
  /** Main action(s): sticky bottom bar on phones, bottom of the form column on web. */
  actions?: React.ReactNode;
  /** Hide the phone top bar (screens with their own hero). */
  hidePhoneTopbar?: boolean;
  /** No side padding on phones (Welcome card runs edge to edge). */
  flush?: boolean;
  /** Phone-only content placed before the column (the Welcome photo hero). */
  phoneHero?: React.ReactNode;
  busy?: boolean;
};

/** Split page: brand panel on tablet/desktop, full-screen step with sticky bottom bar on phones. */
export function OpeningPage({ nav, children, actions, hidePhoneTopbar, phoneHero, busy, flush }: OpeningPageProps) {
  return (
    <div className="ro ro-page">
      <BrandPanel />
      <main className="ro-main" aria-busy={busy || undefined}>
        <div className="ro-theme-web">
          <ThemeIconButton />
        </div>
        {phoneHero}
        {!hidePhoneTopbar && (
          <div className="ro-topbar">
            <div className="ro-topbar__left">{nav}</div>
            <ThemeIconButton />
          </div>
        )}
        <div className={`ro-column ${flush ? 'ro-column--flush' : ''}`}>
          {nav ? <div className="ro-column__nav">{nav}</div> : null}
          {children}
        </div>
        {actions ? <div className="ro-actions">{actions}</div> : null}
      </main>
    </div>
  );
}

/** Centred full page with brand tile (errors, no connection). No top bar. */
export function StatusPage({ children, actions }: { children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="ro ro-status">
      <div className="ro-status__column">
        <div className="ro-status__brand">
          <BrandTile size={36} />
          <Wordmark />
        </div>
        {children}
      </div>
      {actions ? <div className="ro-actions">{actions}</div> : null}
    </div>
  );
}

/** Full-bleed emerald screen with the mark and a turning mint arc. */
export function EmeraldLoading({ text }: { text: string }) {
  return (
    <div className="ro ro-bleed" role="status" aria-live="polite">
      <div className="ro-bleed__ring">
        <svg className="ro-bleed__arc" viewBox="0 0 100 100" aria-hidden>
          <circle cx="50" cy="50" r="46" stroke="rgba(255,255,255,0.14)" strokeWidth="2.5" fill="none" />
          <path d="M50 4 A46 46 0 0 1 96 50" stroke="#85f8c4" strokeWidth="2.5" strokeLinecap="round" fill="none" />
        </svg>
        <RoamDriverMark size={64} />
      </div>
      <p className="ro-bleed__text">{text}</p>
    </div>
  );
}

/* ── Buttons ───────────────────────────────────────────────────────────── */

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  loading?: boolean;
  loadingText?: string;
};

function Btn({ variant, loading, loadingText, children, disabled, className, ...rest }: BtnProps & { variant: string }) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`ro-btn ro-btn--${variant} ${className ?? ''}`}
    >
      {loading ? (
        <>
          <span className="ro-spinner" aria-hidden />
          {loadingText ?? children}
        </>
      ) : (
        children
      )}
    </button>
  );
}

export const PrimaryButton = (p: BtnProps) => <Btn variant="primary" {...p} />;
export const SecondaryButton = (p: BtnProps) => <Btn variant="secondary" {...p} />;

export function TextButton({
  className,
  block,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { block?: boolean }) {
  return <button type="button" {...rest} className={`ro-textbtn ${block ? 'ro-textbtn--block' : ''} ${className ?? ''}`} />;
}

export function BackButton({ onClick, label = 'Back' }: { onClick: () => void; label?: string }) {
  return (
    <button type="button" className="ro-iconbtn" onClick={onClick} aria-label={label}>
      <ArrowLeft size={22} aria-hidden />
    </button>
  );
}

export function SignOutButton({ onClick }: { onClick: () => void }) {
  return (
    <TextButton onClick={onClick} className="ro-textbtn--small">
      <LogOut size={18} aria-hidden />
      Sign out
    </TextButton>
  );
}

function AppleLogo() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09l.01-.01ZM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25Z" />
    </svg>
  );
}

function GoogleLogo() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden>
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
    </svg>
  );
}

export function AppleButton(p: BtnProps) {
  return (
    <Btn variant="apple" {...p}>
      <AppleLogo />
      Continue with Apple
    </Btn>
  );
}

export function GoogleButton(p: BtnProps) {
  return (
    <Btn variant="google" {...p}>
      <GoogleLogo />
      Continue with Google
    </Btn>
  );
}

export function OrDivider({ label = 'or use email' }: { label?: string }) {
  return (
    <div className="ro-divider" role="separator">
      {label}
    </div>
  );
}

/* ── Text and notices ──────────────────────────────────────────────────── */

export function Heading({ title, subtitle }: { title: string; subtitle?: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 24 }}>
      <h1 className="ro-title">{title}</h1>
      {subtitle ? <p className="ro-sub">{subtitle}</p> : null}
    </div>
  );
}

export function Notice({
  tone,
  icon,
  children,
  live,
}: {
  tone: 'error' | 'info' | 'success' | 'warm';
  icon?: React.ReactNode;
  children: React.ReactNode;
  live?: boolean;
}) {
  return (
    <div className={`ro-notice ro-notice--${tone}`} role={tone === 'error' ? 'alert' : live ? 'status' : undefined}>
      {icon ?? (tone === 'error' ? <AlertCircle size={18} aria-hidden /> : <Check size={18} aria-hidden />)}
      <div>{children}</div>
    </div>
  );
}

export function IconTile({
  icon,
  size = 64,
  circle,
  warm,
  badge,
}: {
  icon: React.ReactNode;
  size?: number;
  circle?: boolean;
  warm?: boolean;
  badge?: React.ReactNode;
}) {
  return (
    <span style={{ position: 'relative', display: 'inline-flex' }} aria-hidden>
      <span
        className={`ro-tile ${circle ? 'ro-tile--circle' : ''} ${warm ? 'ro-tile--warm' : ''}`}
        style={{ width: size, height: size }}
      >
        {icon}
      </span>
      {badge ? <span className="ro-tile__badge">{badge}</span> : null}
    </span>
  );
}

/* ── Fields ────────────────────────────────────────────────────────────── */

export function FieldError({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <p id={id} className="ro-field-error" role="alert">
      <AlertCircle size={16} aria-hidden />
      <span>{children}</span>
    </p>
  );
}

type FieldProps = {
  id: string;
  label: string;
  labelAction?: React.ReactNode;
  helper?: React.ReactNode;
  error?: string | null;
  children: (aria: { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string }) => React.ReactNode;
};

/** Label above, control, then the error (replacing the helper) under it. */
export function Field({ id, label, labelAction, helper, error, children }: FieldProps) {
  const helpId = `${id}-help`;
  const errId = `${id}-error`;
  const describedBy = error ? errId : helper ? helpId : undefined;
  return (
    <div>
      <div className="ro-field__labelrow">
        <label className="ro-label" htmlFor={id}>
          {label}
        </label>
        {labelAction}
      </div>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy })}
      {error ? (
        <FieldError id={errId}>{error}</FieldError>
      ) : helper ? (
        <p id={helpId} className="ro-helper">
          {helper}
        </p>
      ) : null}
    </div>
  );
}

export const TextInput = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  function TextInput({ className, ...rest }, ref) {
    return <input ref={ref} {...rest} className={`ro-input ${className ?? ''}`} />;
  },
);

export const PasswordInput = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  function PasswordInput({ className, ...rest }, ref) {
    const [shown, setShown] = useState(false);
    return (
      <div className="ro-inputwrap">
        <input
          ref={ref}
          {...rest}
          type={shown ? 'text' : 'password'}
          className={`ro-input ro-input--eye ${className ?? ''}`}
        />
        <button
          type="button"
          className="ro-input__eye"
          onClick={() => setShown(s => !s)}
          aria-label={shown ? 'Hide password' : 'Show password'}
          aria-pressed={shown}
        >
          {shown ? <EyeOff size={20} aria-hidden /> : <Eye size={20} aria-hidden />}
        </button>
      </div>
    );
  },
);

export function CheckRow({
  checked,
  onChange,
  children,
  invalid,
  describedBy,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  children: React.ReactNode;
  invalid?: boolean;
  describedBy?: string;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <label htmlFor={id} className={`ro-check ${invalid ? 'ro-check--invalid' : ''}`}>
      <input
        id={id}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={e => onChange(e.target.checked)}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
      />
      <span className="ro-check__box" aria-hidden>
        <Check size={16} strokeWidth={3} />
      </span>
      <span>{children}</span>
    </label>
  );
}

export function ProgressSteps({ step, total = 3 }: { step: number; total?: number }) {
  return (
    <div className="ro-progress">
      <div className="ro-progress__bars" aria-hidden>
        {Array.from({ length: total }, (_, i) => (
          <span key={i} className={`ro-progress__bar ${i < step ? 'ro-progress__bar--on' : ''}`} />
        ))}
      </div>
      <span className="ro-progress__text">
        Step {step} of {total}
      </span>
    </div>
  );
}

/* ── Sheet (bottom sheet on phones, centred dialog on tablet/desktop) ─── */

export function Sheet({
  open,
  onOpenChange,
  title,
  children,
  footer,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <div className="ro">
          <Dialog.Overlay className="ro-scrim" />
          <Dialog.Content className="ro-sheet" aria-describedby={undefined}>
            <div className="ro-sheet__handle" aria-hidden />
            <div className="ro-sheet__head">
              <Dialog.Title className="ro-sheet__title">{title}</Dialog.Title>
              <Dialog.Close className="ro-iconbtn ro-iconbtn--plain" aria-label="Close">
                <X size={22} aria-hidden />
              </Dialog.Close>
            </div>
            <div className="ro-sheet__body">{children}</div>
            {footer ? <div className="ro-sheet__foot">{footer}</div> : null}
          </Dialog.Content>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
