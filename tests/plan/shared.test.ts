/** The Edge Function runs copies of the app's catalog, schema, and verifier. They must never drift. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { SHARED_FILES, generated, staleCopies } from '../../tools/sync-shared';

describe('shared code', () => {
  test('the copies in supabase/functions/_shared match their sources (run `npm run sync:shared` if not)', () => {
    assert.deepEqual(staleCopies(), []);
  });

  test('a copy says where it came from and that it must not be edited', () => {
    for (const { to } of SHARED_FILES) {
      const text = readFileSync(join(process.cwd(), to), 'utf8');
      assert.match(text.split('\n')[0], /^\/\/ GENERATED from src\/.* Do not edit/);
    }
  });

  test('copies import each other with the extension Deno needs, and nothing from the app', () => {
    for (const { to } of SHARED_FILES) {
      const imports = [...readFileSync(join(process.cwd(), to), 'utf8').matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]);
      for (const specifier of imports) assert.ok(specifier === 'zod' || /^\.\/[a-z-]+\.ts$/.test(specifier), `${to}: ${specifier}`);
    }
  });

  test('an import the tool does not know is refused instead of copied broken', () => {
    assert.throws(() => generated('x.ts', "import { a } from '../somewhere/else';"), /no mapping/);
  });

  test('the function does not ship an unreviewed copy of the plan rules: handler and prompt import only the shared copies', () => {
    for (const file of ['handler.ts', 'prompt.ts', 'provider.ts']) {
      const text = readFileSync(join(process.cwd(), 'supabase/functions/generate-plan', file), 'utf8');
      assert.doesNotMatch(text, /from\s+'(\.\.\/){2,}src/);
    }
  });
});
