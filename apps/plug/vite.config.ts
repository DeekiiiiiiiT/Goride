import { defineConfig, loadEnv, type Connect, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { roamSupabaseDevProxy } from '@roam/api-client/viteDevProxy';
import path from 'path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const KEYS = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_PROJECT_ID', 'VITE_SUPABASE_PUBLISHABLE_KEY'] as const;

/** Roam Plug Admin is a page of its own at /admin. The live site does the same in vercel.json. */
function adminPage(): Plugin {
  const open: Connect.NextHandleFunction = (req, _res, next) => {
    const [at, search] = (req.url ?? '').split('?');
    if (at === '/admin' || at.startsWith('/admin/')) req.url = `/admin.html${search ? `?${search}` : ''}`;
    next();
  };
  return { name: 'plug-admin-page', configureServer: (s) => { s.middlewares.use(open); }, configurePreviewServer: (s) => { s.middlewares.use(open); } };
}

/** `phone`: the Android and iPhone apps. They hold Roam Plug only, never Admin (vite.phone.config.ts). */
export const plugConfig = (phone: boolean) => defineConfig(({ mode }) => {
  const fromFleet = loadEnv(mode, path.resolve(__dirname, '../fleet'), 'VITE_');
  const fromApp = loadEnv(mode, __dirname, 'VITE_');
  const env = { ...fromFleet, ...fromApp };
  const define = Object.fromEntries(
    KEYS.filter((key) => env[key]).map((key) => [`import.meta.env.${key}`, JSON.stringify(env[key])]),
  );
  return {
    // Admin's pages lie deeper than the first folder, so the web's files need a full address.
    base: phone ? './' : '/',
    plugins: [react(), tailwindcss(), roamSupabaseDevProxy(), ...(phone ? [] : [adminPage()])],
    define: {
      ...define,
      'import.meta.env.VITE_PLUG_FLAGS_OPEN': JSON.stringify(env.VITE_PLUG_FLAGS_OPEN || process.env.VITE_PLUG_FLAGS_OPEN || ''),
    },
    resolve: { alias: { '@': path.resolve(__dirname, './src') } },
    // terser like Driver/Fleet: esbuild's minify leaves a locked temp file on Windows ("Access is denied").
    build: {
      target: 'esnext', outDir: 'dist', minify: 'terser' as const,
      ...(phone ? {} : { rollupOptions: { input: { main: path.resolve(__dirname, 'index.html'), admin: path.resolve(__dirname, 'admin.html') } } }),
    },
    server: {
      port: 3016,
      host: 'localhost',
      strictPort: true,
      fs: { allow: [path.resolve(__dirname, '../..')] },
    },
  };
});
export default plugConfig(false);
