#!/usr/bin/env node
/**
 * Print the current 6-digit Dominion sign-in code for the LOCAL test copy owner
 * (testdominion-owner@local.test). The key lives only in the private logins file.
 *
 *   pnpm testcopy:code             slot a
 *   pnpm testcopy:code --slot=b    slot b (each slot has its own key, in its own logins file)
 */
import { ensureLogins, totpCode } from './lib/testcopyLocal.mjs';

const { data } = ensureLogins();
const secondsLeft = 30 - (Math.floor(Date.now() / 1000) % 30);
console.log(totpCode(data.dominionTotpSecret));
console.error(`(valid for about ${secondsLeft} more seconds)`);
