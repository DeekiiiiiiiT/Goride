import type { QueryClient } from '@tanstack/react-query';

/**
 * With no signal React Query pauses a read instead of failing it: not loading, not failed, no data. Pages read that
 * as "nothing here" and said "No drivers yet" or J$0.00. A read that has nothing saved to show now fails at once,
 * so the page shows its "Couldn't load" words. What was already loaded stays, and when the signal comes back the
 * paused read goes on by itself.
 */
export function failReadsWithNoSignal(client: QueryClient): () => void {
  return client.getQueryCache().subscribe(({ type, query }) => {
    if (type !== 'updated') return;
    const { status, fetchStatus } = query.state;
    if (status === 'pending' && fetchStatus === 'paused') {
      query.setState({ status: 'error', fetchStatus: 'idle', error: new Error('No signal. Check your connection and try again.') });
    }
  });
}
