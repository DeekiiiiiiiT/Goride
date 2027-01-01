// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ native: true, readdir: vi.fn(), writeFile: vi.fn(), share: vi.fn(), error: vi.fn(), success: vi.fn(), pdf: vi.fn() }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => h.native } }));
vi.mock('@capacitor/filesystem', () => ({ Directory: { Cache: 'CACHE' }, Filesystem: { readdir: h.readdir, writeFile: h.writeFile } }));
vi.mock('@capacitor/share', () => ({ Share: { share: h.share } }));
vi.mock('sonner', () => ({ toast: { error: h.error, success: h.success } }));
vi.mock('../../services/rentalsService', () => ({ rentalPdf: h.pdf }));
import { openPaper, sharePaper } from './sharePaper';

describe('rental papers in the phone app', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.native = true;
    h.pdf.mockResolvedValue(new File(['%PDF'], 'Agreement R-1008.pdf', { type: 'application/pdf' }));
    h.readdir.mockRejectedValue(new Error('no folder yet'));
    h.writeFile.mockResolvedValue({ uri: 'file:///cache/papers/a.pdf' });
    h.share.mockResolvedValue({});
  });
  it('hands the whole paper to the phone to share', async () => {
    await sharePaper('/r/agreement.pdf', 'Agreement R-1008');
    expect(h.writeFile).toHaveBeenCalledWith({ path: expect.stringMatching(/^papers\/\d+\/Agreement R-1008\.pdf$/), data: btoa('%PDF'), directory: 'CACHE', recursive: true });
    expect(h.share).toHaveBeenCalledWith({ title: 'Agreement R-1008.pdf', files: ['file:///cache/papers/a.pdf'] });
    expect(h.error).not.toHaveBeenCalled();
    expect(h.success).not.toHaveBeenCalled();
  });
  it('opens a paper the same way, on a tablet too', async () => {
    const open = vi.spyOn(window, 'open');
    await openPaper('/r/agreement.pdf', 'Agreement R-1008');
    expect(h.share).toHaveBeenCalledTimes(1);
    expect(open).not.toHaveBeenCalled();
  });
  it('says nothing when the share window is closed, and says so when it fails', async () => {
    h.share.mockRejectedValueOnce(new Error('Share canceled'));
    await sharePaper('/r/agreement.pdf', 'Agreement R-1008');
    expect(h.error).not.toHaveBeenCalled();
    h.share.mockRejectedValueOnce(new Error('No app'));
    await sharePaper('/r/agreement.pdf', 'Agreement R-1008');
    expect(h.error).toHaveBeenCalledWith('The file could not be shared. Try again.');
  });
});
