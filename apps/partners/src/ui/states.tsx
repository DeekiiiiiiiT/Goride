import type { ReactNode } from 'react';
import { ApiError, messageOf } from '../lib/api';
import { useOnline } from '../lib/device';
import { Button, cx, Icon } from './kit';

/** Shared states S1–S6, drawn once and used everywhere. */
export function StateCard({ icon, title, text, tone = 'primary', children }: { icon: string; title: string; text?: string; tone?: 'primary' | 'danger' | 'accent'; children?: ReactNode }) {
  const c = `var(--app-${tone})`;
  return (
    <div className="mx-auto flex w-full max-w-[520px] flex-col items-center gap-4 px-4 py-12 text-center">
      <span className="grid h-24 w-24 place-items-center rounded-full border-2" style={{ borderColor: c, color: c, background: `color-mix(in srgb, ${c} 10%, transparent)`, boxShadow: `0 0 24px color-mix(in srgb, ${c} 25%, transparent)` }}><Icon name={icon} size={40} /></span>
      <h2 className="!text-[22px]">{title}</h2>
      {text ? <p className="max-w-[340px] text-muted">{text}</p> : null}
      {children ? <div className="flex w-full flex-col gap-3 md:w-auto md:flex-row">{children}</div> : null}
    </div>
  );
}
export function LoadFailed({ what, error, retry }: { what: string; error?: unknown; retry: () => void }) {
  const online = useOnline();
  if (error instanceof ApiError && error.status === 404) return <StateCard icon="search" title={error.message} />;
  if (error instanceof ApiError && error.status === 403) return <StateCard icon="lock" title={error.message} />;
  return <StateCard icon="cloud_off" tone="danger" title={`Couldn't load ${what}`} text={online ? (error instanceof ApiError && error.status === 429 ? messageOf(error) : 'Check your connection and try again.') : "You're offline."}><Button look="primary" icon="refresh" onClick={retry}>Try again</Button></StateCard>;
}
export const NoMatch = ({ onClear, text = 'Try another word or number.' }: { onClear: () => void; text?: string }) => <StateCard icon="search" tone="accent" title="No match" text={text}><Button icon="close" onClick={onClear}>Clear search</Button></StateCard>;
export const NoAccess = ({ title, onBack, back = 'Go to Home' }: { title: string; onBack: () => void; back?: string }) => <StateCard icon="lock" title={title}><Button look="primary" onClick={onBack}>{back}</Button></StateCard>;

export function Loading({ rows = 6, rings }: { rows?: number; rings?: boolean }) {
  // Nothing can arrive while offline: say so instead of showing grey bars for ever. It loads by itself when the connection is back.
  if (!useOnline()) return <StateCard icon="wifi_off" title="You're offline" text="This opens when you're connected again." />;
  return (
    <div role="status" aria-label="Loading" className="flex flex-col gap-3">
      {rings ? <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="card flex flex-col items-center gap-3 p-4 md:p-6"><span className="skeleton h-[72px] w-[72px] !rounded-full" /><span className="skeleton h-3 w-20" /></div>)}</div> : null}
      {Array.from({ length: rows }, (_, i) => <div key={i} className="card flex items-center gap-3 p-4"><span className="skeleton h-11 w-11 !rounded-xl" /><span className="flex flex-1 flex-col gap-2"><span className={cx('skeleton h-4', i % 2 ? 'w-2/5' : 'w-3/5')} /><span className="skeleton h-3 w-1/4" /></span><span className="skeleton h-5 w-10" /></div>)}
    </div>
  );
}
export const LoadMore = ({ more, busy, onMore }: { more: boolean; busy: boolean; onMore: () => void }) => (more ? <Button busy={busy} onClick={onMore} className="w-full md:mx-auto md:w-auto">Load more</Button> : null);
