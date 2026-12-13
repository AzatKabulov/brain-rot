// GENERATED from src/domain/coaching/plan-schema.ts by tools/sync-shared.ts. Do not edit: change the source, then run `npm run sync:shared`.
/**
 * The contract between the app, the Edge Function, and the model (PRODUCT_SPEC §5.9).
 *
 * The app computes every number and sends them as `PlanFactsV1`. The model may only choose activities from the
 * catalog by id, set their minutes, and cite facts by key; it never supplies a number the app then displays. The
 * function validates what the model returns against `PlanDraft`, and the app checks it again before showing it.
 *
 * This file is copied into the Edge Function (`tools/sync-shared.mjs`), so it imports only zod and the catalog.
 */
import { z } from 'zod';

import { ACTIVITY_IDS } from './catalog.ts';

export const INTENSITIES = ['gentle', 'balanced', 'challenging'] as const;
export type Intensity = (typeof INTENSITIES)[number];

/** Intensity changes the suggestions, never the brain's rules: here it only caps the minutes of one activity. */
export const INTENSITY_LIMITS: Record<Intensity, { maxMinutes: number; description: string }> = {
  gentle: { maxMinutes: 20, description: 'Short, easy suggestions.' },
  balanced: { maxMinutes: 35, description: 'A mix of short and medium ones.' },
  challenging: { maxMinutes: 60, description: 'Longer suggestions that take more effort.' },
};

/** The windows of the day that tracked use is grouped into. */
export const FACT_WINDOWS = ['morning', 'afternoon', 'evening', 'late_night'] as const;

/** Every number the model is allowed to cite. A cite names the fact; the app shows the value from its own facts. */
export const FACT_KEYS = [
  'avg_tracked_minutes',
  'avg_openings',
  'avg_visits',
  'top_app_minutes',
  'top_app_share_percent',
  'peak_window_minutes',
  'late_night_minutes',
  'focus_sessions',
  'focus_minutes',
  'observed_days',
] as const;
export type FactKey = (typeof FACT_KEYS)[number];

export const FACT_LABELS: Record<FactKey, string> = {
  avg_tracked_minutes: 'minutes a day in tracked apps',
  avg_openings: 'openings a day',
  avg_visits: 'visits a day',
  top_app_minutes: 'minutes a day in your top app',
  top_app_share_percent: 'percent of tracked time in your top app',
  peak_window_minutes: 'minutes a day in your busiest part of the day',
  late_night_minutes: 'minutes a day between 23:00 and 06:00',
  focus_sessions: 'focus sessions this week',
  focus_minutes: 'focus minutes this week',
  observed_days: 'fully observed days',
};

export const PLAN_DAYS = 7;

const count = z.number().int().min(0).max(100_000);
const Date8601 = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** The only facts sent: counts and minutes per day, app display names, and windows. No ids, times, or content. */
export const PlanFactsV1 = z.object({
  version: z.literal(1),
  observedDays: z.number().int().min(1).max(14),
  days: z
    .array(z.object({ date: Date8601, trackedMinutes: count, openings: count, focusMinutes: count }))
    .min(1)
    .max(14),
  metrics: z.object(Object.fromEntries(FACT_KEYS.map((k) => [k, z.number().min(0).max(100_000).nullable()])) as Record<FactKey, z.ZodNullable<z.ZodNumber>>),
  apps: z.array(z.object({ name: z.string().min(1).max(40), avgMinutes: count, avgOpenings: count })).max(5),
  windows: z.array(z.object({ window: z.enum(FACT_WINDOWS), avgMinutes: count })).max(4),
  focus: z.object({ sessions: count, completedSessions: count, minutes: count }),
  feedback: z.object({
    useful: count,
    tooHard: count,
    tooHardActivityIds: z.array(z.string().max(40)).max(10),
  }),
});
export type PlanFactsV1 = z.infer<typeof PlanFactsV1>;

export const PlanDay = z.object({
  day: z.number().int().min(1).max(PLAN_DAYS),
  /** What to try that day, in one practical sentence. */
  action: z.string().trim().min(3).max(120),
  activity: z.object({ id: z.string().max(40), minutes: z.number().int().min(5).max(120) }),
  /** A short reason grounded in the user's own numbers. */
  why: z.string().trim().min(10).max(220),
  /** The facts the reason leans on; the app shows their values from its own facts. */
  cites: z.array(z.enum(FACT_KEYS)).min(1).max(3),
  easierFallback: z.string().trim().min(3).max(140),
  /** Set by the app, never by the model: the user changed this day, so the reason is no longer the model's. */
  edited: z.boolean().optional(),
});
export type PlanDay = z.infer<typeof PlanDay>;

/** What the model returns. */
export const PlanDraft = z.object({
  summary: z.string().trim().min(10).max(240),
  days: z.array(PlanDay).length(PLAN_DAYS),
});
export type PlanDraft = z.infer<typeof PlanDraft>;

/** What the app stores and shows. */
export const PlanV1 = PlanDraft.extend({
  version: z.literal(1),
  intensity: z.enum(INTENSITIES),
  generatedAt: z.number().int(),
  model: z.string().max(80),
  factsHash: z.string().regex(/^[0-9a-f]{16}$/),
});
export type PlanV1 = z.infer<typeof PlanV1>;

export const PlanRequest = z.object({ facts: PlanFactsV1, intensity: z.enum(INTENSITIES) });
export type PlanRequest = z.infer<typeof PlanRequest>;

/** What the function can answer instead of a plan. */
export const PLAN_ERROR_KINDS = [
  'invalid_request',
  'unauthorized',
  'insufficient_history',
  'quota_exceeded',
  'provider_unavailable',
  'invalid_output',
] as const;
export type PlanErrorKind = (typeof PLAN_ERROR_KINDS)[number];

/** At most this many generations per user in a rolling 24 hours (a retry inside one request counts once). */
export const DAILY_PLAN_LIMIT = 5;

/** The user's feedback on a day. Optional: nothing asks for it. */
export const FEEDBACK_RATINGS = ['useful', 'too_hard'] as const;
export type FeedbackRating = (typeof FEEDBACK_RATINGS)[number];

/**
 * The JSON schema sent to the model provider. Deliberately plain (types, enums, required, no extra properties), the
 * subset every provider's strict structured-output mode accepts. Lengths and ranges are enforced afterwards by
 * `PlanDraft`, not here.
 */
export const PLAN_DRAFT_JSON_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    days: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          day: { type: 'integer' },
          action: { type: 'string' },
          activity: {
            type: 'object',
            properties: { id: { type: 'string', enum: [...ACTIVITY_IDS] }, minutes: { type: 'integer' } },
            required: ['id', 'minutes'],
            additionalProperties: false,
          },
          why: { type: 'string' },
          cites: { type: 'array', items: { type: 'string', enum: [...FACT_KEYS] } },
          easierFallback: { type: 'string' },
        },
        required: ['day', 'action', 'activity', 'why', 'cites', 'easierFallback'],
        additionalProperties: false,
      },
    },
  },
  required: ['summary', 'days'],
  additionalProperties: false,
} as const;

/** The same JSON with its keys in a fixed order, so equal facts always serialize identically. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/**
 * A 64-bit fingerprint (two FNV-1a passes) of the facts a plan was made from. It ties a plan to its facts; it is not
 * a security measure.
 */
export function hashFacts(facts: PlanFactsV1): string {
  const text = canonicalJson(facts);
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ ((c * 31 + i) & 0xff), 0x85ebca6b) >>> 0;
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}
