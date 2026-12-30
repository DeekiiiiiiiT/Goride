// Finds common coding mistakes in the 5 apps in focus and the shared packages they use.
// Mistakes that were already here on 29 Dec 2026 are listed in eslint-suppressions.json; only new ones fail.
//   pnpm lint          check
//   pnpm lint:tidy     after fixing old ones: takes them off the list
// Never add new ones to the list. If a finding is wrong, silence that one line, give the reason after "--",
// and add a Guard-ok line to the commit message (see CLAUDE.md).
// Every rule is an "error" on purpose: ESLint can only remember old findings of rules set to "error".
import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

const packages = ['admin-core', 'api-client', 'auth-client', 'business-config', 'design-tokens', 'finance-core', 'fuel-core', 'geo-ui', 'location', 'platform-ops-ui', 'platform-settings', 'play-store-launch', 'plug-core', 'roam-shared', 'spatial', 'street-map', 'toll-core', 'toll-ui', 'types', 'ui', 'vehicle-catalog-core'];

export default [
  { ignores: ['**/dist/**', '**/build/**', '**/build-*/**', '**/dist-*/**', '**/android/**', '**/ios/**', '**/public/**', '**/node_modules/**', '**/*.d.ts'] },
  {
    files: ['apps/{admin,fleet,plug,driver,partners}/**/*.{ts,tsx}', `packages/{${packages.join(',')}}/**/*.{ts,tsx}`],
    languageOptions: { parser: tseslint.parser, parserOptions: { ecmaFeatures: { jsx: true } }, globals: { ...globals.browser, ...globals.node } },
    linterOptions: { reportUnusedDisableDirectives: 'off' },
    plugins: { 'react-hooks': reactHooks, '@typescript-eslint': tseslint.plugin },
    rules: {
      ...js.configs.recommended.rules,
      // TypeScript already checks these, and better.
      'no-undef': 'off', 'no-redeclare': 'off', 'no-dupe-class-members': 'off', 'no-unused-vars': 'off',
      // Tidiness, not mistakes.
      'no-useless-escape': 'off', 'no-irregular-whitespace': 'off',
      // A screen that keeps showing old information, and one that crashes when its parts change order.
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },
];
