/**
 * LOCAL TEST COPY ONLY: makes the test owner's 6-digit sign-in code so nobody has to run
 * `pnpm testcopy:code` by hand. The sign-in itself still asks for the code, exactly like live.
 *
 * Three locks, all needed:
 *  1. the app was built in `testcopy` mode (live builds are `production`, so this returns null and
 *     the bundler drops the rest);
 *  2. the key is in VITE_TESTCOPY_TOTP_SECRET, which only `scripts/testcopy.mjs` writes, into the
 *     git-ignored apps/admin/.env.testcopy;
 *  3. the app talks to a server on this computer (127.0.0.1 / localhost).
 */
/** The one test account whose code the test copy knows (scripts/lib/testcopyLocal.mjs, dominionOwner). */
export const TESTCOPY_OWNER_EMAIL = 'testdominion-owner@local.test';

export function testcopyTotpSecret(): string | null {
  if (import.meta.env.MODE !== 'testcopy') return null;
  const secret = String(import.meta.env.VITE_TESTCOPY_TOTP_SECRET ?? '').trim();
  if (!secret) return null;
  const api = String(import.meta.env.VITE_SUPABASE_URL ?? '');
  if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(api)) return null;
  return secret;
}

function base32Decode(input: string): Uint8Array {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const clean = input.toUpperCase().replace(/=+$/, '').replace(/\s+/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = alphabet.indexOf(ch);
    if (idx < 0) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

/** Standard 30-second, 6-digit code (same maths as scripts/lib/testcopyLocal.mjs totpCode). */
export async function totpNow(secret: string, now = Date.now()): Promise<string> {
  const counter = Math.floor(now / 1000 / 30);
  const msg = new ArrayBuffer(8);
  const view = new DataView(msg);
  view.setUint32(0, Math.floor(counter / 2 ** 32));
  view.setUint32(4, counter >>> 0);
  const key = await crypto.subtle.importKey('raw', base32Decode(secret).buffer as ArrayBuffer, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg));
  const offset = mac[mac.length - 1] & 0xf;
  const bin = ((mac[offset] & 0x7f) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3];
  return String(bin % 1_000_000).padStart(6, '0');
}
