/** The few storage calls the backup needs (put, get, list), signed for R2. It has no delete on purpose. */
import { openAsBlob } from 'node:fs';
import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { EMPTY_SHA256, sha256Hex, signRequest, uriEncode } from '../r2-migration/sigv4.mjs';

const unxml = (s) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&');
const tag = (xml, name) => unxml(xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1] ?? '');

export class Bucket {
  constructor({ endpoint, bucket, accessKeyId, secretAccessKey }) {
    this.base = `${endpoint.replace(/\/+$/, '')}/${bucket}`;
    this.name = bucket;
    this.creds = { accessKeyId, secretAccessKey, region: 'auto' };
  }

  async #send(method, url, { headers = {}, payloadHash = EMPTY_SHA256, body, timeoutMs = 60_000 } = {}) {
    const signed = signRequest({ creds: this.creds, method, url, headers, payloadHash });
    const res = await fetch(url, { method, headers: signed, body, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) {
      const code = tag(await res.text().catch(() => ''), 'Code');
      throw Object.assign(new Error(`storage ${method} on ${this.name} answered ${res.status}${code ? ` ${code}` : ''}`), { status: res.status });
    }
    return res;
  }

  #url(key) {
    return `${this.base}/${uriEncode(key, false)}`;
  }

  /** The server checks the body against sha256, so half a file can never be stored. */
  async putFile(key, path, sha256) {
    const body = await openAsBlob(path);
    await this.#send('PUT', this.#url(key), { headers: { 'content-type': 'application/octet-stream' }, payloadHash: sha256, body, timeoutMs: 15 * 60_000 });
  }

  async putText(key, text) {
    await this.#send('PUT', this.#url(key), { headers: { 'content-type': 'application/json' }, payloadHash: sha256Hex(text), body: text });
  }

  async getText(key) {
    return (await this.#send('GET', this.#url(key))).text();
  }

  async getFile(key, path) {
    const res = await this.#send('GET', this.#url(key), { timeoutMs: 15 * 60_000 });
    await pipeline(Readable.fromWeb(res.body), createWriteStream(path));
  }

  /** Every object under a prefix: [{ key, etag, size }]. */
  async list(prefix = '') {
    const out = [];
    let token;
    do {
      const query = [['list-type', '2'], ['prefix', prefix], ...(token ? [['continuation-token', token]] : [])]
        .map(([k, v]) => `${uriEncode(k)}=${uriEncode(v)}`).join('&');
      const xml = await (await this.#send('GET', `${this.base}?${query}`)).text();
      for (const [, item] of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
        out.push({ key: tag(item, 'Key'), etag: tag(item, 'ETag').replace(/"/g, ''), size: Number(tag(item, 'Size')) });
      }
      token = tag(xml, 'IsTruncated') === 'true' ? tag(xml, 'NextContinuationToken') : '';
    } while (token);
    return out;
  }
}
