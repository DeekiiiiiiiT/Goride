import { execFileSync } from 'node:child_process';
import { createServer, type Server } from 'node:net';
import type { AddressInfo } from 'node:net';
import type { Page } from '@playwright/test';
import { TESTCOPY_API, TESTCOPY_DB_CONTAINER, TESTCOPY_SLOT } from '../testcopySlot';

/**
 * Real confirm and reset emails on the test copy. Its own sign-in server confirms everybody at once
 * and has no mail, so this starts a second one (same image, same local database) that does ask for a
 * confirm link, and hands its mail to a tiny mailbox in this process. Nothing leaves this computer.
 */
const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8' }).trim();
const LOCAL_AUTH = TESTCOPY_DB_CONTAINER.replace('supabase_db_', 'supabase_auth_');
const NAME = `roam_mail_auth_${TESTCOPY_SLOT}_${process.pid}`; // one per Playwright worker

export type MailAuth = {
  url: string;
  /** The page's sign-in calls go to this server. */
  use: (page: Page) => Promise<void>;
  /** The link in the newest email to this address (waits for `n` emails). */
  link: (to: string, n?: number) => Promise<string>;
  stop: () => void;
};

const decode = (raw: string) =>
  raw.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/&amp;/g, '&');

function mailbox(mails: { to: string; body: string }[]): Server {
  return createServer((socket) => {
    let to = '';
    let body: string | null = null;
    let held = '';
    socket.on('error', () => undefined);
    socket.write('220 test\r\n');
    socket.on('data', (chunk) => {
      held += chunk.toString('latin1');
      for (;;) {
        if (body !== null) {
          const end = held.indexOf('\r\n.\r\n');
          if (end < 0) return;
          mails.push({ to, body: decode(held.slice(0, end)) });
          held = held.slice(end + 5);
          body = null;
          socket.write('250 ok\r\n');
          continue;
        }
        const nl = held.indexOf('\r\n');
        if (nl < 0) return;
        const line = held.slice(0, nl);
        held = held.slice(nl + 2);
        if (/^RCPT TO:/i.test(line)) to = /<([^>]+)>/.exec(line)?.[1].toLowerCase() ?? '';
        if (/^DATA/i.test(line)) {
          body = '';
          socket.write('354 go\r\n');
        } else if (/^QUIT/i.test(line)) {
          socket.end('221 bye\r\n');
        } else socket.write('250 ok\r\n');
      }
    });
  });
}

export async function startMailAuth(returnLinks: string[]): Promise<MailAuth> {
  const mails: { to: string; body: string }[] = [];
  const server = mailbox(mails);
  await new Promise<void>((r) => server.listen(0, '0.0.0.0', r));
  const smtp = (server.address() as AddressInfo).port;

  const info = JSON.parse(docker('inspect', LOCAL_AUTH))[0];
  const network = Object.keys(info.NetworkSettings.Networks)[0];
  const change: Record<string, string> = {
    GOTRUE_MAILER_AUTOCONFIRM: 'false',
    GOTRUE_SMTP_HOST: 'host.docker.internal',
    GOTRUE_SMTP_PORT: String(smtp),
    GOTRUE_SMTP_MAX_FREQUENCY: '1ms',
    GOTRUE_RATE_LIMIT_VERIFY: '3000',
    GOTRUE_URI_ALLOW_LIST: returnLinks.join(','),
    // The links in the mail: this server answers them on /verify.
    GOTRUE_MAILER_URLPATHS_CONFIRMATION: 'http://mail-auth.test/verify',
    GOTRUE_MAILER_URLPATHS_RECOVERY: 'http://mail-auth.test/verify',
  };
  const env = (info.Config.Env as string[]).filter((e) => !(e.split('=')[0] in change));
  for (const [k, v] of Object.entries(change)) env.push(`${k}=${v}`);
  docker('run', '-d', '--rm', '--name', NAME, '--network', network, '-p', '127.0.0.1::9999', ...env.flatMap((e) => ['-e', e]), info.Config.Image, ...(info.Config.Cmd ?? []));
  const url = `http://${docker('port', NAME, '9999/tcp').split('\n')[0].trim()}`;
  for (let i = 0; ; i++) {
    const ok = await fetch(`${url}/health`).then((r) => r.ok, () => false);
    if (ok) break;
    if (i > 100) throw new Error(`The mail sign-in server did not start:\n${docker('logs', '--tail', '20', NAME)}`);
    await new Promise((r) => setTimeout(r, 200));
  }

  return {
    url,
    use: async (page) => {
      await page.route(`${TESTCOPY_API}/auth/v1/**`, async (route) => {
        const req = route.request();
        const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
        if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: { ...cors, 'access-control-allow-headers': (await req.headerValue('access-control-request-headers')) ?? '*' } });
        const headers = await req.allHeaders();
        delete headers.host;
        delete headers['content-length'];
        const res = await fetch(req.url().replace(`${TESTCOPY_API}/auth/v1`, url), { method: req.method(), headers, body: req.postData() ?? undefined, redirect: 'manual' });
        await route.fulfill({ status: res.status, headers: { ...cors, 'content-type': 'application/json' }, body: await res.text() });
      });
    },
    link: async (to, n = 1) => {
      for (let i = 0; i < 100; i++) {
        const mine = mails.filter((m) => m.to === to.toLowerCase());
        if (mine.length >= n) {
          const found = /http:\/\/mail-auth\.test\/verify[^\s"'<>]+/.exec(mine[mine.length - 1].body)?.[0];
          if (!found) throw new Error('No link in the email');
          return found.replace('http://mail-auth.test', url);
        }
        await new Promise((r) => setTimeout(r, 100));
      }
      throw new Error(`Email ${n} did not come`);
    },
    stop: () => {
      server.close();
      docker('rm', '-f', NAME);
    },
  };
}

/** Tapping the link in the mail: the server answers with the address the phone (or browser) opens next. */
export async function tapMailLink(link: string): Promise<string> {
  const res = await fetch(link, { redirect: 'manual' });
  const to = res.headers.get('location');
  if (!to) throw new Error(`The email link answered ${res.status}`);
  return to;
}
