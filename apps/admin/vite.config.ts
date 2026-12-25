import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'url';
import { roamSupabaseDevProxy } from '@roam/api-client/viteDevProxy';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const adminSrc = path.resolve(__dirname, 'src');
const repoRoot = path.resolve(__dirname, '../..');
// Force one React — shared packages must not pull a second copy.
const require = createRequire(import.meta.url);
const reactRoot = path.dirname(require.resolve('react/package.json'));
const reactDomRoot = path.dirname(require.resolve('react-dom/package.json'));

export default defineConfig({
  define: {
    'import.meta.env.VITE_PRODUCT_LINE': JSON.stringify('enterprise'),
  },
  plugins: [roamSupabaseDevProxy(), react(), tailwindcss()],
  resolve: {
    extensions: ['.js', '.jsx', '.ts', '.tsx', '.json'],
    // react-query is a peer of shared packages (e.g. platform-ops-ui); resolve the admin copy.
    dedupe: ['react', 'react-dom', '@tanstack/react-query'],
    alias: [
      { find: 'react', replacement: reactRoot },
      { find: 'react-dom', replacement: reactDomRoot },
      { find: '@', replacement: adminSrc },
      { find: '@roam/toll-ui', replacement: path.resolve(repoRoot, 'packages/toll-ui/src/index.ts') },
      { find: '@roam/geo-ui', replacement: path.resolve(repoRoot, 'packages/geo-ui/src/index.ts') },
      { find: '@roam/roam-shared', replacement: path.resolve(repoRoot, 'packages/roam-shared/src/index.ts') },
      { find: '@roam/finance-core', replacement: path.resolve(repoRoot, 'packages/finance-core/src/index.ts') },
      { find: '@roam/fuel-core', replacement: path.resolve(repoRoot, 'packages/fuel-core/src') },
      {
        find: '@roam/vehicle-catalog-core',
        replacement: path.resolve(repoRoot, 'packages/vehicle-catalog-core/src/index.ts'),
      },
      {
        find: '@roam/roam-shared/fuel',
        replacement: path.resolve(repoRoot, 'packages/roam-shared/src/fuel/jaaFuelStatementMatcher.ts'),
      },
      { find: '@roam/types/tollCrossings', replacement: path.resolve(repoRoot, 'packages/types/src/tollCrossings.ts') },
      { find: '@roam/types/rides', replacement: path.resolve(repoRoot, 'packages/types/src/rides.ts') },
      { find: 'sonner@2.0.3', replacement: 'sonner' },
    ],
  },
  optimizeDeps: {
    include: ['react', 'react-dom', 'react/jsx-runtime'],
  },
  build: {
    target: 'esnext',
    outDir: 'dist',
  },
  server: {
    port: 3001,
    host: 'localhost',
    strictPort: true,
    open: true,
    fs: {
      // Packages + admin only — no apps/fleet source (shared UI lives in platform-ops-ui).
      allow: [
        path.resolve(__dirname),
        path.resolve(repoRoot, 'packages'),
        path.resolve(repoRoot, 'node_modules'),
      ],
    },
    watch: {
      ignored: [
        '**/node_modules/**',
        '**/dist/**',
        // Fleet-only edits must not refresh Dominion.
        '**/apps/fleet/**',
      ],
    },
  },
  test: {
    environment: 'node',
    // Same as fleet: api-client throws at import without Supabase placeholders.
    env: {
      VITE_SUPABASE_URL: 'https://ci-placeholder.supabase.co',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'ci-placeholder-publishable-key',
    },
    include: [
      'src/**/*.test.ts',
      'src/**/*.test.tsx',
      '../../packages/platform-ops-ui/src/places/categories/**/*.test.ts',
      '../../packages/platform-ops-ui/src/places/register/**/*.test.ts',
      '../../packages/platform-ops-ui/src/places/review/**/*.test.ts',
      '../../packages/types/src/partMatchReason.test.ts',
    ],
    exclude: [
      /** Deno edge-function tests (Deno.test + https: imports) run via `deno test`, not Vitest. */
      '**/supabase/functions/**',
    ],
    // Same as fleet NEW-14: screen tests need @testing-library to share admin's one React.
    alias: {
      react: reactRoot,
      'react-dom': reactDomRoot,
      'react/jsx-runtime': path.join(reactRoot, 'jsx-runtime.js'),
      'react/jsx-dev-runtime': path.join(reactRoot, 'jsx-dev-runtime.js'),
      'react-dom/client': path.join(reactDomRoot, 'client.js'),
      // Its CommonJS build require()s react-dom from node_modules/.deno (a second React);
      // the ES build goes through the aliases above.
      '@testing-library/react': path.join(
        path.dirname(require.resolve('@testing-library/react/package.json')),
        'dist/@testing-library/react.esm.js',
      ),
    },
    server: {
      deps: {
        inline: [/@testing-library\/.*/],
      },
    },
  },
});
