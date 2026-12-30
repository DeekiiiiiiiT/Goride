import { getSupabaseFunctionsBaseUrl, supabaseAnonFunctionHeaders } from '@roam/api-client';
import { supabasePlugApp } from '../authClient';

/** Sends one photo to be read, and gives back what the server saw. */
async function send(path: string, file: File, signal: AbortSignal, more: Record<string, string> = {}): Promise<Record<string, unknown>> {
  const { data } = await supabasePlugApp.auth.getSession();
  const token = data.session?.access_token;
  const form = new FormData();
  for (const [key, value] of Object.entries(more)) form.append(key, value);
  form.append('file', file);
  const headers: Record<string, string> = { ...supabaseAnonFunctionHeaders() };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${getSupabaseFunctionsBaseUrl()}/explorer${path}`, { method: 'POST', headers, body: form, signal });
  const body = await response.json();
  if (!response.ok) throw Object.assign(new Error(body.error || 'Could not read the photo'), { code: body.code });
  return body;
}
const number = (v: unknown) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));

/** Reads a dashboard photo. Returns no number when the photo cannot be read. */
export async function scanPlugPhoto(file: File, signal: AbortSignal): Promise<{ reading: number | null }> {
  return { reading: number((await send('/odometer-scan', file, signal)).reading) };
}
/** Reads the pump or the receipt. A number it wasn't sure of comes back empty. */
export async function scanPumpPhoto(file: File, country: string | null, signal: AbortSignal): Promise<{ amount: number | null; litres: number | null }> {
  const said = await send('/pump-scan', file, signal, country ? { country } : {});
  return { amount: number(said.amount), litres: number(said.litres) };
}
