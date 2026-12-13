/** The Groq request the provider sends, and how every kind of answer is turned into text or a typed failure. */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { PLAN_DRAFT_JSON_SCHEMA } from '../../src/domain/coaching/plan-schema';
import { DEFAULT_GROQ_MODEL, GROQ_URL, ProviderError, groqProvider } from '../../supabase/functions/generate-plan/provider';

const messages = [
  { role: 'system' as const, content: 'rules' },
  { role: 'user' as const, content: 'facts' },
];

function fakeFetch(respond: (url: string, init: RequestInit) => Response | Promise<Response> | Error) {
  const calls: { url: string; init: RequestInit; body: any }[] = [];
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init, body: JSON.parse(String(init.body)) });
    const result = await respond(url, init);
    if (result instanceof Error) throw result;
    return result;
  }) as typeof fetch;
  return { impl, calls };
}

const ok = (content: unknown) =>
  new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200, headers: { 'content-type': 'application/json' } });

describe('the request', () => {
  test('goes to Groq with the key, asks for strict structured output on the plan schema, and caps the answer', async () => {
    const f = fakeFetch(() => ok('{"summary":"x"}'));
    const provider = groqProvider({ apiKey: 'gsk_test_key', fetch: f.impl });
    assert.equal(provider.model, DEFAULT_GROQ_MODEL);
    await provider.complete(messages);
    const [call] = f.calls;
    assert.equal(call.url, GROQ_URL);
    assert.equal((call.init.headers as Record<string, string>).Authorization, 'Bearer gsk_test_key');
    assert.equal(call.body.model, 'openai/gpt-oss-20b');
    assert.deepEqual(call.body.messages, messages);
    assert.equal(call.body.response_format.type, 'json_schema');
    assert.equal(call.body.response_format.json_schema.strict, true);
    assert.deepEqual(call.body.response_format.json_schema.schema, JSON.parse(JSON.stringify(PLAN_DRAFT_JSON_SCHEMA)));
    // Groq's free tier allows about 8K tokens a minute, so one plan (about 1,500 tokens) and its retry must fit.
    assert.equal(call.body.max_completion_tokens, 3000);
    assert.equal(call.body.reasoning_effort, 'low');
  });

  test('another model is used as given, and the reasoning setting is only for models that have it', async () => {
    const f = fakeFetch(() => ok('{}'));
    await groqProvider({ apiKey: 'k', model: 'qwen/qwen3.8-27b', fetch: f.impl }).complete(messages);
    assert.equal(f.calls[0].body.model, 'qwen/qwen3.8-27b');
    assert.equal('reasoning_effort' in f.calls[0].body, false);
    const g = fakeFetch(() => ok('{}'));
    await groqProvider({ apiKey: 'k', model: 'openai/gpt-oss-120b', fetch: g.impl }).complete(messages);
    assert.equal(g.calls[0].body.reasoning_effort, 'low');
    const h = fakeFetch(() => ok('{}'));
    await groqProvider({ apiKey: 'k', model: '', fetch: h.impl }).complete(messages);
    assert.equal(h.calls[0].body.model, DEFAULT_GROQ_MODEL, 'an empty setting falls back to the default');
  });

  test('returns the model text unchanged', async () => {
    const provider = groqProvider({ apiKey: 'k', fetch: fakeFetch(() => ok('  {"a": 1}  ')).impl });
    assert.equal(await provider.complete(messages), '  {"a": 1}  ');
  });
});

describe('what goes wrong', () => {
  const kindOf = async (respond: () => Response | Error, timeoutMs?: number) => {
    const provider = groqProvider({ apiKey: 'k', fetch: fakeFetch(respond).impl, timeoutMs });
    try {
      await provider.complete(messages);
    } catch (error) {
      assert.ok(error instanceof ProviderError, String(error));
      return error.kind;
    }
    return 'no error';
  };

  test('the provider\'s own rate limit is "rate_limited"', async () => {
    assert.equal(await kindOf(() => new Response('{}', { status: 429 })), 'rate_limited');
  });

  test('a bad key, a rejected request, and their own outages are all "unavailable" for the user', async () => {
    for (const status of [400, 401, 403, 404, 500, 502, 503]) {
      assert.equal(await kindOf(() => new Response('{}', { status })), 'unavailable', String(status));
    }
  });

  test('no network is "unavailable", and so is a request that takes too long', async () => {
    assert.equal(await kindOf(() => new TypeError('fetch failed')), 'unavailable');
    const slow = (async (_url: string, init: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      })) as typeof fetch;
    const provider = groqProvider({ apiKey: 'k', fetch: slow, timeoutMs: 20 });
    await assert.rejects(provider.complete(messages), (e: unknown) => e instanceof ProviderError && e.kind === 'unavailable');
  });

  test('an answer with no usable content is "empty", so the handler can retry', async () => {
    assert.equal(await kindOf(() => new Response('not json', { status: 200 })), 'empty');
    assert.equal(await kindOf(() => new Response('{}', { status: 200 })), 'empty');
    assert.equal(await kindOf(() => ok('')), 'empty');
    assert.equal(await kindOf(() => ok('   ')), 'empty');
    assert.equal(await kindOf(() => ok(null)), 'empty');
    assert.equal(await kindOf(() => ok(42)), 'empty');
    assert.equal(await kindOf(() => new Response(JSON.stringify({ choices: [] }), { status: 200 })), 'empty');
  });

  test('the key never appears in an error message', async () => {
    const provider = groqProvider({ apiKey: 'gsk_super_secret', fetch: fakeFetch(() => new Response('{}', { status: 401 })).impl });
    await assert.rejects(provider.complete(messages), (e: unknown) => e instanceof Error && !e.message.includes('gsk_super_secret'));
  });
});
