/**
 * The focus lifecycle: start, end, and settle rewards exactly once, including when the app was away as a session ended.
 */
import { CONDITION_V2, Engine, type SessionSettlement } from '../domain/condition/engine';
import {
  REMINDER_COOLDOWN_MS,
  REMINDER_MESSAGES,
  BLOCK_DONE_TEXT,
  BREAK_OVER_TEXT,
  SESSION_DONE_TEXT,
} from '../domain/focus/reminders';
import type { Routine } from '../domain/focus/routines';
import {
  endSession,
  isOverdue,
  lastPlannedEnd,
  reminderWindows,
  startSession,
  toEngineSession,
  type FocusSessionRecord,
} from '../domain/focus/session';
import { computeGrants, localDateOf, type RewardGrant } from '../domain/rewards/coins';
import { newId } from '../lib/id';
import { getPreferences, writeLog } from '../data/repos/basics';
import {
  getActiveSession,
  getSession,
  listOpenSessionsElsewhere,
  listUnsettledSessions,
  saveSession,
  type SessionWithDevice,
} from '../data/repos/focus';
import { coinsGrantedOn, insertGrants, listGrants } from '../data/repos/rewards';
import { currentTracked } from '../data/repos/usage';
import { buildEngine, PROJECTION_WINDOW_MS } from './condition';
import { usageDevice } from './devices';
import { ingest } from './ingest';
import { createQueue } from './mutex';
import type { Deps, MonitorConfig } from './types';

const queue = createQueue();

export type SettleResult = {
  session: FocusSessionRecord;
  grants: RewardGrant[];
  coins: number;
  settlement: SessionSettlement | null;
  /** True when this call did the settling; false when the session had already been settled. */
  fresh: boolean;
  /** The session is closed but its coins wait for the Android phone to report the time it covered. */
  pending: boolean;
};

function monitorConfig(session: FocusSessionRecord, packages: string[], now: number, remind: boolean): MonitorConfig {
  const windows = reminderWindows(session, now).flat();
  return {
    sessionId: session.id,
    packages,
    windows,
    untilMs: lastPlannedEnd(session),
    cooldownMs: REMINDER_COOLDOWN_MS,
    pollMs: 5000,
    remind,
    messages: [...REMINDER_MESSAGES],
    blockDoneText: BLOCK_DONE_TEXT,
    breakOverText: BREAK_OVER_TEXT,
    sessionDoneText: SESSION_DONE_TEXT,
  };
}

/** Starts watching for tracked apps during the work blocks still ahead. Only sessions that can observe do this. */
async function armMonitor(deps: Deps, session: FocusSessionRecord): Promise<void> {
  if (session.basis !== 'observed') return;
  const now = deps.now();
  const packages = await currentTracked(deps.db);
  const prefs = await getPreferences(deps.db);
  if (reminderWindows(session, now).length === 0) return;
  deps.monitor.start(monitorConfig(session, packages, now, prefs.reminders && packages.length > 0));
}

/** Begins a focus session. Only one can run at a time. */
export function startFocus(deps: Deps, routine: Routine, intention: string | null): Promise<FocusSessionRecord> {
  return queue(async () => {
    const existing = await getActiveSession(deps.db, deps.deviceId);
    if (existing) return existing;
    await ingest(deps); // bring observations up to date so the session starts from a current picture
    const now = deps.now();
    const session = startSession({
      id: newId('fs'),
      routine,
      intention,
      now,
      basis: deps.source.access() === 'granted' ? 'observed' : 'timer',
    });
    await saveSession(deps.db, deps.deviceId, session);
    await armMonitor(deps, session);
    await writeLog(deps.db, now, 'info', 'focus', 'started', {
      id: session.id,
      routine: routine.id,
      basis: session.basis,
    });
    return session;
  });
}

/** Closes the session now (a deliberate stop) and settles its rewards. */
export function endFocus(deps: Deps, sessionId: string): Promise<SettleResult> {
  return queue(async () => {
    const session = await getSession(deps.db, sessionId);
    if (!session) throw new Error(`No focus session ${sessionId}`);
    const closed = endSession(session, deps.now());
    if (closed !== session) await saveSession(deps.db, deps.deviceId, closed);
    deps.monitor.stop();
    return settle(deps, closed.id);
  });
}

/**
 * Housekeeping for a launch or a background run: closes a session whose schedule ran out while nobody was
 * watching, settles any closed-but-unsettled sessions, and restarts the monitor if a session is still running.
 */
