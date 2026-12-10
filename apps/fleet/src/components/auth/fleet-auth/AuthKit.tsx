// Stitch: Roam Fleet sign-in flow (docs/stitch/fleet-sign-in-flow-prompt.txt)
// Shared look for every Roam Fleet sign-in, password and setup screen.
import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Car,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  ShieldCheck,
  TrendingUp,
  Users,
} from 'lucide-react';

export const SUPPORT_EMAIL = 'support@roamfleet.co';

/* ── Logo ─────────────────────────────────────────────────────────────── */

export function RoamFleetLogo({
  name = 'Roam Fleet',
  tone = 'dark',
  size = 'md',
}: {
  name?: string;
  tone?: 'dark' | 'light';
  size?: 'md' | 'lg';
}) {
  const tile = size === 'lg' ? 'h-12 w-12 rounded-2xl' : 'h-10 w-10 rounded-xl';
  return (
    <div className="flex items-center gap-3">
      <div
        className={`flex ${tile} items-center justify-center bg-[#030213] ring-1 ring-white/15 dark:bg-[#4f46e5]`}
      >
        <Car className={size === 'lg' ? 'h-6 w-6 text-[#ffffff]' : 'h-5 w-5 text-[#ffffff]'} aria-hidden />
      </div>
      <span
        className={`text-lg font-semibold tracking-tight ${
          tone === 'light' ? 'text-[#ffffff]' : 'text-[#0f172a] dark:text-[#f8fafc]'
        }`}
      >
        {name}
      </span>
    </div>
  );
}

/* ── Help button (top-right) ──────────────────────────────────────────── */

export function HelpButton() {
  return (
    <a
      href={`mailto:${SUPPORT_EMAIL}`}
      className="inline-flex min-h-[44px] items-center rounded-full border border-[#e2e8f0] bg-[#ffffff] px-4 text-xs font-medium text-[#475569] transition-colors hover:border-[#cbd5e1] hover:bg-[#f8fafc] hover:text-[#0f172a] dark:border-[#2a2a35] dark:bg-[#16161f] dark:text-[#a1a1aa] dark:hover:text-[#f8fafc] sm:min-h-0 sm:py-1.5"
    >
      Help
    </a>
  );
}

/* ── Brand panel (desktop left side) ──────────────────────────────────── */

const BRAND_ROWS = [
  { icon: Users, text: 'See every car and driver' },
  { icon: TrendingUp, text: 'Know your profit each week' },
  { icon: ShieldCheck, text: 'Pay drivers with confidence' },
];

function BrandPanel({ productName }: { productName: string }) {
  return (
    <section
      className="relative hidden w-[45%] shrink-0 flex-col justify-between overflow-hidden bg-[#030213] px-14 py-12 text-[#ffffff] lg:flex"
      aria-label={`${productName} highlights`}
    >
      <img
        src="/images/auth/fleet-cars.webp"
        alt=""
        aria-hidden
        className="pointer-events-none absolute inset-0 h-full w-full scale-105 object-cover opacity-35 blur-md"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{ background: 'linear-gradient(160deg, rgba(30,27,75,0.88) 0%, rgba(3,2,19,0.96) 100%)' }}
      />
      <header className="relative z-10">
        <RoamFleetLogo name={productName} tone="light" />
      </header>
      <div className="relative z-10 max-w-md">
        <h1 className="text-[42px] font-semibold leading-[1.15] tracking-tight text-[#ffffff]">
          Run your whole fleet from one place.
        </h1>
        <p className="mt-4 text-[17px] leading-relaxed text-[#c7d2fe]/80">
          Drivers, cars, fuel, tolls and pay — all in {productName}.
        </p>
        <ul className="mt-10 space-y-5">
          {BRAND_ROWS.map(({ icon: Icon, text }) => (
            <li key={text} className="flex items-center gap-3.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#ffffff]/10">
                <Icon className="h-4 w-4 text-[#ffffff]" aria-hidden />
              </span>
              <span className="text-[15px] font-medium text-[#ffffff]/95">{text}</span>
            </li>
          ))}
        </ul>
      </div>
      <footer className="relative z-10">
        <p className="text-xs text-[#94a3b8]/80">© {new Date().getFullYear()} {productName}</p>
      </footer>
    </section>
  );
}

/* ── Page shells ──────────────────────────────────────────────────────── */

