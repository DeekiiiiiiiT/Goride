import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../utils/supabase/info', () => ({ getSupabaseFunctionsBaseUrl: () => 'https://test.invalid' }));
vi.mock('../utils/authHeaders', () => ({ requireAuthHeaders: async () => ({}) }));
import { aiVerificationService, AiShareUsedError } from './aiVerificationService';

const answer = (status: number, body: unknown) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })));
afterEach(() => vi.unstubAllGlobals());

describe('a refused receipt scan or odometer check', () => {
  const words = "Today's reading is used up. Type it in, or try again tomorrow.";
  it("keeps the server's words when the share is used up", async () => {
    answer(429, { error: words, code: 'AI_ALLOWANCE_DAY' });
    for (const call of [() => aiVerificationService.processReceipt('x'), () => aiVerificationService.verifyOdometer(2, 1, 1)]) {
      const err = await call().catch((e) => e);
      expect(err).toBeInstanceOf(AiShareUsedError);
      expect(err.message).toBe(words);
    }
  });
  it('any other failure stays an ordinary error', async () => {
    answer(500, { error: 'boom' });
    const err = await aiVerificationService.processReceipt('x').catch((e) => e);
    expect(err).not.toBeInstanceOf(AiShareUsedError);
    expect(err.message).toMatch(/AI processing failed/);
  });
});
