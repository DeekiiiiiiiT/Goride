/**
 * Roam Fleet Admin revamp — shared pieces, ported from docs/stitch/fleet-admin-revamp.
 * One look for every screen: stat tile, list card, chips, plate box, company avatar, overlay, states.
 */
import React, { useEffect } from 'react';

export const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(' ');

/* ── Icons (Material Symbols, as Stitch draws them) ───────────────────────── */

export function Icon({ name, className, fill }: { name: string; className?: string; fill?: boolean }) {
  return (
    // One letter-width box: before the icon font loads the name shows as text and must not widen the page.
    <span aria-hidden className={cx('material-symbols-outlined inline-block w-[1em] shrink-0 overflow-hidden', fill && 'fa-fill', className ?? 'text-[20px]')}>
      {name}
    </span>
  );
}

/* ── Tones ───────────────────────────────────────────────────────────────── */

export type Tone = 'emerald' | 'amber' | 'rose' | 'indigo' | 'neutral' | 'sky' | 'teal';

const CHIP: Record<Tone, { box: string; dot: string }> = {
  emerald: { box: 'bg-[#d1fae5] text-[#047857]', dot: 'bg-[#047857]' },
  amber: { box: 'bg-[#fef3c7] text-[#b45309]', dot: 'bg-[#b45309]' },
  rose: { box: 'bg-[#ffe4e6] text-[#be123c]', dot: 'bg-[#be123c]' },
  indigo: { box: 'bg-[#e0e7ff] text-[#4338ca]', dot: 'bg-[#4338ca]' },
  neutral: { box: 'bg-[#f1f5f9] text-[#334155]', dot: 'bg-[#334155]' },
  sky: { box: 'bg-[#e0f2fe] text-[#0369a1]', dot: 'bg-[#0369a1]' },
  teal: { box: 'bg-[#ccfbf1] text-[#0f766e]', dot: 'bg-[#0f766e]' },
};

export const EDGE: Record<Tone, string> = {
  emerald: 'bg-[#10b981]',
  amber: 'bg-[#f59e0b]',
  rose: 'bg-[#f43f5e]',
  indigo: 'bg-[#6366f1]',
  neutral: 'bg-[#94a3b8]',
  sky: 'bg-[#0ea5e9]',
  teal: 'bg-[#0d9488]',
};

const ICON_CIRCLE: Record<Tone, string> = {
  emerald: 'bg-[#d1fae5] text-[#047857]',
  amber: 'bg-[#fef3c7] text-[#b45309]',
  rose: 'bg-[#ffe4e6] text-[#be123c]',
  indigo: 'bg-[#e0e7ff] text-[#4338ca]',
  neutral: 'bg-[#f1f5f9] text-[#334155]',
  sky: 'bg-[#e0f2fe] text-[#0369a1]',
  teal: 'bg-[#ccfbf1] text-[#0f766e]',
};

export function Chip({ tone, children, dot = true, className }: { tone: Tone; children: React.ReactNode; dot?: boolean; className?: string }) {
  return (
    <span className={cx('inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[13px] font-semibold whitespace-nowrap', CHIP[tone].box, className)}>
      {dot ? <span className={cx('h-1.5 w-1.5 rounded-full', CHIP[tone].dot)} /> : null}
      {children}
    </span>
  );
}

export function IconCircle({ tone, icon, size = 40 }: { tone: Tone; icon: string; size?: 32 | 40 | 48 }) {
  const box = size === 48 ? 'h-12 w-12' : size === 32 ? 'h-8 w-8' : 'h-10 w-10';
  return (
    <span className={cx('inline-flex shrink-0 items-center justify-center rounded-full', box, ICON_CIRCLE[tone])}>
      <Icon name={icon} className={size === 32 ? 'text-[18px]' : 'text-[20px]'} />
    </span>
  );
}

/* ── Buttons ─────────────────────────────────────────────────────────────── */

type BtnKind = 'primary' | 'secondary' | 'danger' | 'dangerSolid';

const BTN: Record<BtnKind, string> = {
  primary: 'fa-harbour fa-harbour-hover text-white',
  secondary: 'bg-white border-[1.5px] border-[#cbd5e1] text-[#0f172a] hover:bg-[#f8fafc]',
  danger: 'bg-white border-[1.5px] border-[#f43f5e] text-[#e11d48] hover:bg-[#fff1f2]',
  dangerSolid: 'bg-[#e11d48] text-white hover:bg-[#be123c]',
};

