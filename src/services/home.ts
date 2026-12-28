/** Everything the Home screen shows, assembled from storage in one call. */
import { CONDITION_V2 } from '../domain/condition/engine';
import type { BrainState } from '../domain/condition/curve';
import { whyFacts, whyLine } from '../domain/condition/why';
import { BUILTIN_ROUTINES, type Routine } from '../domain/focus/routines';
import { lastPlannedEnd, type FocusSessionRecord } from '../domain/focus/session';
import { GROUP, type DailySummaryRow } from '../domain/insights/daily';
import { dateStart } from '../domain/insights/rollup';
import type { CosmeticSlot } from '../domain/rewards/catalog';
import { localDateOf } from '../domain/rewards/coins';
import { getPreferences, type Preferences } from '../data/repos/basics';
import {
  getActiveSession,
  listCustomRoutines,
  listOpenSessionsElsewhere,
  listRecentSessions,
} from '../data/repos/focus';
import { coinBalance, getEquipped, listGrants, ownedItemIds } from '../data/repos/rewards';
import { currentTracked, getCursor, loadSummaries } from '../data/repos/usage';
import { accountInfo, type AccountInfo } from './account';
import { readBrain } from './condition';
import { deviceName, usageDevice } from './devices';
import type { Deps } from './types';

export type Tracking = 'active' | 'limited' | 'unavailable';

/** After this long without new observations the brain says it is out of date (PRODUCT_SPEC §5.4). */
export const STALE_AFTER_MS = 2 * 60 * 60 * 1000;

/** Where the brain's numbers come from. */
export type Source =
  /** This phone observes its own apps. */
  | { kind: 'local' }
  /** Another phone does (the iPhone shows the Android phone's usage). */
  | { kind: 'remote'; name: string | null }
  /** This phone cannot observe, and no phone that can is linked. */
  | { kind: 'none' };

/** How the brain should look: `live`, `paused` (no usable source), `stale` (the source stopped reporting), or `gathering` (tracking is on, waiting for the first observations). */
export type BrainView = 'live' | 'paused' | 'stale' | 'gathering';

export type FocusHistoryItem = { session: FocusSessionRecord; coins: number; deviceName: string; thisDevice: boolean };

export type HomeData = {
  prefs: Preferences;
  /** `active`: usage access granted. `limited`: access missing. `unavailable`: this device cannot observe apps. */
  tracking: Tracking;
  source: Source;
  brain: BrainView;
  now: number;
  fog: number;
  buildup: number;
  condition: number;
  state: BrainState;
  /** True when the numbers include projected recovery that real observations have not confirmed yet. */
  projected: boolean;
  /** How far real observations reach, or null if nothing has been observed. */
  coveredUntil: number | null;
  /** When tracking began (the first observation), or null. */
  trackingSince: number | null;
  why: string;
  /** Minutes since tracked use last ended (null if none lately), and whether that break has lasted the 10 that count. */
  awayMin: number | null;
  breakCounted: boolean;
  /** A tracked app is in front right now. */
  inTrackedApp: boolean;
  /** Today's summary rows: the `*` row is the whole tracked group. */
  today: DailySummaryRow[];
  /** Yesterday's, for the comparison card when today has too little observed time. */
  yesterday: DailySummaryRow[];
  tracked: string[];
  session: FocusSessionRecord | null;
  /** A session still running on another phone of the account. */
  otherSession: { session: FocusSessionRecord; deviceName: string } | null;
  balance: number;
  owned: string[];
  equipped: Partial<Record<CosmeticSlot, string>>;
  routines: Routine[];
  recentSessions: FocusHistoryItem[];
  account: AccountInfo;
};