/** Desktop: brand panel left, form right. Phone: logo header, then the form. */
export function AuthSplitShell({
  children,
  productName = 'Roam Fleet',
  footer,
}: {
  children: React.ReactNode;
  productName?: string;
  footer?: React.ReactNode;
}) {
  return (
    <main className="flex min-h-[100dvh] w-full bg-[#ffffff] text-[#0f172a] antialiased safe-t safe-x safe-b dark:bg-[#0b0b14] dark:text-[#f8fafc]">
      <BrandPanel productName={productName} />
      <section className="relative flex min-h-[100dvh] w-full flex-col lg:w-[55%]">
        <div className="flex items-center justify-between px-6 pt-6 lg:justify-end lg:px-10 lg:pt-8">
          <div className="lg:hidden">
            <RoamFleetLogo name={productName} />
          </div>
          <HelpButton />
        </div>
        <div className="flex flex-1 items-center justify-center px-6 py-10 lg:px-12">
          <div className="w-full max-w-[420px]">{children}</div>
        </div>
        {footer ? <div className="px-6 pb-6">{footer}</div> : null}
      </section>
    </main>
  );
}

/** One centred card on a soft page (invite, wrong app, rider, maintenance). */
export function AuthCardShell({
  children,
  showTopBar = false,
  productName = 'Roam Fleet',
}: {
  children: React.ReactNode;
  showTopBar?: boolean;
  productName?: string;
}) {
  return (
    <main className="flex min-h-[100dvh] w-full flex-col bg-[#f8f8fe] text-[#0f172a] antialiased safe-t safe-x safe-b dark:bg-[#0b0b14] dark:text-[#f8fafc]">
      {showTopBar ? (
        <div className="flex items-center justify-between px-6 pt-6 sm:px-10">
          <RoamFleetLogo name={productName} />
          <HelpButton />
        </div>
      ) : null}
      <div className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-[560px] rounded-[20px] border border-[#e2e8f0]/80 bg-[#ffffff] p-8 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_24px_rgba(15,23,42,0.06)] sm:p-10 dark:border-[#2a2a35] dark:bg-[#16161f]">
          {children}
        </div>
      </div>
    </main>
  );
}

/* ── Text ─────────────────────────────────────────────────────────────── */

export function AuthHeading({
  title,
  subtitle,
  center = false,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  center?: boolean;
}) {
  return (
    <div className={`mb-7 ${center ? 'text-center' : ''}`}>
      <h2 className="text-[28px] font-semibold leading-tight tracking-tight text-[#0f172a] dark:text-[#f8fafc]">
        {title}
      </h2>
      {subtitle ? (
        <p className="mt-2 text-[15px] leading-relaxed text-[#64748b] dark:text-[#a1a1aa]">{subtitle}</p>
      ) : null}
    </div>
  );
}

/* ── Buttons ──────────────────────────────────────────────────────────── */

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean };

export function PrimaryButton({ loading, children, className = '', disabled, ...rest }: BtnProps) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={`flex h-12 w-full items-center justify-center gap-2 rounded-[12px] bg-[#4f46e5] px-4 text-sm font-semibold text-[#ffffff] shadow-sm transition-colors hover:bg-[#4338ca] focus:outline-none focus:ring-2 focus:ring-[#4f46e5] focus:ring-offset-2 disabled:cursor-not-allowed disabled:bg-[#e2e8f0] disabled:text-[#94a3b8] disabled:shadow-none dark:bg-[#818cf8] dark:text-[#0b0b14] dark:hover:bg-[#6366f1] dark:focus:ring-offset-[#0b0b14] dark:disabled:bg-[#2a2a35] dark:disabled:text-[#71717a] ${className}`}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
      {children}
    </button>
  );
}

export function SecondaryButton({ loading, children, className = '', disabled, ...rest }: BtnProps) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={`flex h-12 w-full items-center justify-center gap-2 rounded-[12px] border border-[#e2e8f0] bg-[#ffffff] px-4 text-sm font-medium text-[#0f172a] transition-colors hover:bg-[#f8fafc] focus:outline-none focus:ring-2 focus:ring-[#4f46e5]/20 disabled:cursor-not-allowed disabled:opacity-50 dark:border-[#2a2a35] dark:bg-[#16161f] dark:text-[#f8fafc] dark:hover:bg-[#1f1f2a] ${className}`}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
      {children}
    </button>
  );
}

/** Small indigo text in a soft pill: reads as a button, never as a bare link. */
export function PillButton({ children, className = '', ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...rest}
      className={`relative inline-flex items-center rounded-full bg-[#eef2ff] px-3 py-1 text-xs before:absolute before:-inset-x-1 before:-inset-y-2.5 before:content-['']  font-semibold text-[#4f46e5] transition-colors hover:bg-[#e0e7ff] hover:text-[#4338ca] disabled:opacity-50 dark:bg-[#1e1b4b] dark:text-[#a5b4fc] dark:hover:bg-[#312e81] ${className}`}
    >
      {children}
    </button>
  );
}

export function BackButton({ onClick, label = 'Back' }: { onClick: () => void; label?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="mb-6 inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] border border-[#e2e8f0] bg-[#ffffff] px-3 text-sm font-medium text-[#334155] transition-colors hover:bg-[#f8fafc] dark:border-[#2a2a35] dark:bg-[#16161f] dark:text-[#e2e8f0]"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden />
      {label}
    </button>
  );
}

