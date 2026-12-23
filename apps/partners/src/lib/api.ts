import { getSupabaseFunctionsBaseUrl, publicAnonKey } from '@roam/api-client';
import { supabase } from './auth';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public body: Record<string, any> = {}) { super(message); }
  get fieldErrors(): Record<string, string> { return this.body.fieldErrors ?? {}; }
  /** The server never answered, so nothing is known about the save. */
  get noAnswer() { return this.status === 0; }
}

export const newKey = () => crypto.randomUUID();

type Options = { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown; /** A photo, sent as it is. */ bytes?: Uint8Array; key?: string; signedOut?: boolean; signal?: AbortSignal };

/** The one way to talk to the server. */
export async function api<T>(path: string, o: Options = {}): Promise<T> {
  const { data } = o.signedOut ? { data: { session: null } } : await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!o.signedOut && !token) throw new ApiError(401, 'signed_out', 'Sign in again.');
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), o.bytes ? 90000 : 30000);
  o.signal?.addEventListener('abort', () => stop.abort(), { once: true });
  let res: Response;
  try {
    res = await fetch(`${getSupabaseFunctionsBaseUrl()}/partners${path}`, {
      method: o.method ?? 'GET',
      headers: {
        apikey: publicAnonKey, Authorization: `Bearer ${token ?? publicAnonKey}`,
        ...(o.body !== undefined ? { 'Content-Type': 'application/json' } : o.bytes ? { 'Content-Type': 'application/octet-stream' } : {}),
        ...(o.key ? { 'Idempotency-Key': o.key } : {}),
      },
      body: o.bytes ? o.bytes as BodyInit : o.body === undefined ? undefined : JSON.stringify(o.body), signal: stop.signal,
    });
  } catch (e) {
    if (o.signal?.aborted) throw e;
    throw new ApiError(0, 'no_answer', navigator.onLine ? "Roam didn't answer. Try again." : "You're offline. Connect and try again.");
  } finally { clearTimeout(timer); }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    let message = typeof body.message === 'string' ? body.message : 'Something went wrong. Try again.';
    if (res.status === 429 && body.retryAfter > 60) message = `${message.replace(/\.$/, '')}. Try again in ${Math.ceil(body.retryAfter / 60)} minutes.`;
    throw new ApiError(res.status, body.code ?? 'error', message, body);
  }
  return body as T;
}

export function qs(values: Record<string, string | number | boolean | null | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(values)) if (v !== undefined && v !== null && v !== '' && v !== false) q.set(k, v === true ? '1' : String(v));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
