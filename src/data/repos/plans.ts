/** Saved AI plans and the feedback on their days. Plans sync with the account like the other settings (last writer wins). */
import { activityById } from '../../domain/alternatives/catalog';
import { PlanFactsV1, PlanV1, type FeedbackRating } from '../../domain/coaching/plan-schema';
import type { FeedbackSummary } from '../../domain/coaching/facts';
import type { Db } from '../db';

export type PlanStatus = 'draft' | 'active' | 'paused' | 'archived';

export type StoredPlan = {
  id: string;
  createdAt: number;
  /** The plan as shown: the model's plan, with any edits the user made to a day. */
  plan: PlanV1;
  /** The facts it was made from, so the exact data sent can be shown again. */
  facts: PlanFactsV1;
  status: PlanStatus;
  /** When day 1 began (shifted forward by time spent paused). Null until accepted. */
  acceptedAt: number | null;
  pausedAt: number | null;
  updatedAt: number;
};

type PlanRow = {
  id: string;
  created_at: number;
  intensity: string;
  facts_hash: string;
  facts_json: string;
  plan_json: string;
  model: string;
  status: PlanStatus;
  accepted_at: number | null;
  paused_at: number | null;
  updated_at: number;
};

const COLUMNS = 'id, created_at, intensity, facts_hash, facts_json, plan_json, model, status, accepted_at, paused_at, updated_at';

/** A stored plan, or null when what is stored no longer fits the contract (it is never shown half-valid). */
function toPlan(row: PlanRow): StoredPlan | null {
  try {
    const plan = PlanV1.safeParse(JSON.parse(row.plan_json));
    const facts = PlanFactsV1.safeParse(JSON.parse(row.facts_json));
    if (!plan.success || !facts.success) return null;
    return {
      id: row.id,
      createdAt: row.created_at,
      plan: plan.data,
      facts: facts.data,
      status: row.status,
      acceptedAt: row.accepted_at,
      pausedAt: row.paused_at,
      updatedAt: row.updated_at,
    };
  } catch {
    return null;
  }
}

