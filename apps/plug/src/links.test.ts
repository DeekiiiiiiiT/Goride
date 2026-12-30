import { describe, expect, it } from 'vitest';
import { backGoes, openLink, pageIn } from './links';

describe("the phone's own Back", () => {
  it('leaves from Home, closes a sheet first, and never strands anyone', () => {
    expect([backGoes('#/home', false, true), backGoes('#/home', true, true), backGoes('#/nearby?show=atm', false, true), backGoes('#/places/1', false, false), backGoes('#/welcome', false, true), backGoes('', false, false)]).toEqual(['leave', 'back', 'back', 'home', 'leave', 'leave']);
  });
});

describe('links to the app', () => {
  it('opens the page a shared link names', () => {
    expect(pageIn(openLink('/places/abc-1'))).toBe('/places/abc-1');
    expect(pageIn(openLink('/buses/11111111-2222-3333-4444-555555555555.ab?on=a&off=b%20c'))).toBe('/buses/11111111-2222-3333-4444-555555555555.ab?on=a&off=b%20c');
    expect(pageIn(openLink('/routes/a.ab~b.ba'))).toBe('/routes/a.ab~b.ba');
    expect(pageIn('https://www.roamplug.app/open/me/alerts')).toBe('/me/alerts');
  });
  it('leaves every other address alone', () => {
    for (const bad of [null, 5, '', 'co.roam.plug://login?code=1', 'http://roamplug.app/open/places/1', 'https://roamplug.app/', 'https://roamplug.app/open', 'https://roamplug.app/opening/places', 'https://roamplug.app.evil.test/open/places/1', 'https://a@roamplug.app/open/places/1', 'https://roamplug.app/open//evil.test']) expect(pageIn(bad)).toBeNull();
  });
});
