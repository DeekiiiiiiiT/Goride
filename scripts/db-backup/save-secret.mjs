#!/usr/bin/env node
/**
 * Puts the backup's settings in Google Secret Manager (docs/plans/nightly-backup.md). What is pasted is never
 * shown or written to disk, and a storage key has to open the backup storage before it is saved.
 *
 *   node scripts/db-backup/save-secret.mjs settings --project=<id> --host=<db host> --user=<db user> --endpoint=<R2 address>
 *   node scripts/db-backup/save-secret.mjs storage --project=<id>
 *   node scripts/db-backup/save-secret.mjs password --project=<id>   makes one, saves it, prints the SQL that sets it
 */
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { scramVerifier } from './rules.mjs';
import { Bucket } from './s3.mjs';

const [what] = process.argv.slice(2);
const arg = (name) => {
  const value = process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');
  if (!value || !/^[\w.:/-]+$/.test(value)) throw new Error(`--${name} is needed`);
  return value;
};
const project = arg('project');

/** The value goes through stdin, so it is never on a command line. `shell` because gcloud is a .cmd on Windows. */
function gcloud(args, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(`gcloud ${args} --project ${project}`, { shell: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(`Google refused: ${err.trim().slice(0, 300)}`))));
    child.stdin.end(input);
  });
}
const save = (name, value) => gcloud(`secrets versions add ${name} --data-file=-`, value);

/** Reads one pasted line and shows only stars. */
function ask(question) {
  process.stdout.write(question);
  return new Promise((resolve) => {
    let text = '';
    process.stdin.setRawMode(true).setEncoding('utf8').resume();
    const onData = (chunk) => {
      for (const c of chunk) {
        if (c === '\u0003') process.exit(1);
        if (c === '\r' || c === '\n') {
          process.stdin.off('data', onData).pause();
          process.stdout.write('\n');
          return resolve(text.trim());
        }
        if (c === '\b' || c === '\u007f') {
          if (text) process.stdout.write('\b \b');
          text = text.slice(0, -1);
        } else if (c >= ' ') {
          text += c;
          process.stdout.write('*');
        }
      }
    };
    process.stdin.on('data', onData);
  });
}

if (what === 'settings') {
  const keys = readFileSync(join(homedir(), 'roam-backup-public-keys.txt'), 'utf8').split(/\s+/).filter(Boolean);
  if (new Set(keys).size !== 2 || !keys.every((k) => /^age1[a-z0-9]{58}$/.test(k))) throw new Error('two public keys are needed: run check-keys.ps1');
  await save('BACKUP_SETTINGS', JSON.stringify({ PGHOST: arg('host'), PGUSER: arg('user'), BACKUP_S3_ENDPOINT: arg('endpoint'), BACKUP_AGE_RECIPIENTS: keys.join(',') }));
  console.log('Settings saved.');
} else if (what === 'storage') {
  const { BACKUP_S3_ENDPOINT: endpoint } = JSON.parse(await gcloud('secrets versions access latest --secret BACKUP_SETTINGS'));
  for (;;) {
    const accessKeyId = await ask('\nPaste the Access Key ID and press Enter: ');
    const secretAccessKey = await ask('Paste the Secret Access Key and press Enter: ');
    try {
      await new Bucket({ endpoint, bucket: 'roam-backups', accessKeyId, secretAccessKey }).list('daily/');
    } catch (error) {
      console.log(`That did not open the backup storage (${error.status ?? 'no answer'}). Check you copied both, then try again.`);
      continue;
    }
    await save('BACKUP_STORAGE_KEY', JSON.stringify({ BACKUP_ACCESS_KEY_ID: accessKeyId, BACKUP_SECRET_ACCESS_KEY: secretAccessKey }));
    break;
  }
  console.log('\nDone. The key works and is saved in Google. Tell Claude: storage key done.');
} else if (what === 'password') {
  // Nobody sees the password: Google gets it, the database gets only the check value.
  const password = randomBytes(32).toString('base64url');
  await save('BACKUP_PGPASSWORD', password);
  console.log(`alter role roam_backup password '${scramVerifier(password)}';`);
} else throw new Error('say what to save: settings, storage or password');
