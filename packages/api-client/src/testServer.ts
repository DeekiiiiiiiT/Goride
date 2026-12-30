/**
 * True when the app runs against a made-up server: the placeholder address the automatic checks use, or a
 * test copy on this computer. Problems there belong to the check, so they never go to Sentry.
 */
export function isTestServer(url: string | undefined): boolean {
  try {
    return ['example.supabase.co', '127.0.0.1', 'localhost'].includes(new URL(String(url).trim()).hostname);
  } catch {
    return false;
  }
}
