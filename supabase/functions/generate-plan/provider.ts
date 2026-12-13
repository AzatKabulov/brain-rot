/**
 * The model provider behind `generate-plan`, behind an interface so another provider can replace Groq without touching
 * the handler. Groq's chat completions endpoint is OpenAI-compatible; strict structured output is available on a few
 * models (see docs/DECISIONS.md), so the model is a setting, not a constant.
 */
import { PLAN_DRAFT_JSON_SCHEMA } from '../_shared/plan-schema.ts';
import type { Message } from './prompt.ts';

export interface PlanProvider {
  readonly model: string;
  /** The model's reply as text (a JSON document). Throws `ProviderError`. */
  complete(messages: readonly Message[]): Promise<string>;
}

/**
 * - `unavailable`: the provider could not be reached, is overloaded, or rejected our request or key.
 * - `rate_limited`: the provider's own free-tier limit was hit.
 * - `empty`: the provider answered, but with no usable content (counts as a bad answer, so the handler may retry).
 */
export class ProviderError extends Error {
  constructor(
    readonly kind: 'unavailable' | 'rate_limited' | 'empty',
    message: string,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

export const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
export const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-20b';

export function groqProvider(options: {
  apiKey: string;
  model?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}): PlanProvider {
  const model = options.model || DEFAULT_GROQ_MODEL;
  const doFetch = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 45_000;

  return {
    model,
    async complete(messages) {
      const body: Record<string, unknown> = {
        model,
        messages,
        temperature: 0.7,
        // A seven-day plan is about 1,500 tokens. Groq's free tokens-per-minute budget is small (8K for the gpt-oss
        // models, counting what a request may use), so the cap stays well below it to leave room for the one retry.
        max_completion_tokens: 3000,
        response_format: {
          type: 'json_schema',
          json_schema: { name: 'plan_draft', strict: true, schema: PLAN_DRAFT_JSON_SCHEMA },
        },
      };
      // The gpt-oss models reason before answering; a low setting keeps the answer fast and the token use small.
      if (model.startsWith('openai/gpt-oss')) body.reasoning_effort = 'low';

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let response: Response;
      try {
        response = await doFetch(GROQ_URL, {
          method: 'POST',
          headers: { Authorization: `Bearer ${options.apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
      } catch (error) {
        throw new ProviderError('unavailable', `could not reach the provider: ${error instanceof Error ? error.message : String(error)}`);
      } finally {
        clearTimeout(timer);
      }

      if (response.status === 429) throw new ProviderError('rate_limited', 'the provider is rate limiting requests');
      if (!response.ok) {
        // 401 and 403 mean a bad key; 400 means our request or the model setting is wrong; 5xx means their side.
        throw new ProviderError('unavailable', `the provider answered ${response.status}`);
      }
      let payload: { choices?: { message?: { content?: unknown } }[] };
      try {
        payload = await response.json();
      } catch {
        throw new ProviderError('empty', 'the provider answered with something that is not JSON');
      }
      const content = payload.choices?.[0]?.message?.content;
      if (typeof content !== 'string' || content.trim() === '') throw new ProviderError('empty', 'the provider answered with no content');
      return content;
    },
  };
}
