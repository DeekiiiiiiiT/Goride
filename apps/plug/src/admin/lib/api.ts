import { getSupabaseFunctionsBaseUrl, publicAnonKey } from '@roam/api-client';
import { sessionNow } from './auth';
import { checkLink, isOnline, linkWorks } from './link';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
  /** The server never answered, so nothing is known about the save. */
  get noAnswer() { return this.status === 0; }
}
export const newKey = () => crypto.randomUUID();
type Options = { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown; key?: string; signal?: AbortSignal };

/** The one way to talk to the server. Paths start with the server's name: /explorer/plug-admin/… (people, staff, the log) or /partners/… (stores). */
export async function api<T>(path: string, o: Options = {}): Promise<T> {
  const silent = () => new ApiError(0, 'no_answer', isOnline() ? "Roam didn't answer. Try again." : "You're offline. Connect and try again.");
  const began = Date.now(); const { session, fresh } = await sessionNow(15000);
  if (!session) throw new ApiError(401, 'signed_out', 'Sign in again.');
  if (!fresh) { void checkLink(); throw silent(); }
  const stop = new AbortController(); const timer = setTimeout(() => stop.abort(), Math.max(1000, 30000 - (Date.now() - began)));
  o.signal?.addEventListener('abort', () => stop.abort(), { once: true });
  let res: Response;
  try {
    res = await fetch(`${getSupabaseFunctionsBaseUrl()}${path}`, {
      method: o.method ?? 'GET',
      headers: { apikey: publicAnonKey, Authorization: `Bearer ${session.access_token}`, ...(o.body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(o.key ? { 'Idempotency-Key': o.key } : {}) },
      body: o.body === undefined ? undefined : JSON.stringify(o.body), signal: stop.signal,
    });
  } catch (e) {
    if (o.signal?.aborted) throw e;
    void checkLink(); throw silent();
  } finally { clearTimeout(timer); }
  linkWorks();
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    let message = typeof body.message === 'string' ? body.message : 'Something went wrong. Try again.';
    if (res.status === 429 && body.retryAfter > 60) message = `${message.replace(/\.$/, '')}. Try again in ${body.retryAfter >= 7200 ? `${Math.ceil(body.retryAfter / 3600)} hours` : `${Math.ceil(body.retryAfter / 60)} minutes`}.`;
    throw new ApiError(res.status, body.code ?? 'error', message);
  }
  return body as T;
}
export function qs(values: Record<string, string | number | boolean | null | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(values)) if (v !== undefined && v !== null && v !== '' && v !== false) q.set(k, v === true ? '1' : String(v));
  const s = q.toString(); return s ? `?${s}` : '';
}
export const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
