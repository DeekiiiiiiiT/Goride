import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

const FONTS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'phone/fonts');
const FACES = [['Inter', 'inter', '400 700', 'swap'], ['Space Grotesk', 'space-grotesk', '500 700', 'swap'], ['Material Symbols Outlined', 'icons', '400', 'block']] as const;

/** The website gets its letters and icons from Google; the Android app carries the same files, so its first opening works without a connection. */
export function phoneApp(): Plugin {
  return {
    name: 'partners-phone-app', apply: 'build', enforce: 'post',
    transformIndexHtml(html) {
      const own = html.replace(/\s*<link[^>]*fonts\.(googleapis|gstatic)\.com[^>]*>/g, '').replace(/\s*<link rel="manifest"[^>]*>/, '');
      return own.replace('</head>', `  <link href="/fonts/fonts.css" rel="stylesheet" />\n  </head>`);
    },
    generateBundle() {
      const css = FACES.map(([family, file, weight, show]) => `@font-face { font-family: '${family}'; font-style: normal; font-weight: ${weight}; font-display: ${show}; src: url(/fonts/${file}.woff2) format('woff2'); }`).join('\n');
      this.emitFile({ type: 'asset', fileName: 'fonts/fonts.css', source: css });
      for (const [, file] of FACES) this.emitFile({ type: 'asset', fileName: `fonts/${file}.woff2`, source: readFileSync(path.join(FONTS, `${file}.woff2`)) });
      this.emitFile({ type: 'asset', fileName: 'too-old.html', source: TOO_OLD });
    },
  };
}
/** Shown by Android itself when its web part is too old for the app (capacitor.config.ts). Plain on purpose. */
const TOO_OLD = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Update needed</title>
<style>body{margin:0;background:#050b1a;color:#eaf2ff;font:17px/1.5 sans-serif;text-align:center;padding:30vh 24px 0}h1{font-size:24px;margin:0 0 12px}p{color:#a9bbd6;margin:0 0 24px}a{display:inline-block;background:#22d3ee;color:#04131f;font-weight:bold;text-decoration:none;padding:16px 28px;border-radius:14px}</style></head>
<body><h1>One update first</h1><p>Update Android System WebView, then open this again.</p><a href="https://play.google.com/store/apps/details?id=com.google.android.webview">Update</a></body></html>
`;
