/**
 * Scans an exported app bundle for anything that must never ship: the Groq key, Supabase secret keys, or the names of
 * the server-only settings. The app holds only the publishable Supabase key; the Groq key lives in the Edge Function.
 *
 *   npx expo export --platform android --output-dir dist-check
 *   npm run check:bundle -- dist-check
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const FORBIDDEN_IN_BUNDLE: readonly { name: string; pattern: RegExp }[] = [
  { name: 'a Groq API key', pattern: /gsk_[A-Za-z0-9]{20,}/ },
  { name: 'the GROQ_API_KEY setting', pattern: /GROQ_API_KEY/ },
  // A real key has random characters right after the prefix. (Compiled bundles store strings back to back, so the
  // library's own `sb_secret_` text can sit next to an unrelated `_internal_…` string.)
  { name: 'a Supabase secret key', pattern: /sb_secret_[A-Za-z0-9][A-Za-z0-9_-]{19,}/ },
  { name: 'the service-role setting', pattern: /SUPABASE_SERVICE_ROLE_KEY/ },
  { name: 'a service-role JWT', pattern: /"role"\s*:\s*"service_role"|\\"role\\"\s*:\s*\\"service_role\\"/ },
];

function* files(dir: string): Generator<string> {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) yield* files(path);
    else yield path;
  }
}

/** Every forbidden thing found in the files under `dir`, as `file: what`. */
export function scanBundle(dir: string): string[] {
  const found: string[] = [];
  for (const file of files(dir)) {
    if (/\.(png|jpe?g|webp|ttf|otf|gif|mp3|wav)$/i.test(file)) continue;
    // Latin-1 keeps every byte as one character, so text inside binary Hermes bytecode is still searchable.
    const text = readFileSync(file).toString('latin1');
    for (const rule of FORBIDDEN_IN_BUNDLE) if (rule.pattern.test(text)) found.push(`${file}: ${rule.name}`);
  }
  return found;
}

if (require.main === module) {
  const dir = process.argv[2];
  if (!dir) {
    console.error('Usage: npm run check:bundle -- <export folder>');
    process.exit(2);
  }
  const found = scanBundle(dir);
  if (found.length > 0) {
    console.error(`Found things that must not ship:\n${found.map((f) => `  ${f}`).join('\n')}`);
    process.exit(1);
  }
  console.log(`Clean: nothing forbidden in ${dir}.`);
}
