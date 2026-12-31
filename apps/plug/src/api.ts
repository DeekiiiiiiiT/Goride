import { getSupabaseFunctionsBaseUrl, supabaseAnonFunctionHeaders } from '@roam/api-client';
import { supabasePlugApp } from './authClient';

const catalog = `${getSupabaseFunctionsBaseUrl()}/platform-catalog`;
const explorer = `${getSupabaseFunctionsBaseUrl()}/explorer`;

async function authHeaders(): Promise<Record<string, string>> {
  const { data } = await supabasePlugApp.auth.getSession();
  const token = data.session?.access_token;
  return token
    ? { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
    : { 'Content-Type': 'application/json' };
}

export async function publicGet<T>(path: string): Promise<T> {
  const versioned = path.startsWith('/v1/') ? path : `/v1${path}`;
  const response = await fetch(`${catalog}${versioned}`, {
    headers: { ...supabaseAnonFunctionHeaders(), 'x-roam-app': 'plug' },
  });
  const body = await response.json();
  if (!response.ok) throw Object.assign(new Error(body.error || 'Could not load that'), { status: response.status });
  return body as T;
}

/** A public call that writes. Nothing about who made it is sent. It goes on when the phone app or another page opens. */
export async function publicPost(path: string, payload: unknown): Promise<boolean> {
  const response = await fetch(`${catalog}/v1${path}`, { method: 'POST', keepalive: true, headers: { ...supabaseAnonFunctionHeaders(), 'Content-Type': 'application/json', 'x-roam-app': 'plug' }, body: JSON.stringify(payload) });
  return response.ok;
}

let gateOpen = false;
let releaseJoin = () => {};
let joinGate: Promise<void> = new Promise<void>((resolve) => {
  releaseJoin = resolve;
});

/** Hold Garage and the other signed-in calls until Plug membership is written. */
export function holdPlugCalls() {
  if (!gateOpen) return;
  gateOpen = false;
  joinGate = new Promise<void>((resolve) => {
    releaseJoin = resolve;
  });
}

export function releasePlugCalls() {
  if (gateOpen) return;
  gateOpen = true;
  releaseJoin();
  releaseJoin = () => {};
}

export async function plugSend<T>(path: string, method: string, payload?: unknown, waitForJoin = true, /** The same request sent again has the same key, so it's done once. */ key?: string): Promise<T> {
  if (waitForJoin) await joinGate;
  const response = await fetch(`${explorer}${path}`, {
    method,
    headers: supabaseAnonFunctionHeaders({ ...(await authHeaders()), ...(key ? { 'Idempotency-Key': key } : {}) }),
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  return plugAnswer<T>(response);
}
/** A photo or a PDF, for the signed-in person. */
export async function plugSendForm<T>(path: string, form: FormData, signal?: AbortSignal): Promise<T> {
  await joinGate;
  const { 'Content-Type': _json, ...headers } = supabaseAnonFunctionHeaders(await authHeaders()) as Record<string, string>;
  return plugAnswer<T>(await fetch(`${explorer}${path}`, { method: 'POST', headers, body: form, signal }));
}
/** A picture already made small (packages/ui photo-file). The same one sent again is one. */
export async function plugSendBytes<T>(path: string, bytes: Uint8Array, key: string): Promise<T> {
  await joinGate;
  return plugAnswer<T>(await fetch(`${explorer}${path}`, { method: 'POST', headers: { ...supabaseAnonFunctionHeaders(await authHeaders()) as Record<string, string>, 'Content-Type': 'application/octet-stream', 'Idempotency-Key': key }, body: bytes as BodyInit }));
}
/** What the server said, or its words as an error. `body` holds the rest of what it said. */
async function plugAnswer<T>(response: Response): Promise<T> {
  const body = await response.json();
  if (!response.ok) throw Object.assign(new Error(body.error || 'Could not save that'), { status: response.status, body });
  return body as T;
}

export function googleDirections(lat: number, lng: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
}

export function wazeDirections(lat: number, lng: number): string {
  return `https://waze.com/ul?ll=${lat},${lng}&navigate=yes`;
}
