import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { roamSupabaseDevProxy } from '@roam/api-client/viteDevProxy';
import { offlineApp } from './offlineApp';
import { phoneApp } from './phoneApp';
import path from 'path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const KEYS = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_PROJECT_ID', 'VITE_SUPABASE_PUBLISHABLE_KEY'] as const;

export default defineConfig(({ mode }) => {
  const fromFleet = loadEnv(mode, path.resolve(__dirname, '../fleet'), 'VITE_');
  const fromApp = loadEnv(mode, __dirname, 'VITE_');
  const env = { ...fromFleet, ...fromApp };
  /** The Android app's files (scripts/build-phone-web.mjs). */
  const phone = process.env.PARTNERS_PHONE === '1';
  const define = Object.fromEntries(
    KEYS.filter((key) => env[key]).map((key) => [`import.meta.env.${key}`, JSON.stringify(env[key])]),
  );
  return {
    base: '/',
    plugins: [react(), tailwindcss(), roamSupabaseDevProxy(), phone ? phoneApp() : offlineApp()],
    define,
    resolve: { alias: { '@': path.resolve(__dirname, './src') } },
    // terser like Driver/Fleet: esbuild's minify leaves a locked temp file on Windows ("Access is denied").
    build: { target: 'esnext', outDir: phone ? 'dist-phone' : 'dist', minify: 'terser' },
    server: {
      port: 3018,
      host: 'localhost',
      strictPort: true,
      fs: { allow: [path.resolve(__dirname, '../..')] },
    },
  };
});
