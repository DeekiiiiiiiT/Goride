import type { ReactNode } from 'react';
import { ApiError, messageOf } from '../lib/api';
import { useOnline } from '../lib/device';
import { Button, Thing, type ThingName } from './kit';

/** One look for loading, empty, no match, couldn't load and offline, on every page. */
export function State({ thing, title, text, children }: { thing: ThingName; title: string; text?: string; children?: ReactNode }) {
  return <div className="card rise flex w-full flex-col items-center gap-4 px-6 py-12 text-center"><Thing name={thing} size={88} className="!rounded-full" /><h2>{title}</h2>{text ? <p className="-mt-2 max-w-[340px] text-muted">{text}</p> : null}{children ? <div className="flex flex-wrap justify-center gap-3">{children}</div> : null}</div>;
}
export function LoadFailed({ what, error, retry }: { what: string; error?: unknown; retry: () => void }) {
  const online = useOnline();
  if (error instanceof ApiError && error.status === 404) return <State thing="search" title={error.message} />;
  if (error instanceof ApiError && error.status === 403) return <State thing="lock" title={error.message} />;
  if (!online) return <State thing="unplugged" title="You're offline" text="This opens when you're connected again." />;
  return <State thing="cone" title={`Couldn't load ${what}`} text={error instanceof ApiError && error.status === 429 ? messageOf(error) : undefined}><Button look="primary" icon="refresh" onClick={retry}>Try again</Button></State>;
}
export const NoMatch = ({ title = 'No match', onClear }: { title?: string; onClear: () => void }) => <State thing="search" title={title}><Button icon="close" onClick={onClear}>Clear search</Button></State>;
export function Loading({ rows = 5 }: { rows?: number }) {
  // Nothing can arrive while offline: say so instead of grey bars for ever. It loads by itself later.
  if (!useOnline()) return <State thing="unplugged" title="You're offline" text="This opens when you're connected again." />;
  return <div role="status" aria-label="Loading" className="card flex flex-col gap-3 p-4 md:p-6">{Array.from({ length: rows }, (_, i) => <span key={i} className="skeleton h-14" />)}</div>;
}
/** What every list is: loading, broken, empty, or its rows. */
export function ListState({ q, what, rows, empty, children }: { q: { isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown }; what: string; rows: number; empty: ReactNode; children: ReactNode }) {
  return q.isPending ? <Loading /> : q.isError && !rows ? <LoadFailed what={what} error={q.error} retry={() => void q.refetch()} /> : !rows ? <>{empty}</> : <>{children}</>;
}
export const ShowMore = ({ q }: { q: { hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown } }) => (q.hasNextPage ? <Button busy={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()} className="w-full md:w-fit">Show more</Button> : null);