export async function loadHome(deps: Deps): Promise<HomeData> {
  const { db, deviceId, source } = deps;
  const now = deps.now();
  const prefs = await getPreferences(db);
  const access = source.access();
  const tracking: Tracking = access === 'granted' ? 'active' : access === 'denied' ? 'limited' : 'unavailable';
  const usage = await usageDevice(deps);
  const remote = usage?.remote ?? false;
  const reading = await readBrain(db, usage?.id ?? deviceId, now, CONDITION_V2, { project: remote });
  const session = await getActiveSession(db, deviceId);
  const account = await accountInfo(deps);
  const date = localDateOf(now);
  const yesterdayDate = localDateOf(dateStart(date) - 12 * 60 * 60 * 1000);

  const sourceInfo: Source = !usage
    ? { kind: 'none' }
    : remote
      ? { kind: 'remote', name: usage.name }
      : { kind: 'local' };
  const stale = reading.coveredUntil !== null && now - reading.coveredUntil > STALE_AFTER_MS;
  const brain: BrainView =
    sourceInfo.kind === 'none' || tracking === 'limited'
      ? 'paused'
      : stale
        ? 'stale'
        : !reading.hasObserved
          ? 'gathering'
          : 'live';

  const facts = whyFacts(reading.intervals, now, session !== null && now < lastPlannedEnd(session));
  let why: string;
  if (sourceInfo.kind === 'none') {
    why = account.configured
      ? 'This phone cannot see other apps. Sign in to see the brain from your Android phone.'
      : 'This phone cannot see other apps, so there is nothing to track here.';
  } else if (tracking === 'limited') {
    why = 'Usage access is off, so your brain is paused. Turn it on in settings.';
  } else if (brain === 'gathering') {
    why =
      sourceInfo.kind === 'remote'
        ? 'Waiting for the first observations from your Android phone.'
        : 'Just started watching your tracked apps. Use your phone normally and your brain will react once data arrives.';
  } else {
    why = whyLine(reading.state, facts);
  }

  const recentSessions: FocusHistoryItem[] = [];
  for (const { session: s, deviceId: owner } of await listRecentSessions(db, 8)) {
    if (s.endedAt === null) continue;
    recentSessions.push({
      session: s,
      coins: (await listGrants(db, s.id)).reduce((n, g) => n + g.coins, 0),
      deviceName: await deviceName(db, owner),
      thisDevice: owner === deviceId,
    });
  }

  const running = (await listOpenSessionsElsewhere(db, deviceId)).find(({ session: s }) => now < lastPlannedEnd(s));
  const cursor = usage && !remote ? await getCursor(db, deviceId) : null;

  return {
    prefs,
    tracking,
    source: sourceInfo,
    brain,
    now,
    fog: reading.fog,
    buildup: reading.buildup,
    condition: reading.condition,
    state: reading.state,
    projected: reading.projected,
    coveredUntil: reading.coveredUntil ?? cursor?.queriedUntil ?? null,
    trackingSince: reading.intervals[0]?.start ?? cursor?.queriedUntil ?? null,
    why,
    awayMin: facts.awayMin,
    breakCounted: facts.breakCounted,
    inTrackedApp: facts.nowKind === 'use',
    today: usage ? await loadSummaries(db, usage.id, date, date) : [],
    yesterday: usage ? await loadSummaries(db, usage.id, yesterdayDate, yesterdayDate) : [],
    tracked: await currentTracked(db),
    session,
    otherSession: running ? { session: running.session, deviceName: await deviceName(db, running.deviceId) } : null,
    balance: await coinBalance(db),
    owned: await ownedItemIds(db),
    equipped: await getEquipped(db),
    routines: [...BUILTIN_ROUTINES, ...(await listCustomRoutines(db))],
    recentSessions,
    account,
  };
}

/** The group row of today's summary, or zeros. */
export function todayTotals(rows: readonly DailySummaryRow[]): {
  activeMs: number;
  visits: number;
  openings: number;
  coveredMs: number;
} {
  const group = rows.find((r) => r.packageName === GROUP);
  return {
    activeMs: group?.activeMs ?? 0,
    visits: group?.visits ?? 0,
    openings: group?.openings ?? 0,
    coveredMs: group?.coveredMs ?? 0,
  };
}
