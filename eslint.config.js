// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    // supabase/functions/*/index.ts runs on Deno, not in the app: its imports and globals are not the app's.
    ignores: ['dist/*', 'android/*', 'ios/*', '.expo/*', 'design/*.html', '.playwright-mcp/*', 'supabase/functions/*/index.ts'],
  },
  {
    // jest.mock factories run before imports are available, so they have to `require` what they need.
    files: ['**/__tests__/**/*.{ts,tsx}'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    // zod's idiom: one name for the schema (a value) and for the type it describes.
    files: ['src/domain/coaching/plan-schema.ts', 'supabase/functions/_shared/plan-schema.ts'],
    rules: { '@typescript-eslint/no-redeclare': 'off' },
  },
]);
