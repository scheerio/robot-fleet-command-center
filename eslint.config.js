import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig([
  globalIgnores([
    '**/dist',
    '**/coverage',
    '**/node_modules',
    'services/**',
    'sim/**',
    'apps/web/src/contracts/validators.js', // generated
  ]),
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ['*.config.{js,ts}', 'apps/web/vite.config.ts', 'apps/web/scripts/**/*.mjs'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended, reactRefresh.configs.vite],
    languageOptions: { globals: globals.browser },
  },
  // Must come last: turns off stylistic rules that Prettier owns.
  prettier,
]);