export function GoogleMark({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden>
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
    </svg>
  );
}

function AppleMark({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg className={`${className} fill-current`} viewBox="0 0 24 24" aria-hidden>
      <path d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09l.01-.01ZM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25Z" />
    </svg>
  );
}

export function GoogleButton({ loading, ...rest }: BtnProps) {
  return (
    <button
      type="button"
      {...rest}
      disabled={rest.disabled || loading}
      className="flex h-12 w-full items-center justify-center gap-3 rounded-[12px] border border-[#e2e8f0] bg-[#ffffff] px-4 text-sm font-medium text-[#1e293b] transition-colors hover:bg-[#f8fafc] focus:outline-none focus:ring-2 focus:ring-[#4f46e5]/20 disabled:opacity-60 dark:border-[#2a2a35] dark:bg-[#16161f] dark:text-[#f8fafc] dark:hover:bg-[#1f1f2a]"
    >
      {loading ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <GoogleMark />}
      <span>Continue with Google</span>
    </button>
  );
}

export function AppleButton({ loading, ...rest }: BtnProps) {
  return (
    <button
      type="button"
      {...rest}
      disabled={rest.disabled || loading}
      className="flex h-12 w-full items-center justify-center gap-3 rounded-[12px] bg-[#000000] px-4 text-sm font-medium text-[#ffffff] transition-opacity hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-[#0f172a]/30 disabled:opacity-60 dark:bg-[#ffffff] dark:text-[#000000]"
    >
      {loading ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <AppleMark />}
      <span>Continue with Apple</span>
    </button>
  );
}

export function OrDivider() {
  return (
    <div role="separator" aria-label="or" className="my-6 flex items-center gap-3">
      <div className="h-px flex-1 bg-[#e2e8f0] dark:bg-[#2a2a35]" />
      <span className="text-xs font-medium text-[#94a3b8]">or</span>
      <div className="h-px flex-1 bg-[#e2e8f0] dark:bg-[#2a2a35]" />
    </div>
  );
}

/* ── Fields ───────────────────────────────────────────────────────────── */

export const inputClass = (invalid = false) =>
  `h-12 w-full rounded-[12px] border bg-[#f8fafc] px-4 text-sm text-[#0f172a] placeholder:text-[#94a3b8] focus:bg-[#ffffff] focus:outline-none focus:ring-2 dark:bg-[#16161f] dark:text-[#f8fafc] dark:focus:bg-[#1f1f2a] ${
    invalid
      ? 'border-[#dc2626] focus:border-[#dc2626] focus:ring-[#dc2626]/20 dark:border-[#f87171]'
      : 'border-[#e2e8f0] focus:border-[#4f46e5] focus:ring-[#4f46e5]/20 dark:border-[#2a2a35] dark:focus:border-[#818cf8]'
  }`;

export function OptionalChip() {
  return (
    <span className="ml-2 rounded-md bg-[#f1f5f9] px-2 py-0.5 text-[11px] font-medium text-[#64748b] dark:bg-[#2a2a35] dark:text-[#a1a1aa]">
      Optional
    </span>
  );
}

export function FieldLabel({
  htmlFor,
  children,
  right,
  optional,
}: {
  htmlFor?: string;
  children: React.ReactNode;
  right?: React.ReactNode;
  optional?: boolean;
}) {
  return (
    <div className="mb-1.5 flex items-center justify-between">
      <label htmlFor={htmlFor} className="flex items-center text-[14px] font-medium text-[#334155] dark:text-[#e2e8f0]">
        {children}
        {optional ? <OptionalChip /> : null}
      </label>
      {right}
    </div>
  );
}

export function TextField({
  id,
  label,
  optional,
  invalid,
  ...rest
}: React.InputHTMLAttributes<HTMLInputElement> & { id: string; label: string; optional?: boolean; invalid?: boolean }) {
  return (
    <div>
      <FieldLabel htmlFor={id} optional={optional}>
        {label}
      </FieldLabel>
      <input id={id} {...rest} className={inputClass(invalid)} />
    </div>
  );
}

export function PasswordInput({
  id,
  invalid,
  matched,
  ...rest
}: React.InputHTMLAttributes<HTMLInputElement> & { id: string; invalid?: boolean; matched?: boolean }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input
        id={id}
        type={show ? 'text' : 'password'}
        {...rest}
        className={`${inputClass(invalid)} ${matched ? 'pr-20' : 'pr-12'}`}
      />
      <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
        {matched ? <CheckCircle2 className="h-4 w-4 text-[#059669]" aria-label="Passwords match" /> : null}
        <button
          type="button"
          aria-label={show ? 'Hide password' : 'Show password'}
          onClick={() => setShow((v) => !v)}
          className="flex h-11 w-11 items-center justify-center rounded-lg text-[#94a3b8] transition-colors hover:text-[#475569] focus:outline-none dark:hover:text-[#e2e8f0]"
        >
          {show ? <EyeOff className="h-5 w-5" aria-hidden /> : <Eye className="h-5 w-5" aria-hidden />}
        </button>
      </div>
    </div>
  );
}

