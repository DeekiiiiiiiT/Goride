/**
 * Small shared pieces of the new Drivers look (avatar, status chip, tier chip, plate).
 * Styles live in ./driversLook.css under `.rfd`.
 */
import * as React from 'react';
import { Medal } from 'lucide-react';

/** Each driver gets their own gradient; picked from their id so it never changes. */
const AVATAR_GRADIENTS: Array<[string, string]> = [
  ['#6366f1', '#38bdf8'],
  ['#8b5cf6', '#ec4899'],
  ['#14b8a6', '#22d3ee'],
  ['#f97316', '#facc15'],
  ['#10b981', '#84cc16'],
  ['#ec4899', '#fb923c'],
  ['#3b82f6', '#8b5cf6'],
  ['#f59e0b', '#f43f5e'],
  ['#06b6d4', '#10b981'],
];
const INACTIVE_GRADIENT: [string, string] = ['#64748b', '#94a3b8'];

export function avatarGradient(seed: string, inactive = false): string {
  const [a, b] = inactive
    ? INACTIVE_GRADIENT
    : AVATAR_GRADIENTS[
        Math.abs(Array.from(seed || '?').reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)) %
          AVATAR_GRADIENTS.length
      ];
  return `linear-gradient(135deg, ${a} 0%, ${b} 100%)`;
}

export function initialsOf(name: unknown): string {
  const label = String(name ?? '').trim();
  const parts = label.split(/\s+/).filter(Boolean);
  const s = parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
  return s || '?';
}

export function DriverAvatar({
  id,
  name,
  avatarUrl,
  inactive = false,
  size = 44,
}: {
  id: string;
  name: string;
  avatarUrl?: string | null;
  inactive?: boolean;
  size?: number;
}) {
  const [broken, setBroken] = React.useState(false);
  const style: React.CSSProperties = {
    width: size,
    height: size,
    background: avatarGradient(id || name, inactive),
    fontSize: Math.round(size * 0.34),
  };
  return (
    <span
      aria-hidden="true"
      className="relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-bold text-white"
      style={style}
    >
      {avatarUrl && !broken ? (
        <img src={avatarUrl} alt="" className="h-full w-full object-cover" onError={() => setBroken(true)} />
      ) : (
        initialsOf(name)
      )}
    </span>
  );
}

export function StatusChip({ status }: { status: string }) {
  const s = String(status || '').toLowerCase();
  if (s === 'active') return <span className="rfd-chip rfd-chip-dot rfd-chip-good">Active</span>;
  if (s === 'inactive') return <span className="rfd-chip rfd-chip-dot rfd-chip-bad">Inactive</span>;
  if (s.includes('attention')) return <span className="rfd-chip rfd-chip-dot rfd-chip-warn">Needs attention</span>;
  return <span className="rfd-chip rfd-chip-dot rfd-chip-neutral">{status || 'Unknown'}</span>;
}

const TIER_STYLE: Record<string, React.CSSProperties> = {
  platinum: { background: 'linear-gradient(135deg,#334155,#64748b)', color: '#fff' },
  diamond: { background: 'linear-gradient(135deg,#22d3ee,#3b82f6)', color: '#fff' },
  gold: { background: 'linear-gradient(135deg,#fbbf24,#f59e0b)', color: '#0b1026' },
  silver: { background: 'linear-gradient(135deg,#e2e8f0,#cbd5e1)', color: '#0b1026' },
  bronze: { background: 'linear-gradient(135deg,#fdba74,#c2410c)', color: '#fff' },
};

/** One tier chip for the list, the header and every tab. Unknown tiers never pretend to be Bronze. */
export function TierChip({ tier, loading = false }: { tier?: string | null; loading?: boolean }) {
  if (loading) {
    return <span className="rfd-skel inline-block h-6 w-16 rounded-full" aria-label="Loading tier" />;
  }
  const raw = String(tier ?? '').trim();
  const key = raw.toLowerCase();
  const style = TIER_STYLE[key];
  if (!raw || !style) {
    return <span className="rfd-chip rfd-chip-neutral">{raw && !style ? raw : 'Tier not set'}</span>;
  }
  const label = key.charAt(0).toUpperCase() + key.slice(1);
  return (
    <span className="rfd-chip" style={style}>
      <Medal className="h-3.5 w-3.5" aria-hidden="true" />
      {label}
    </span>
  );
}

export function Plate({ children }: { children: React.ReactNode }) {
  return <span className="rfd-plate">{children}</span>;
}
