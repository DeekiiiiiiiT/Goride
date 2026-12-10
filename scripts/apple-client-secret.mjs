#!/usr/bin/env node
/**
 * Makes the "Secret Key (for OAuth)" Supabase needs for Sign in with Apple.
 *
 * Apple does not give you this secret directly: it is a signed token made from your
 * .p8 key file. It works for at most 6 months, then must be made again.
 *
 * Usage (PowerShell, one line):
 *   node scripts/apple-client-secret.mjs --team TEAMID --key KEYID --client co.roamfleet.signin --p8 "C:\path\AuthKey_KEYID.p8"
 *
 * Prints the secret and the date it stops working. Nothing is saved or sent anywhere.
 */
import { createPrivateKey, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

const teamId = arg('team');
const keyId = arg('key');
const clientId = arg('client');
const p8Path = arg('p8');

if (!teamId || !keyId || !clientId || !p8Path) {
  console.error('Missing a value. Example:');
  console.error(
    '  node scripts/apple-client-secret.mjs --team ABCDE12345 --key XYZ987WVUT --client co.roamfleet.signin --p8 "C:\\Users\\you\\Downloads\\AuthKey_XYZ987WVUT.p8"',
  );
  process.exit(1);
}

const b64url = (buf) => Buffer.from(buf).toString('base64url');

const now = Math.floor(Date.now() / 1000);
const expires = now + 180 * 24 * 60 * 60; // Apple's limit is 6 months.

const header = { alg: 'ES256', kid: keyId, typ: 'JWT' };
const payload = {
  iss: teamId,
  iat: now,
  exp: expires,
  aud: 'https://appleid.apple.com',
  sub: clientId,
};

const signingInput = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
const key = createPrivateKey(readFileSync(p8Path, 'utf8'));
const signature = sign('sha256', Buffer.from(signingInput), { key, dsaEncoding: 'ieee-p1363' });

const secret = `${signingInput}.${b64url(signature)}`;

console.log('\nPaste this into Supabase → Apple → "Secret Key (for OAuth)":\n');
console.log(secret);
console.log(
  `\nThis secret stops working on ${new Date(expires * 1000).toUTCString()}. Make a new one before then.\n`,
);
