import React from 'react';
import { Download, RefreshCw, X } from 'lucide-react';
import { usePwa } from './pwaContext';

/** Inline styles: Enterprise Tailwind may not include Fleet-only utilities; never hide the CTA. */
/** Stitch look: secondary amber-outline button, 48px, brown ink. */
const updateBtnStyle: React.CSSProperties = {
  flexShrink: 0,
  height: 48,
  padding: '0 18px',
  borderRadius: 14,
  border: '1.5px solid #f59e0b',
  background: '#ffffff',
  color: '#92400e',
  fontSize: 15,
  fontWeight: 600,
  cursor: 'pointer',
};

const iconCircleStyle: React.CSSProperties = {
  flexShrink: 0,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: 44,
  height: 44,
  borderRadius: 9999,
  background: '#fef3c7',
  color: '#d97706',
};

/** Under 1024px the signed-in app has a floating bottom bar: keep the banner above it (not on sign-in). */
function useAboveBottomBar(): boolean {
  const query = '(max-width: 1023px)';
  const [compact, setCompact] = React.useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(query).matches : false,
  );
  React.useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(query);
    const on = () => setCompact(mq.matches);
    on();
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return compact && typeof document !== 'undefined' && !!document.querySelector('[data-fleet-bottom-bar]');
}

const dismissBtnStyle: React.CSSProperties = {
  flexShrink: 0,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: 44,
  height: 44,
  borderRadius: 9999,
  border: 'none',
  background: 'transparent',
  color: '#94a3b8',
  cursor: 'pointer',
};

const bannerStyle: React.CSSProperties = {
  position: 'fixed',
  bottom: 16,
  left: 16,
  right: 16,
  zIndex: 2147483646,
  margin: '0 auto',
  maxWidth: 512,
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  padding: '12px 12px 12px 16px',
  borderRadius: 20,
  border: '1px solid #fde68a',
  background: '#ffffff',
  boxShadow: '0 20px 40px -20px rgba(79, 70, 229, 0.35)',
};

/** Floating install + update chrome (mount under PwaProvider). */
export function PwaLifecycleHost() {
  const {
    appName,
    canInstall,
    installing,
    promptInstall,
    dismissInstall,
    needRefresh,
    applyUpdate,
    dismissUpdate,
  } = usePwa();
  const aboveBar = useAboveBottomBar();
  const placed: React.CSSProperties = aboveBar
    ? { ...bannerStyle, left: 20, right: 20, bottom: 'calc(env(safe-area-inset-bottom, 0px) + 92px)' }
    : { ...bannerStyle, bottom: 24 };

  return (
    <>
      {needRefresh && (
        <div
          role="status"
          style={placed}
          onClick={applyUpdate}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              applyUpdate();
            }
          }}
        >
          <span style={iconCircleStyle} aria-hidden>
            <RefreshCw className="h-5 w-5" />
          </span>
          <div style={{ minWidth: 0, flex: 1 }}>
            <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: '#0b1026' }}>
              Update available
            </p>
            <p style={{ margin: '2px 0 0', fontSize: 13, color: '#475569' }}>
              Tap Update to restart {appName} with the latest version.
            </p>
          </div>
          <button
            type="button"
            style={updateBtnStyle}
            onClick={(e) => {
              e.stopPropagation();
              applyUpdate();
            }}
          >
            Update
          </button>
          <button
            type="button"
            aria-label="Dismiss update"
            style={dismissBtnStyle}
            onClick={(e) => {
              e.stopPropagation();
              dismissUpdate();
            }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {canInstall && !needRefresh && (
        <div
          role="dialog"
          aria-label={`Install ${appName}`}
          style={{ ...placed, border: '1px solid #e9ecf5', zIndex: 2147483645 }}
        >
          <Download
            className="h-5 w-5 shrink-0"
            style={{ color: '#d97706', flexShrink: 0 }}
            aria-hidden
          />
          <div style={{ minWidth: 0, flex: 1 }}>
            <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: '#0f172a' }}>
              Install {appName}
            </p>
            <p style={{ margin: '2px 0 0', fontSize: 12, color: '#64748b' }}>
              Add to your desktop for quick access — same live dashboard, own window.
            </p>
          </div>
          <button
            type="button"
            style={{ ...updateBtnStyle, opacity: installing ? 0.6 : 1 }}
            disabled={installing}
            onClick={() => void promptInstall()}
          >
            {installing ? 'Installing…' : 'Install'}
          </button>
          <button
            type="button"
            aria-label="Dismiss install"
            style={dismissBtnStyle}
            onClick={dismissInstall}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </>
  );
}

/** Compact CTA for login footer — only when browser can install. */
export function InstallAppButton({ className }: { className?: string }) {
  const { appName, canInstallAnytime, installing, promptInstall, standalone } = usePwa();

  if (standalone || !canInstallAnytime) return null;

  return (
    <button
      type="button"
      className={
        className ??
        'inline-flex h-10 w-full items-center justify-center rounded-lg border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50'
      }
      disabled={installing}
      onClick={() => void promptInstall()}
    >
      <Download className="mr-2 h-4 w-4" aria-hidden />
      {installing ? 'Installing…' : `Install ${appName} on this computer`}
    </button>
  );
}

/** Settings/Help card — 4-step install path for fleet owners. */
export function InstallDesktopGuideCard() {
  const { appName, canInstallAnytime, installing, promptInstall, standalone } = usePwa();

  return (
    <div className="flex gap-4 rounded-2xl bg-[#f5f6fe] p-4 md:flex-col md:gap-0 md:p-5 dark:bg-slate-800/60">
      <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#fef3c7] text-[#d97706] md:mb-4">
        <Download className="h-5 w-5" aria-hidden />
      </span>
      <div className="min-w-0">
      <h3 className="mb-1.5 text-[15px] font-bold text-[#0b1026] dark:text-slate-100">Install on desktop</h3>
      <p className="mb-2 text-[13px] leading-[20px] text-[#475569] dark:text-slate-300">
        Open {appName} in Chrome or Edge → Install → desktop icon → opens in its own window with
        live data.
      </p>
      {standalone ? (
        <p className="text-[12px] font-semibold text-emerald-600">
          You’re already using the installed app.
        </p>
      ) : canInstallAnytime ? (
        <button
          type="button"
          style={updateBtnStyle}
          disabled={installing}
          onClick={() => void promptInstall()}
        >
          {installing ? 'Installing…' : `Install ${appName}`}
        </button>
      ) : (
        <p className="text-[12px] leading-[18px] text-[#64748b] dark:text-slate-400">
          In Chrome or Edge, open the menu (⋮), choose Install app or Apps → Install this site as an app.
        </p>
      )}
      </div>
    </div>
  );
}
