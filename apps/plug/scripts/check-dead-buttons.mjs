// Every button and link in Roam Plug does something, and nothing from the drawings or the removed ways to sign in is left.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');
const banned = ['sendCode', 'verifyCode', 'signInWithOtp', 'verifyOtp', 'Continue with phone', 'Sign Up with Phone', 'SMS alerts', 'phone-input', 'sign-up-with-phone', 'channel-sms', 'auth-client/src/supabase',
  // Pictures from the drawing tool's own address don't load for customers.
  'googleusercontent'];
const files = fs.readdirSync(src, { recursive: true }).map(String).filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name));

/** The opening tag at `from`: a ">" inside {...} or quotes doesn't end it. */
function tagAt(text, from) {
  let deep = 0, quote = '';
  for (let i = from; i < text.length; i += 1) {
    const c = text[i];
    if (quote) { if (c === quote && text[i - 1] !== '\\') quote = ''; continue; }
    if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === '{') deep += 1;
    else if (c === '}') deep -= 1;
    else if (c === '>' && !deep) return text.slice(from, i + 1);
  }
  return text.slice(from);
}

const failures = [];
let controls = 0;
for (const file of files) {
  const text = fs.readFileSync(path.join(src, file), 'utf8');
  for (const phrase of banned) if (text.includes(phrase)) failures.push(`${file} still has ${phrase}`);
  if (!file.endsWith('.tsx')) continue;
  for (const m of text.matchAll(/<(button|a|Btn)(?=[\s>/])/g)) {
    const tag = tagAt(text, m.index);
    controls += 1;
    // Always busy: it's a wait shown on a button. A pin in the map's own HTML: the map listens for its tap.
    if (/^<Btn busy\s*\/?>$/.test(tag) || (file.endsWith('map.tsx') && tag.includes('tabindex="-1"'))) continue;
    // {...rest} hands on what the page gave it.
    const works = m[1] === 'a' ? /\bhref=|\bonClick=|\{\.\.\./.test(tag) : /\bonClick=|\btype=("submit"|\{)|\bsubmit\b|\bhref=|\{\.\.\./.test(tag);
    if (!works) failures.push(`${file}:${text.slice(0, m.index).split('\n').length} does nothing: ${tag.replace(/\s+/g, ' ').slice(0, 120)}`);
  }
}
if (controls < 50) failures.push(`only ${controls} buttons and links found: is this looking in the right place?`);
if (failures.length) {
  console.error(failures.join('\n'));
  process.exit(1);
}
console.log(`plug controls ok (${controls} buttons and links in ${files.length} files)`);
