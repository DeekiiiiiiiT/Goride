import { describe, expect, it } from 'vitest';
import { testcopyTotpSecret, totpNow } from './testcopyCode';

describe('test copy sign-in code', () => {
  it('matches the standard TOTP test vector', async () => {
    // RFC 6238 SHA-1 key "12345678901234567890" in base32; at 59 s the 8-digit code is 94287082.
    expect(await totpNow('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 59_000)).toBe('287082');
  });

  it('is off outside the test copy build', () => {
    expect(import.meta.env.MODE).not.toBe('testcopy');
    expect(testcopyTotpSecret()).toBeNull();
  });
});