export function reconcileFocus(deps: Deps): Promise<{ settled: SettleResult[]; active: FocusSessionRecord | null }> {
  return queue(async () => {
    const settled: SettleResult[] = [];
    const now = deps.now();
    const active = await getActiveSession(deps.db, deps.deviceId);
    if (active && isOverdue(active, now)) {
      await saveSession(deps.db, deps.deviceId, endSession(active, now));
      deps.monitor.stop();
    }
    for (const session of await listUnsettledSessions(deps.db, deps.deviceId))
      settled.push(await settle(deps, session.id));
    const stillActive = await getActiveSession(deps.db, deps.deviceId);
    if (stillActive && !deps.monitor.isRunning()) await armMonitor(deps, stillActive);
    return { settled, active: stillActive };
  });
}

/** Settles one closed session's rewards, once. Calling it again returns the same grants and adds nothing. */
async function settle(deps: Deps, sessionId: string): Promise<SettleResult> {
  const { db, deviceId } = deps;
  await ingest(deps); // observations must reach the end of the session
  const now = deps.now();
  const session = await getSession(db, sessionId);
  if (!session || session.endedAt === null) throw new Error(`Session ${sessionId} is not closed`);
  if (session.settledAt !== null) {
    const grants = await listGrants(db, sessionId);
    return {
      session,
      grants,
      coins: grants.reduce((n, g) => n + g.coins, 0),
      settlement: null,
      fresh: false,
      pending: false,
    };
  }

  const usage = await usageDevice(deps);
  const built = usage ? await buildEngine(db, usage.id) : null;
  const end = session.endedAt;
  const covered = built !== null && built.rangeStart <= session.startedAt && built.coverageEnd >= end;

  // A timer-based session on the iPhone waits for Android to report the time it covered. After a day it settles
  // as timer-based anyway, so a phone that never reports in cannot hold coins back forever.
  if (usage?.remote && !covered && now - end < PROJECTION_WINDOW_MS) {
    return { session, grants: [], coins: 0, settlement: null, fresh: false, pending: true };
  }

  const settlement = covered
    ? (built.engine.settlements.find((s) => s.id === session.id) ?? null)
    : timerSettlement(session);
  return db.transaction(async (tx) => {
    // Nothing to settle only when the whole session lies inside an earlier session on another phone.
    const grants = settlement
      ? computeGrants({
          settlement,
          sessionStart: session.startedAt,
          grantedToday: await coinsGrantedOn(tx, localDateOf(session.startedAt), session.id),
          now,
        })
      : [];
    await insertGrants(tx, grants);
    // Focus time counts what was spent away from tracked apps: observed, plus any time counted on the timer.
    const focusMs = settlement ? settlement.blocks.reduce((n, b) => n + b.eligibleMs + b.gapMs, 0) : 0;
    const settled = { ...session, settledAt: now, focusMs: Math.round(focusMs) };
    await saveSession(tx, deviceId, settled);
    await writeLog(tx, now, 'info', 'focus', 'settled', {
      id: session.id,
      coins: grants.reduce((n, g) => n + g.coins, 0),
      reason: session.endReason,
      basis: covered ? 'observed' : 'timer',
    });
    return {
      session: settled,
      grants,
      coins: grants.reduce((n, g) => n + g.coins, 0),
      settlement,
      fresh: true,
      pending: false,
    };
  });
}

/** When no observation covers a session, all of it is unobserved time, so its coins are labeled timer-based. */
function timerSettlement(session: FocusSessionRecord): SessionSettlement {
  const end = session.endedAt as number;
  const engine = new Engine(CONDITION_V2, [{ start: session.startedAt, end, kind: 'gap' }], [toEngineSession(session)]);
  const found = engine.settlements.find((s) => s.id === session.id);
  if (!found) throw new Error(`Session ${session.id} fell outside the observed timeline`);
  return found;
}

/**
 * A session another phone still has open (one-active-session rule). The caller offers to show it instead of
 * starting a second one. Sessions past their planned end are not running anymore.
 */
export async function otherActiveSession(deps: Deps): Promise<SessionWithDevice | null> {
  const open = await listOpenSessionsElsewhere(deps.db, deps.deviceId);
  const now = deps.now();
  return open.find(({ session }) => now < lastPlannedEnd(session)) ?? null;
}