/** True for look-only staff (Viewer): buttons marked change are not shown. The server refuses those changes too. */
const ViewOnlyContext = React.createContext(false);
export const ViewOnlyProvider = ViewOnlyContext.Provider;
export const useViewOnly = () => React.useContext(ViewOnlyContext);

export function Button({
  kind = 'secondary',
  icon,
  children,
  className,
  size = 'md',
  change,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { kind?: BtnKind; icon?: string; size?: 'md' | 'sm'; change?: boolean }) {
  const viewOnly = useViewOnly();
  if (change && viewOnly) return null;
  return (
    <button
      type="button"
      {...rest}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-[14px] font-semibold transition-all duration-200 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40',
        size === 'sm' ? 'min-h-[44px] px-4 text-[14px]' : 'h-12 px-5 text-[15px]',
        BTN[kind],
        className,
      )}
    >
      {icon ? <Icon name={icon} /> : null}
      {children}
    </button>
  );
}

/* ── Page header, cards, tiles ───────────────────────────────────────────── */

export function PageHeader({ title, subtitle, actions, back }: { title: string; subtitle?: string; actions?: React.ReactNode; back?: React.ReactNode }) {
  return (
    <div className="mb-8">
      {back ? <div className="mb-4">{back}</div> : null}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="fa-head text-[36px] font-extrabold leading-[44px] tracking-[-0.02em] text-[#0f172a]">{title}</h1>
          {subtitle ? <p className="mt-1 text-[15px] text-[#475569]">{subtitle}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-3">{actions}</div> : null}
      </div>
    </div>
  );
}

export function Card({ children, className, title, titleIcon }: { children: React.ReactNode; className?: string; title?: string; titleIcon?: React.ReactNode }) {
  return (
    <section className={cx('fa-card p-6', className)}>
      {title ? (
        <div className="mb-4 flex items-center gap-3">
          {titleIcon}
          <h2 className="fa-head text-[18px] font-bold leading-[26px] text-[#0f172a]">{title}</h2>
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function StatTile({
  value,
  label,
  sub,
  tone,
  icon,
  onClick,
  active,
}: {
  value: React.ReactNode;
  label: string;
  sub?: string;
  tone: Tone;
  icon?: string;
  onClick?: () => void;
  active?: boolean;
}) {
  const body = (
    <>
      <div className={cx('absolute inset-x-0 top-0 h-1', EDGE[tone])} />
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="fa-head fa-nums text-[32px] font-extrabold leading-[40px] tracking-[-0.02em] text-[#0f172a]">{value}</div>
          <div className="mt-1 text-[15px] font-semibold text-[#475569]">{label}</div>
          {sub ? <div className="mt-0.5 text-[13px] text-[#64748b]">{sub}</div> : null}
        </div>
        {icon ? <IconCircle tone={tone} icon={icon} /> : null}
      </div>
    </>
  );
  const cls = cx(
    'fa-card relative overflow-hidden p-6 text-left',
    onClick && 'transition-transform duration-200 hover:-translate-y-0.5',
    active && 'ring-2 ring-[#0ea5e9]/50',
  );
  return onClick ? (
    <button type="button" onClick={onClick} className={cls} aria-pressed={active}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/* ── Filters ─────────────────────────────────────────────────────────────── */

export function SearchBox({ value, onChange, placeholder, className, autoFocus }: { value: string; onChange: (v: string) => void; placeholder: string; className?: string; /** It was just opened with a button: ready to type. */ autoFocus?: boolean }) {
  return (
    <div className={cx('relative w-full max-w-[360px]', className)}>
      <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[20px] text-[#64748b]" />
      <input
        type="search"
        ref={(el) => { if (el && autoFocus && !el.dataset.met) { el.dataset.met = '1'; el.focus(); } }}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-12 w-full rounded-[14px] border border-[#cbd5e1] bg-white pl-11 pr-4 text-[15px] text-[#0f172a] placeholder:text-[#94a3b8] focus:outline-none focus:ring-2 focus:ring-[#0ea5e9]/40"
      />
    </div>
  );
}

export function FilterPills<T extends string>({
  options,
  value,
  onChange,
}: {
  options: Array<{ id: T; label: string; count?: number }>;
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="group">
      {options.map((o) => {
        const on = o.id === value;
        return (
          <button
            key={o.id}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(o.id)}
            className={cx(
              'inline-flex h-11 items-center gap-2 rounded-full px-4 text-[15px] font-semibold transition-all duration-200 active:scale-95',
              on ? 'fa-harbour fa-harbour-hover' : 'border border-[#e2e8f0] bg-white text-[#0f172a] hover:bg-[#f8fafc]',
            )}
          >
            {o.label}
            {o.count != null ? (
              <span className={cx('rounded-full px-2 text-[12px] font-semibold', on ? 'bg-white/25 text-white' : 'bg-[#f1f5f9] text-[#334155]')}>
                {o.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export function Select({ value, onChange, options, label }: { value: string; onChange: (v: string) => void; options: Array<{ value: string; label: string }>; label: string }) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-12 rounded-[14px] border border-[#cbd5e1] bg-white pl-4 pr-10 text-[15px] font-semibold text-[#0f172a] focus:outline-none focus:ring-2 focus:ring-[#0ea5e9]/40"
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/* ── Company colours and avatar ──────────────────────────────────────────── */

const COMPANY_GRADIENTS: Array<{ from: string; to: string }> = [
  { from: '#14b8a6', to: '#22d3ee' },
  { from: '#6366f1', to: '#38bdf8' },
  { from: '#f97316', to: '#facc15' },
  { from: '#f43f5e', to: '#fb923c' },
  { from: '#84cc16', to: '#10b981' },
  { from: '#a855f7', to: '#ec4899' },
  { from: '#0ea5e9', to: '#2dd4bf' },
];

/** Same company, same colour, every time (keyed by organization id). */
export function companyGradient(key: string): { from: string; to: string; css: string } {
  let h = 0;
  for (let i = 0; i < key.length; i += 1) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  const g = COMPANY_GRADIENTS[h % COMPANY_GRADIENTS.length];
  return { ...g, css: `linear-gradient(135deg, ${g.from} 0%, ${g.to} 100%)` };
}

export function initials(name: string): string {
  const words = name.replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

export function CompanyAvatar({ id, name, size = 40, ring }: { id: string; name: string; size?: 24 | 32 | 40 | 48 | 64 | 72; ring?: boolean }) {
  const g = companyGradient(id);
  const text = size >= 64 ? 'text-[24px]' : size >= 40 ? 'text-[16px]' : 'text-[11px]';
  const radius = size >= 48 ? 'rounded-[14px]' : size >= 32 ? 'rounded-[10px]' : 'rounded-[6px]';
  return (
    <span
      className={cx('fa-head inline-flex shrink-0 items-center justify-center font-bold text-white shadow-sm', radius, text, ring && 'ring-4 ring-white')}
      style={{ width: size, height: size, background: g.css }}
      aria-hidden
    >
      {initials(name)}
    </span>
  );
}

export function PersonAvatar({ name, size = 40 }: { name: string; size?: 32 | 40 }) {
  const g = companyGradient(`person:${name}`);
  return (
    <span
      className={cx('inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white', size === 32 ? 'text-[11px]' : 'text-[13px]')}
      style={{ width: size, height: size, background: g.css }}
      aria-hidden
    >
      {initials(name)}
    </span>
  );
}

export function PlateBox({ plate }: { plate: string }) {
  return (
    <span className="inline-flex shrink-0 items-center rounded-[8px] border border-[#cbd5e1] bg-white px-2 py-0.5 text-[13px] font-bold tracking-wide text-[#0f172a]">
      {plate}
    </span>
  );
}

/* ── Tabs (pill bar, used on the company page and Settings) ──────────────── */

export function PillTabs<T extends string>({ tabs, value, onChange }: { tabs: Array<{ id: T; label: string; count?: number }>; value: T; onChange: (v: T) => void }) {
  return <FilterPills options={tabs} value={value} onChange={onChange} />;
}

/* ── Overlay ─────────────────────────────────────────────────────────────── */

export function Overlay({
  title,
  icon,
  tone = 'teal',
  onClose,
  children,
  footer,
  width = 580,
}: {
  title: string;
  icon: string;
  tone?: Tone;
  onClose: () => void;
  children: React.ReactNode;
  footer: React.ReactNode;
  width?: number;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-[#334155]/45 backdrop-blur-[6px]" onClick={onClose} />
      <div className="relative max-h-[92vh] w-full overflow-y-auto rounded-[24px] bg-white p-8 shadow-[0_24px_60px_-20px_rgba(15,23,42,0.45)]" style={{ maxWidth: width }}>
        <div className="mb-5 flex items-start justify-between gap-4">
          <div className="flex items-center gap-4">
            <IconCircle tone={tone} icon={icon} size={48} />
            <h2 className="fa-head text-[22px] font-bold leading-[30px] text-[#0f172a]">{title}</h2>
          </div>
          <Button kind="secondary" size="sm" icon="close" onClick={onClose}>
            Close
          </Button>
        </div>
        <div className="space-y-5 text-[15px] text-[#475569]">{children}</div>
        <div className="mt-7 flex flex-wrap justify-end gap-3">{footer}</div>
      </div>
    </div>
  );
}

export function Field({ label, children, help }: { label: string; children: React.ReactNode; help?: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-2 block text-[14px] font-semibold text-[#0f172a]">{label}</span>
      {children}
      {help ? <span className="mt-2 block text-[13px] text-[#64748b]">{help}</span> : null}
    </label>
  );
}

export const inputCls =
  'w-full rounded-[14px] border border-[#cbd5e1] bg-white px-4 py-3 text-[15px] text-[#0f172a] placeholder:text-[#94a3b8] focus:outline-none focus:ring-2 focus:ring-[#0ea5e9]/40';

/* ── Loading / empty / error ─────────────────────────────────────────────── */

export function LoadingRows({ rows = 5 }: { rows?: number }) {
  return (
    <div className="fa-card space-y-5 p-8" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-4">
          <div className="fa-shimmer h-10 w-10 rounded-full" />
          <div className="fa-shimmer h-4 rounded-full" style={{ width: `${30 + ((i * 13) % 25)}%` }} />
          <div className="ml-auto fa-shimmer h-4 w-28 rounded-full" />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({ icon, title, body, action }: { icon: string; title: string; body?: string; action?: React.ReactNode }) {
  return (
    <div className="fa-card flex flex-col items-center px-8 py-14 text-center">
      <IconCircle tone="teal" icon={icon} size={48} />
      <h3 className="fa-head mt-4 text-[18px] font-bold text-[#0f172a]">{title}</h3>
      {body ? <p className="mt-1 text-[15px] text-[#475569]">{body}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function ErrorState({ title, onRetry }: { title: string; onRetry: () => void }) {
  return (
    <div className="fa-card flex flex-col items-center px-8 py-14 text-center">
      <IconCircle tone="rose" icon="cloud_off" size={48} />
      <h3 className="fa-head mt-4 text-[18px] font-bold text-[#0f172a]">{title}</h3>
      <p className="mt-1 text-[15px] text-[#475569]">Check your connection and try again.</p>
      <div className="mt-5">
        <Button kind="primary" onClick={onRetry}>
          Try again
        </Button>
      </div>
    </div>
  );
}

/* ── Times in plain words (Jamaica time) ─────────────────────────────────── */

export function whenLabel(iso: string | null | undefined, nowMs = Date.now()): string {
  if (!iso) return '—';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '—';
  const min = Math.max(0, Math.round((nowMs - t) / 60_000));
  if (min < 1) return 'Just now';
  if (min < 60) return `${min} min ago`;
  if (min < 12 * 60) return `${Math.round(min / 60)} h ago`;
  const d = new Date(t);
  const tz = 'America/Jamaica';
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: tz });
  const dayKey = (x: Date) => x.toLocaleDateString('en-CA', { timeZone: tz });
  const yesterday = new Date(nowMs - 86_400_000);
  if (dayKey(d) === dayKey(yesterday)) return `Yesterday · ${time}`;
  const day = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: tz }).replace(',', '');
  return `${day} · ${time}`;
}

export function dateLabel(iso: string | null | undefined): string {
  if (!iso) return '—';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '—';
  return new Date(t)
    .toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/Jamaica' })
    .replace(',', '');
}