export function RuleRow({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <li className={`flex items-center gap-2 text-[13px] ${ok ? 'text-[#059669] dark:text-[#34d399]' : 'text-[#64748b] dark:text-[#a1a1aa]'}`}>
      <CheckCircle2 className={`h-4 w-4 ${ok ? '' : 'opacity-40'}`} aria-hidden />
      {children}
    </li>
  );
}

/* ── Messages ─────────────────────────────────────────────────────────── */

export function ErrorBox({ title, children }: { title?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div role="alert" className="mb-6 flex items-start gap-3 rounded-[12px] border border-[#fecaca] bg-[#fef2f2] px-4 py-3.5 dark:border-[#7f1d1d] dark:bg-[#450a0a]">
      <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#dc2626] dark:text-[#f87171]" aria-hidden />
      <div className="text-sm text-[#b91c1c] dark:text-[#fca5a5]">
        {title ? <p className="font-semibold">{title}</p> : null}
        {children ? <p className={title ? 'mt-0.5' : ''}>{children}</p> : null}
      </div>
    </div>
  );
}

export function SuccessBox({ children }: { children: React.ReactNode }) {
  return (
    <div role="status" className="mb-6 flex items-start gap-3 rounded-[12px] border border-[#a7f3d0] bg-[#ecfdf5] px-4 py-3.5 text-sm text-[#047857] dark:border-[#065f46] dark:bg-[#064e3b] dark:text-[#6ee7b7]">
      <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
      <p>{children}</p>
    </div>
  );
}

/* ── Status icon circle ───────────────────────────────────────────────── */

const ICON_TONES = {
  indigo: 'bg-[#eef2ff] text-[#4f46e5] dark:bg-[#1e1b4b] dark:text-[#a5b4fc]',
  green: 'bg-[#ecfdf5] text-[#059669] dark:bg-[#064e3b] dark:text-[#34d399]',
  amber: 'bg-[#fffbeb] text-[#d97706] dark:bg-[#451a03] dark:text-[#fbbf24]',
  rose: 'bg-[#ffedd5] text-[#9a3412] dark:bg-[#431407] dark:text-[#fdba74]',
} as const;

export function StatusIcon({
  tone,
  children,
  center = false,
  size = 'md',
}: {
  tone: keyof typeof ICON_TONES;
  children: React.ReactNode;
  center?: boolean;
  size?: 'md' | 'lg';
}) {
  const dims = size === 'lg' ? 'h-20 w-20' : 'h-14 w-14';
  return (
    <div className={`mb-6 flex ${dims} items-center justify-center rounded-full ${ICON_TONES[tone]} ${center ? 'mx-auto' : ''}`}>
      {children}
    </div>
  );
}

/* ── Setup step bars ──────────────────────────────────────────────────── */

export function StepBars({ current, total }: { current: number; total: number }) {
  return (
    <div className="mb-8">
      <div className="flex gap-2" aria-hidden>
        {Array.from({ length: total }).map((_, i) => (
          <div
            key={i}
            className={`h-1.5 flex-1 rounded-full ${i < current ? 'bg-[#4f46e5] dark:bg-[#818cf8]' : 'bg-[#e2e8f0] dark:bg-[#2a2a35]'}`}
          />
        ))}
      </div>
      <p className="mt-3 text-[13px] text-[#64748b] dark:text-[#a1a1aa]">
        Step {current} of {total}
      </p>
    </div>
  );
}

/* ── Small print ──────────────────────────────────────────────────────── */

export function TermsLine() {
  return (
    <p className="mt-8 text-center text-[13px] leading-relaxed text-[#64748b] dark:text-[#a1a1aa]">
      By continuing you agree to the <span className="font-medium text-[#334155] dark:text-[#e2e8f0]">Terms</span> and{' '}
      <span className="font-medium text-[#334155] dark:text-[#e2e8f0]">Privacy Policy</span>.
    </p>
  );
}

export function SwitchLine({ prompt, action, onClick }: { prompt: string; action: string; onClick: () => void }) {
  return (
    <div className="mt-6 flex flex-wrap items-center justify-center gap-2 text-sm">
      <span className="text-[#64748b] dark:text-[#a1a1aa]">{prompt}</span>
      <PillButton onClick={onClick}>{action}</PillButton>
    </div>
  );
}

export function ArrowIcon() {
  return <ArrowRight className="h-4 w-4" aria-hidden />;
}
