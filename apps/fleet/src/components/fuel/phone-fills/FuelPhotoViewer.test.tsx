// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { FuelPhotoTile, ViewablePhoto } from './FuelPhotoViewer';

afterEach(cleanup);

describe('a photo that fails to load', () => {
  it('says so and offers Try again, never a blank box', () => {
    render(<ViewablePhoto url="https://x.test/a.jpg" label="Pump photo" />);
    fireEvent.error(screen.getByAltText('Pump photo'));
    expect(screen.getByRole('alert').textContent).toContain("Photo didn't load");
    expect(screen.queryByText('View full size')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByAltText('Pump photo')).toBeTruthy();
    expect(screen.getByText('View full size')).toBeTruthy();
  });

  it('the needs-a-look tile does the same', () => {
    render(<FuelPhotoTile url="https://x.test/b.jpg" label="Odometer" icon="speed" />);
    fireEvent.error(screen.getByAltText('Odometer'));
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.queryByText('View full size')).toBeNull();
  });

  it('a new photo clears the old failure', () => {
    const { rerender } = render(<ViewablePhoto url="https://x.test/a.jpg" label="Pump photo" />);
    fireEvent.error(screen.getByAltText('Pump photo'));
    rerender(<ViewablePhoto url="https://x.test/c.jpg" label="Pump photo" />);
    expect(screen.getByAltText('Pump photo').getAttribute('src')).toBe('https://x.test/c.jpg');
    expect(screen.getByText('View full size')).toBeTruthy();
  });
});

describe('live security list (vercel.json)', () => {
  it("lets the background worker fetch photos from Cloudflare storage: img-src alone isn't enough", () => {
    const cfg = JSON.parse(readFileSync(resolve(process.cwd(), 'vercel.json'), 'utf8')) as {
      headers: Array<{ headers: Array<{ key: string; value: string }> }>;
    };
    const csp = cfg.headers.flatMap((h) => h.headers).find((h) => h.key === 'Content-Security-Policy')?.value || '';
    const connect = csp.split(';').find((p) => p.trim().startsWith('connect-src')) || '';
    expect(connect).toContain('https://*.r2.cloudflarestorage.com');
  });
});
