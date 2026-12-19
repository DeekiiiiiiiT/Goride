import { describe, expect, it } from 'vitest';
import { pathForPageId, resolvePageFromPathname } from './pageRegistry';

describe('Fuel Integrity page registry', () => {
  it('resolves /fuel-integrity and legacy /fuel-flags to fuel-integrity', () => {
    expect(resolvePageFromPathname('/fuel-integrity')).toBe('fuel-integrity');
    expect(resolvePageFromPathname('/fuel-flags')).toBe('fuel-integrity');
  });

  it('navigates legacy fuel-flags id to canonical integrity path', () => {
    expect(pathForPageId('fuel-integrity')).toBe('/fuel-integrity');
    expect(pathForPageId('fuel-flags')).toBe('/fuel-integrity');
  });
});

describe('Tolls page registry', () => {
  it('Tolls lives under Toll Management; old /money/tolls bookmarks still open it', () => {
    expect(pathForPageId('toll-health')).toBe('/toll-management/tolls');
    expect(resolvePageFromPathname('/toll-management/tolls')).toBe('toll-health');
    expect(resolvePageFromPathname('/money/tolls')).toBe('toll-health');
    expect(pathForPageId('tag-inventory')).toBe('/toll-management/tag-inventory');
    expect(resolvePageFromPathname('/toll-management/tag-inventory')).toBe('tag-inventory');
  });
});
