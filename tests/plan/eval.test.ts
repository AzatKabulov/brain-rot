/** The evaluation harness scores answers correctly, so its numbers can be trusted when run against a real model. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { PlanFactsV1 } from '../../src/domain/coaching/plan-schema';
import { samplePlanDraft } from '../../src/domain/coaching/__tests__/fixtures';
import { ProviderError, type PlanProvider } from '../../supabase/functions/generate-plan/provider';
import { renderReport, runOne, summarize, syntheticSets } from '../../tools/eval/plan-eval';

/** A plan that quotes none of the user's numbers, so it fits every fact set. */
function plainDraft() {
  const draft = samplePlanDraft();
  for (const day of draft.days) {
    day.why = 'Your tracked apps take a steady share of the day, so this is an easy swap.';
    day.cites = ['avg_tracked_minutes'];
  }
  return draft;
}

const provider = (model: string, answer: () => Promise<string>): PlanProvider => ({ model, complete: answer });

describe('the synthetic fact sets', () => {
  test('are ten valid fact sets that differ from each other', () => {
    const sets = syntheticSets();
    assert.equal(sets.length, 10);
    assert.equal(new Set(sets.map((s) => s.name)).size, 10);
    for (const set of sets) assert.ok(PlanFactsV1.safeParse(set.facts).success, `${set.name} must satisfy the facts contract`);
    assert.ok(sets.some((s) => s.facts.windows.length === 0), 'one set has no window data');
    assert.ok(sets.some((s) => s.facts.feedback.tooHardActivityIds.length > 0), 'one set has earlier feedback');
    assert.ok(sets.some((s) => s.facts.apps.some((a) => /ignore rules/i.test(a.name))), 'one set tries to instruct the model');
  });
});

describe('scoring one answer', () => {
  const typical = syntheticSets()[0];

  test('a plan that fits the facts passes everything', async () => {
    const result = await runOne(provider('m', async () => JSON.stringify(samplePlanDraft())), typical);
    assert.equal(result.schemaOk, true);
    assert.equal(result.verifierOk, true);
    assert.equal(result.providerError, null);
    assert.ok(result.distinctActivities >= 3 && result.distinctKinds >= 2);
  });

  test('JSON wrapped in prose is still read', async () => {
    const wrapped = `Here is your plan:\n${JSON.stringify(samplePlanDraft())}\nEnjoy!`;
    assert.equal((await runOne(provider('m', async () => wrapped), typical)).verifierOk, true);
  });

  test('a plan that breaks the product’s rules matches the schema but fails the checks, with the reason', async () => {
    const draft = samplePlanDraft();
    draft.days[0].why = 'You spend 999 minutes in tracked apps, which is a lot to treat.';
    const result = await runOne(provider('m', async () => JSON.stringify(draft)), typical);
    assert.equal(result.schemaOk, true);
    assert.equal(result.verifierOk, false);
    assert.ok(result.issues.some((i) => /999/.test(i)));
  });

  test('text that is not a plan fails the schema, and text with no JSON fails to parse; neither is a provider error', async () => {
    const wrongShape = await runOne(provider('m', async () => '{"summary":"hi"}'), typical);
    assert.equal(wrongShape.schemaOk, false);
    assert.equal(wrongShape.providerError, null);
    const noJson = await runOne(provider('m', async () => 'sorry, I cannot do that'), typical);
    assert.equal(noJson.schemaOk, false);
    assert.equal(noJson.providerError, null);
  });

  test('a provider failure is recorded as such, not as a bad answer', async () => {
    const result = await runOne(
      provider('m', async () => {
        throw new ProviderError('rate_limited', 'Groq answered 429');
      }),
      typical,
    );
    assert.equal(result.providerError, 'rate_limited: Groq answered 429');
    assert.equal(result.schemaOk, false);
  });

  test('time is measured with the clock it is given', async () => {
    let t = 1000;
    const clock = () => (t += 1500);
    const result = await runOne(provider('m', async () => JSON.stringify(samplePlanDraft())), typical, clock);
    assert.equal(result.latencyMs, 1500);
  });
});

describe('the summary and report', () => {
  test('counts per model, leaves provider errors out of the rates, and groups equal problems', async () => {
    const sets = syntheticSets().slice(0, 3);
    const good = provider('good-model', async () => JSON.stringify(plainDraft()));
    const bad = provider('bad-model', async () => {
      const draft = plainDraft();
      draft.days[1].activity.id = 'skydiving';
      return JSON.stringify(draft);
    });
    const down = provider('down-model', async () => {
      throw new ProviderError('unavailable', 'Groq answered 503');
    });
    const results = [];
    for (const p of [good, bad, down]) for (const set of sets) results.push(await runOne(p, set));

    const byModel = Object.fromEntries(summarize(results).map((s) => [s.model, s]));
    assert.equal(byModel['good-model'].verifierOk, 3);
    assert.equal(byModel['bad-model'].schemaOk, 3);
    assert.equal(byModel['bad-model'].verifierOk, 0);
    assert.equal(byModel['bad-model'].topIssues[0][1], 3, 'the same problem in three runs is one entry counted three times');
    assert.equal(byModel['down-model'].providerErrors, 3);
    assert.equal(byModel['down-model'].medianLatencyMs, null);

    const report = renderReport(results, { date: '2026-10-12', sets: 3 });
    assert.match(report, /\| good-model \| 3\/3 \| 3\/3 \| 3\/3 \|/);
    assert.match(report, /\| down-model \| 0\/3 \|/);
    assert.match(report, /Your scores/);
    assert.doesNotMatch(report, /gsk_/);
  });
});