export async function insertPlan(db: Db, p: StoredPlan): Promise<void> {
  await db.run(
    `INSERT INTO plan (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      p.id,
      p.createdAt,
      p.plan.intensity,
      p.plan.factsHash,
      JSON.stringify(p.facts),
      JSON.stringify(p.plan),
      p.plan.model,
      p.status,
      p.acceptedAt,
      p.pausedAt,
      p.updatedAt,
    ],
  );
}

export async function getPlan(db: Db, id: string): Promise<StoredPlan | null> {
  const row = await db.get<PlanRow>(`SELECT ${COLUMNS} FROM plan WHERE id = ?`, [id]);
  return row ? toPlan(row) : null;
}

/** Newest first. */
export async function listPlans(db: Db, limit = 20): Promise<StoredPlan[]> {
  const rows = await db.all<PlanRow>(`SELECT ${COLUMNS} FROM plan ORDER BY created_at DESC, id LIMIT ?`, [limit]);
  return rows.map(toPlan).filter((p): p is StoredPlan => p !== null);
}

/** The plan the plan page shows: the active or paused one, otherwise the newest draft. */
export async function currentPlan(db: Db): Promise<StoredPlan | null> {
  const plans = await listPlans(db, 50);
  return (
    plans.find((p) => p.status === 'active' || p.status === 'paused') ?? plans.find((p) => p.status === 'draft') ?? null
  );
}

/** Replaces the plan's content (an edited day). */
export async function updatePlanContent(db: Db, id: string, plan: PlanV1, now: number): Promise<void> {
  await db.run('UPDATE plan SET plan_json = ?, updated_at = ? WHERE id = ?', [JSON.stringify(plan), now, id]);
}

/**
 * Makes a plan the active one, archiving any other that was active, paused, or waiting as a draft. Only one plan is
 * ever in use.
 */
export async function activatePlan(db: Db, id: string, now: number): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.run(
      `UPDATE plan SET status = 'archived', updated_at = ? WHERE id <> ? AND status IN ('draft', 'active', 'paused')`,
      [now, id],
    );
    await tx.run(
      `UPDATE plan SET status = 'active', accepted_at = COALESCE(accepted_at, ?), paused_at = NULL, updated_at = ? WHERE id = ?`,
      [now, now, id],
    );
  });
}

/** Starts a plan over from day 1 today (repeating a finished one). Any other plan in use is archived. */
export async function restartPlan(db: Db, id: string, now: number): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.run(
      `UPDATE plan SET status = 'archived', updated_at = ? WHERE id <> ? AND status IN ('draft', 'active', 'paused')`,
      [now, id],
    );
    await tx.run(`UPDATE plan SET status = 'active', accepted_at = ?, paused_at = NULL, updated_at = ? WHERE id = ?`, [
      now,
      now,
      id,
    ]);
  });
}

export async function pausePlanRow(db: Db, id: string, now: number): Promise<void> {
  await db.run(`UPDATE plan SET status = 'paused', paused_at = ?, updated_at = ? WHERE id = ? AND status = 'active'`, [now, now, id]);
}

/** Resumes a paused plan, shifting its start forward by the time it was paused so no day is lost. */
export async function resumePlanRow(db: Db, id: string, now: number): Promise<void> {
  await db.run(
    `UPDATE plan SET status = 'active', accepted_at = accepted_at + (? - paused_at), paused_at = NULL, updated_at = ?
     WHERE id = ? AND status = 'paused' AND accepted_at IS NOT NULL AND paused_at IS NOT NULL`,
    [now, now, id],
  );
}

export async function archivePlan(db: Db, id: string, now: number): Promise<void> {
  await db.run(`UPDATE plan SET status = 'archived', updated_at = ? WHERE id = ?`, [now, id]);
}

// ---------------------------------------------------------------- feedback

export type PlanFeedback = { planId: string; day: number; rating: FeedbackRating; note: string | null; updatedAt: number };

export const feedbackId = (planId: string, day: number) => `${planId}:${day}`;

export async function saveFeedback(
  db: Db,
  planId: string,
  day: number,
  rating: FeedbackRating,
  note: string | null,
  now: number,
): Promise<void> {
  await db.run(
    `INSERT INTO plan_feedback (id, plan_id, day, rating, note, updated_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET rating = excluded.rating, note = excluded.note, updated_at = excluded.updated_at`,
    [feedbackId(planId, day), planId, day, rating, note, now],
  );
}

export async function listFeedback(db: Db, planId: string): Promise<PlanFeedback[]> {
  const rows = await db.all<{ plan_id: string; day: number; rating: FeedbackRating; note: string | null; updated_at: number }>(
    'SELECT plan_id, day, rating, note, updated_at FROM plan_feedback WHERE plan_id = ? ORDER BY day',
    [planId],
  );
  return rows.map((r) => ({ planId: r.plan_id, day: r.day, rating: r.rating, note: r.note, updatedAt: r.updated_at }));
}

/**
 * What past feedback says, for the next plan: how many days were "useful" or "too hard", and which activities were too
 * hard. Looks at the plans of the last 60 days.
 */
export async function feedbackSummary(db: Db, now: number): Promise<FeedbackSummary> {
  const since = now - 60 * 24 * 60 * 60 * 1000;
  const rows = await db.all<{ rating: FeedbackRating; plan_json: string; day: number }>(
    `SELECT f.rating AS rating, p.plan_json AS plan_json, f.day AS day
       FROM plan_feedback f JOIN plan p ON p.id = f.plan_id WHERE p.created_at >= ?`,
    [since],
  );
  let useful = 0;
  let tooHard = 0;
  const hard: string[] = [];
  for (const row of rows) {
    if (row.rating === 'useful') useful += 1;
    else {
      tooHard += 1;
      try {
        const id = (JSON.parse(row.plan_json) as PlanV1).days.find((d) => d.day === row.day)?.activity.id;
        if (id && activityById(id)) hard.push(id);
      } catch {
        // an unreadable plan contributes the rating but no activity
      }
    }
  }
  return { useful, tooHard, tooHardActivityIds: [...new Set(hard)] };
}
