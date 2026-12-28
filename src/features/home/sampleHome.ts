/**
 * SAMPLE data for looking at Home in each of its states: the design page (/dev/home) and the accessibility tests use
 * it. None of it is anyone's usage, and it is never stored or sent.
 */
import { DEFAULT_PREFERENCES } from '../../data/repos/basics';
import { whyLine } from '../../domain/condition/why';
import { BUILTIN_ROUTINES } from '../../domain/focus/routines';
import { endSession, startSession } from '../../domain/focus/session';
import { GROUP, type DailySummaryRow } from '../../domain/insights/daily';
import { dateStart } from '../../domain/insights/rollup';
import { localDateOf } from '../../domain/rewards/coins';
import type { HomeData } from '../../services/home';
import { lookFromLoads } from '../../ui/brain/scene';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const pomodoro = BUILTIN_ROUTINES.find((r) => r.id === 'pomodoro')!;

export const SAMPLE_LABELS = new Map([
  ['com.instagram.android', 'Instagram'],
  ['com.zhiliaoapp.musically', 'TikTok'],
]);

export type HomeVariant = { id: string; label: string; build: (now: number) => HomeData };

/** A day's summary rows for sample numbers (the group row plus two apps). */
function rows(date: string, activeMin: number, covered: number): DailySummaryRow[] {
  const share = [0.62, 0.38];
  const apps = ['com.instagram.android', 'com.zhiliaoapp.musically'];
  return [
    { localDate: date, packageName: GROUP, activeMs: activeMin * MIN, visits: Math.round(activeMin / 4), openings: Math.round(activeMin / 7), coveredMs: covered },
    ...apps.map((p, i) => ({
      localDate: date,
      packageName: p,
      activeMs: Math.round(activeMin * MIN * share[i]),
      visits: Math.round((activeMin / 4) * share[i]),
      openings: Math.round((activeMin / 7) * share[i]),
      coveredMs: covered,
    })),
  ];
}

export function homeSample(now: number, fog: number, buildup: number, over: Partial<HomeData> = {}): HomeData {
  const look = lookFromLoads(fog, buildup);
  const today = localDateOf(now);
  const midnight = dateStart(today);
  const coveredUntil = now - 3 * MIN;
  const covered = Math.max(0, coveredUntil - midnight);
  return {
    prefs: { ...DEFAULT_PREFERENCES, name: 'Brainy', onboarded: true },
    tracking: 'active',
    source: { kind: 'local' },
    brain: 'live',
    now,
    fog,
    buildup,
    condition: look.condition,
    state: look.state,
    projected: false,
    coveredUntil,
    trackingSince: now - 6 * DAY,
    why: whyLine(look.state, { nowKind: null, awayMin: null, usedLast3hMin: 40, breakCounted: false, focusActive: false }),
    awayMin: 3,
    breakCounted: false,
    inTrackedApp: false,
    today: rows(today, Math.min(38, Math.floor((covered * 0.4) / MIN)), covered),
    yesterday: rows(localDateOf(midnight - 1), 96, DAY),
    tracked: ['com.instagram.android', 'com.zhiliaoapp.musically'],
    session: null,
    otherSession: null,
    balance: 85,
    owned: [],
    equipped: {},
    routines: [...BUILTIN_ROUTINES],
    recentSessions: [],
    account: { configured: true, signedIn: false, email: null, lastSyncAt: null, lastError: null, pending: 0 },
    ...over,
  };
}

const recent = (now: number): HomeData['recentSessions'] => {
  const s = endSession(startSession({ id: 'r1', routine: pomodoro, now: now - 3 * 60 * MIN, basis: 'observed' }), now - 2 * 60 * MIN);
  return [{ session: { ...s, settledAt: now - 2 * 60 * MIN }, coins: 32, deviceName: 'Android phone', thisDevice: true }];
};

export const HOME_VARIANTS: HomeVariant[] = [
  { id: 'thriving', label: 'Thriving', build: (now) => homeSample(now, 0, 0, { recentSessions: recent(now) }) },
  { id: 'calm', label: 'Calm', build: (now) => homeSample(now, 38, 30) },
  { id: 'tired', label: 'Tired', build: (now) => homeSample(now, 90, 80) },
  { id: 'frazzled', label: 'Frazzled', build: (now) => homeSample(now, 150, 130) },
  { id: 'exhausted', label: 'Exhausted', build: (now) => homeSample(now, 256, 150) },
  {
    id: 'focus',
    label: 'Focus',
    build: (now) =>
      homeSample(now, 60, 40, { session: startSession({ id: 's', routine: pomodoro, now: now - 9 * MIN, basis: 'observed' }) }),
  },
  {
    id: 'break',
    label: 'Break',
    build: (now) =>
      homeSample(now, 40, 40, { session: startSession({ id: 's', routine: pomodoro, now: now - 27 * MIN, basis: 'observed' }) }),
  },
  { id: 'break-counted', label: 'Break counted', build: (now) => homeSample(now, 60, 50, { awayMin: 14, breakCounted: true, why: 'Nice break. The fog is clearing.' }) },
  {
    id: 'outfit',
    label: 'Wearing things',
    build: (now) =>
      homeSample(now, 20, 20, {
        balance: 240,
        owned: ['hat-party', 'tint-mint', 'room-garden'],
        equipped: { hat: 'hat-party', tint: 'tint-mint', room: 'room-garden' },
        recentSessions: recent(now),
      }),
  },
  {
    id: 'paused',
    label: 'Paused',
    build: (now) => homeSample(now, 0, 0, { tracking: 'limited', brain: 'paused', why: 'Usage access is off, so your brain is paused. Turn it on in settings.' }),
  },
  { id: 'stale', label: 'Stale', build: (now) => homeSample(now, 60, 50, { brain: 'stale', coveredUntil: now - 5 * 60 * MIN }) },
  {
    id: 'gathering',
    label: 'Gathering',
    build: (now) =>
      homeSample(now, 0, 0, {
        brain: 'gathering',
        coveredUntil: now,
        trackingSince: now,
        why: 'Just started watching your tracked apps. Use your phone normally and your brain will react once data arrives.',
        today: [],
        yesterday: [],
      }),
  },
  {
    id: 'iphone',
    label: 'iPhone, no Android',
    build: (now) =>
      homeSample(now, 0, 0, {
        tracking: 'unavailable',
        source: { kind: 'none' },
        brain: 'paused',
        coveredUntil: null,
        trackingSince: null,
        why: 'This phone cannot see other apps. Sign in to see the brain from your Android phone.',
        today: [],
        yesterday: [],
      }),
  },
];
