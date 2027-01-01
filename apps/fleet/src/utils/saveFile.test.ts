// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  native: true, readdir: vi.fn(), rmdir: vi.fn(), deleteFile: vi.fn(), writeFile: vi.fn(), appendFile: vi.fn(), share: vi.fn(), error: vi.fn(), print: vi.fn(),
}));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => h.native }, registerPlugin: () => ({ print: h.print }) }));
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Cache: 'CACHE' },
  Filesystem: { readdir: h.readdir, rmdir: h.rmdir, deleteFile: h.deleteFile, writeFile: h.writeFile, appendFile: h.appendFile },
}));
vi.mock('@capacitor/share', () => ({ Share: { share: h.share } }));
vi.mock('sonner', () => ({ toast: { error: h.error } }));
import { phoneFileName, printPage, saveFile, saveFiles, saveFromLink } from './saveFile';

const bytesOf = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

beforeEach(() => {
  vi.resetAllMocks();
  vi.restoreAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  h.native = true;
  h.readdir.mockRejectedValue(new Error('no folder yet'));
  h.rmdir.mockResolvedValue(undefined);
  h.deleteFile.mockResolvedValue(undefined);
  h.writeFile.mockImplementation(async (o: { path: string }) => ({ uri: `file:///cache/${o.path}` }));
  h.share.mockResolvedValue({});
  h.print.mockResolvedValue(undefined);
});

describe('saving a file in the phone app', () => {
  it('writes the whole file and opens the share window', async () => {
    expect(await saveFile('Trips.csv', 'a,b\n1,Montégo')).toBe('shared');
    const { path, data, directory } = h.writeFile.mock.calls[0][0];
    expect(path).toMatch(/^papers\/\d+\/Trips\.csv$/);
    expect(directory).toBe('CACHE');
    expect(new TextDecoder().decode(bytesOf(data))).toBe('a,b\n1,Montégo');
    expect(h.share).toHaveBeenCalledWith({ title: 'Trips.csv', files: [`file:///cache/${path}`] });
    expect(h.error).not.toHaveBeenCalled();
  });

  it('sends a large file in pieces that join back into the same file', async () => {
    const big = new Uint8Array(2_000_003).map((_, i) => (i * 7) % 251);
    await saveFile('backup.zip', new Blob([big], { type: 'application/zip' }));
    expect(h.appendFile).toHaveBeenCalledTimes(2);
    const pieces = [h.writeFile.mock.calls[0][0], ...h.appendFile.mock.calls.map((c) => c[0])];
    expect(new Set(pieces.map((p) => p.path)).size).toBe(1);
    const whole = new Uint8Array(await new Blob(pieces.map((p) => bytesOf(p.data))).arrayBuffer());
    expect(whole.length).toBe(big.length);
    expect(whole.every((b, i) => b === big[i])).toBe(true);
  });

  it('shares several files in one window', async () => {
    await saveFiles([{ name: 'pack.json', content: '{}', type: 'application/json' }, { name: 'sources.csv', content: 'a' }]);
    expect(h.share).toHaveBeenCalledTimes(1);
    expect(h.share.mock.calls[0][0].files).toHaveLength(2);
  });

  it('says nothing when the share window is closed', async () => {
    h.share.mockRejectedValue(new Error('Share canceled'));
    expect(await saveFile('a.csv', 'x')).toBe('closed');
    expect(h.error).not.toHaveBeenCalled();
  });

  it('says so when the phone is full or the share window fails', async () => {
    h.writeFile.mockRejectedValueOnce(new Error('ENOSPC'));
    expect(await saveFile('a.csv', 'x')).toBe('failed');
    expect(h.share).not.toHaveBeenCalled();
    h.share.mockRejectedValueOnce(new Error('No app'));
    expect(await saveFile('a.csv', 'x')).toBe('failed');
    expect(h.error.mock.calls).toEqual([['The file could not be shared. Try again.'], ['The file could not be shared. Try again.']]);
  });

  it('clears old files and keeps the ones another app may still be reading', async () => {
    const now = Date.now();
    h.readdir.mockResolvedValue({ files: [
      { name: String(now - 60_000), type: 'directory' }, { name: String(now - 7_200_000), type: 'directory' }, { name: 'Agreement R-1.pdf', type: 'file' },
    ] });
    await saveFile('a.csv', 'x');
    expect(h.rmdir.mock.calls.map((c) => c[0].path)).toEqual([`papers/${now - 7_200_000}`]);
    expect(h.deleteFile.mock.calls.map((c) => c[0].path)).toEqual(['papers/Agreement R-1.pdf']);
  });

  it('fetches a stored document before sharing it, and says so when it does not load', async () => {
    // The page's own Blob: on Node 22 a Response gives Node's Blob, which jsdom's FileReader refuses. A browser has only one.
    const pdf = { ok: true, status: 200, blob: async () => new Blob(['%PDF'], { type: 'application/pdf' }) } as Response;
    const get = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(pdf);
    expect(await saveFromLink('Invoice', 'https://files.test/x')).toBe('shared');
    expect(h.writeFile.mock.calls[0][0].path).toMatch(/\/Invoice\.pdf$/);
    get.mockResolvedValueOnce(new Response('', { status: 404 }));
    expect(await saveFromLink('Invoice', 'https://files.test/x')).toBe('failed');
    expect(h.error).toHaveBeenCalledTimes(1);
  });

  it("opens the phone's own print window", async () => {
    await printPage('statement-2026-12-21');
    expect(h.print).toHaveBeenCalledWith({ name: 'statement-2026-12-21' });
    h.print.mockRejectedValueOnce(new Error('no printer'));
    await printPage('x');
    expect(h.error).toHaveBeenCalledTimes(1);
  });
});

describe('the name of a file on the phone', () => {
  it.each([
    ['bins A/B\\C.csv', 'text/csv', 'bins A-B-C.csv'],
    ['../../secret.csv', 'text/csv', '-..-secret.csv'],
    ['payout-history-7', 'text/csv;charset=utf-8;', 'payout-history-7.csv'],
    ['week 1.5', 'text/csv', 'week 1.5.csv'],
    ['photo.jpeg', '', 'photo.jpeg'],
    ['roam_drivers.json', 'text/csv;charset=utf-8;', 'roam_drivers.json'],
    ['', 'application/pdf', 'file.pdf'],
  ])('%s → %s', (name, type, want) => expect(phoneFileName(name, type)).toBe(want));
  it('keeps the ending of a very long name', () => {
    expect(phoneFileName(`${'x'.repeat(300)}.pdf`, 'application/pdf')).toBe(`${'x'.repeat(80)}.pdf`);
  });
});

describe('saving a file in a browser', () => {
  it('downloads it under the same name and never touches the share window', async () => {
    h.native = false;
    const made = vi.fn((_: Blob) => 'blob:x');
    Object.assign(URL, { createObjectURL: made, revokeObjectURL: vi.fn() });
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { names.push(this.download); });
    expect(await saveFiles([{ name: 'a:b.csv', content: 'x' }, { name: 'c.csv', content: 'y' }])).toBe('saved');
    expect(names).toEqual(['a:b.csv', 'c.csv']);
    expect(made.mock.calls[0][0].type).toContain('text/csv');
    expect(h.share).not.toHaveBeenCalled();
    expect(document.querySelectorAll('a')).toHaveLength(0);
  });
  it('prints the page as before', async () => {
    h.native = false;
    const print = vi.fn();
    vi.stubGlobal('print', print);
    await printPage('x');
    expect(print).toHaveBeenCalledTimes(1);
    expect(h.print).not.toHaveBeenCalled();
  });
});
