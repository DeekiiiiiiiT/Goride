import { RefreshCw, WifiOff } from 'lucide-react';
import '../../vault/vault.css';
import './home.css';

/** Home's own shapes, empty. */
export function HomeLoading() {
  return (
    <div className="dv dv-home" aria-busy="true" data-testid="home-loading">
      <span className="dv-sr" role="status">Loading Overview</span>
      <div className="dv-title" aria-hidden><h1 className="dv-desk">Overview</h1></div>
      <div className="dv-row1" aria-hidden>
        <div className="dv-core"><div className="dv-ring dv-sk" /><div className="dv-split-sk dv-sk" /></div>
        <div className="dv-cells">
          {Array.from({ length: 5 }, (_, i) => <div key={i} className={`dv-cell dv-sk${i < 2 ? ' is-wide' : ''}`} />)}
        </div>
      </div>
    </div>
  );
}

export function HomeFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="dv dv-home">
      <div className="dv-none is-page" role="alert">
        <span className="dv-tile" style={{ '--c': 'var(--dv-stations)' } as React.CSSProperties} aria-hidden><WifiOff size={26} /></span>
        <h1>Couldn’t load Overview</h1>
        <button type="button" className="dv-btn is-go" onClick={onRetry}><RefreshCw size={18} aria-hidden />Try again</button>
      </div>
    </div>
  );
}

/** One part didn't load; the rest of Home still works. */
export function PartFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="dv-none" role="alert">
      Couldn’t load this
      <button type="button" className="dv-btn" onClick={onRetry}><RefreshCw size={17} aria-hidden />Try again</button>
    </div>
  );
}
