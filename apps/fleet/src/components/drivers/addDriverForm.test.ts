// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  ADD_DRIVER_DRAFT_KEY,
  defaultAddDriverValues,
  isBlankAddDriverValues,
  loadAddDriverDraft,
  saveAddDriverDraft,
} from './addDriverForm';

describe('Add Driver draft (B-15)', () => {
  beforeEach(() => sessionStorage.clear());

  it('treats default values as blank', () => {
    expect(isBlankAddDriverValues(defaultAddDriverValues)).toBe(true);
    expect(isBlankAddDriverValues({ ...defaultAddDriverValues, firstName: 'Ann' })).toBe(false);
  });

  it('never writes blanks over a saved draft', () => {
    saveAddDriverDraft({
      step: 2,
      licenseStep: 'back-review',
      values: { ...defaultAddDriverValues, firstName: 'Ann' },
    });
    saveAddDriverDraft({ step: 1, licenseStep: 'front-upload', values: defaultAddDriverValues });
    expect(sessionStorage.getItem(ADD_DRIVER_DRAFT_KEY)).not.toBeNull();
    expect(loadAddDriverDraft()?.values.firstName).toBe('Ann');
    expect(loadAddDriverDraft()?.step).toBe(2);
  });
});
