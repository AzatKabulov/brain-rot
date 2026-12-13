/**
 * Runs the plan-writer evaluation against Groq with synthetic facts (never real usage).
 *
 *   GROQ_API_KEY=gsk_… npm run eval:plan
 *   GROQ_API_KEY=gsk_… npm run eval:plan -- --models openai/gpt-oss-20b,openai/gpt-oss-120b --write
 *
 * Needs your own free Groq key (console.groq.com). The key is read from the environment only and is never written
 * anywhere. `--write` saves the report to docs/evidence/phase5-model-evaluation.md for you to score.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { groqProvider } from '../supabase/functions/generate-plan/provider';
import { renderReport, runOne, syntheticSets, type RunResult } from './eval/plan-eval';

// The two models Groq documents for strict JSON-schema output. Pass others with --models (the function needs strict mode).
const DEFAULT_MODELS = ['openai/gpt-oss-20b', 'openai/gpt-oss-120b'];

function option(name: string): string | undefined {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? undefined : process.argv[at + 1];
}

async function main() {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    console.error('Set GROQ_API_KEY first (a free key from console.groq.com). Nothing was sent.');
    process.exit(2);
  }
  const models = (option('models') ?? DEFAULT_MODELS.join(',')).split(',').map((m) => m.trim()).filter(Boolean);
  const delayMs = Number(option('delay-ms') ?? 8000); // the free tier allows few tokens per minute
  const sets = syntheticSets();
  const results: RunResult[] = [];

  for (const model of models) {
    const provider = groqProvider({ apiKey, model });
    for (const set of sets) {
      const result = await runOne(provider, set);
      results.push(result);
      const verdict = result.providerError ? `provider error: ${result.providerError}` : result.verifierOk ? 'ok' : `rejected (${result.issues[0] ?? 'schema'})`;
      console.log(`${model} · ${set.name}: ${verdict} · ${(result.latencyMs / 1000).toFixed(1)} s`);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  const report = renderReport(results, { date: new Date().toISOString().slice(0, 10), sets: sets.length });
  if (process.argv.includes('--write')) {
    const target = join(__dirname, '..', 'docs', 'evidence', 'phase5-model-evaluation.md');
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, report);
    console.log(`\nWrote ${target}`);
  } else {
    console.log(`\n${report}`);
  }
}

void main();
