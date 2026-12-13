/**
 * Copies the code the app and the `generate-plan` Edge Function must agree on (the activity catalog, the plan schema,
 * and the plan verifier) into `supabase/functions/_shared/`. The function is deployed on its own and cannot import from
 * `src/`, so the copy is generated, never edited, and a test (`npm run check:shared`) fails if it drifts.
 *
 *   npm run sync:shared      rewrite the copies
 *   npm run check:shared     exit 1 if a copy is out of date
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const ROOT = join(__dirname, '..');

/** Source of truth and where its copy lives. */
export const SHARED_FILES = [
  { from: 'src/domain/alternatives/catalog.ts', to: 'supabase/functions/_shared/catalog.ts' },
  { from: 'src/domain/coaching/plan-schema.ts', to: 'supabase/functions/_shared/plan-schema.ts' },
  { from: 'src/domain/coaching/verify.ts', to: 'supabase/functions/_shared/verify.ts' },
] as const;

/**
 * Imports that mean the same file in the copy, written the way Deno needs (explicit extension, flat folder).
 * `zod` stays as it is: the function's `deno.json` maps it to `npm:zod`.
 */
const REWRITES: Record<string, string> = {
  '../alternatives/catalog': './catalog.ts',
  './plan-schema': './plan-schema.ts',
  zod: 'zod',
};

export function generated(from: string, source: string): string {
  const body = source.replace(/(from\s+)'([^']+)'/g, (_match, prefix: string, specifier: string) => {
    const rewritten = REWRITES[specifier];
    if (rewritten === undefined) throw new Error(`${from}: the import '${specifier}' has no mapping in tools/sync-shared.ts`);
    return `${prefix}'${rewritten}'`;
  });
  return `// GENERATED from ${from} by tools/sync-shared.ts. Do not edit: change the source, then run \`npm run sync:shared\`.\n${body}`;
}

/** What each copy should contain right now, keyed by path. */
export function expectedCopies(): Record<string, string> {
  return Object.fromEntries(
    SHARED_FILES.map(({ from, to }) => [to, generated(from, readFileSync(join(ROOT, from), 'utf8'))]),
  );
}

/** Paths whose copy is missing or differs. */
export function staleCopies(): string[] {
  return Object.entries(expectedCopies())
    .filter(([path, content]) => !existsSync(join(ROOT, path)) || readFileSync(join(ROOT, path), 'utf8') !== content)
    .map(([path]) => path);
}

function main() {
  if (process.argv.includes('--check')) {
    const stale = staleCopies();
    if (stale.length > 0) {
      console.error(`Out of date (run npm run sync:shared):\n${stale.map((p) => `  ${p}`).join('\n')}`);
      process.exit(1);
    }
    console.log('Shared copies are up to date.');
    return;
  }
  for (const [path, content] of Object.entries(expectedCopies())) {
    mkdirSync(dirname(join(ROOT, path)), { recursive: true });
    writeFileSync(join(ROOT, path), content);
    console.log(`wrote ${path}`);
  }
}

if (require.main === module) main();
