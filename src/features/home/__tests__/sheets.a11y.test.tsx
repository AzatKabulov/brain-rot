import { fireEvent, render, screen } from '@testing-library/react-native';

import { BUILTIN_ROUTINES } from '../../../domain/focus/routines';
import { endSession, startSession } from '../../../domain/focus/session';
import { compareWeeks, describeComparison, summarizeWeek, type DayStats } from '../../../domain/insights/rollup';
import type { SettleResult } from '../../../services/focus';
import type { InsightsData } from '../../../services/insights';
import { auditControls, headings } from '../../../ui/__tests__/a11y';
import { AccountSheet } from '../../account/AccountSheet';
import { TrackedAppsSheet } from '../../apps/TrackedAppsSheet';
import { InsightsSheet } from '../../insights/InsightsSheet';
import { BrainInfoSheet } from '../BrainInfoSheet';
import { FocusStartSheet } from '../FocusStartSheet';
import { ResultSheet } from '../ResultSheet';
import { homeSample, SAMPLE_LABELS } from '../sampleHome';
import { SettingsSheet } from '../SettingsSheet';

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('../../../ui/brain/Brain', () => require('../../../ui/__tests__/brainMock'));
jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn() } }));
jest.mock('../../../platform/permissions', () => ({
  notificationsAllowed: jest.fn(async () => true),
  requestNotifications: jest.fn(async () => true),
}));
jest.mock('../../../platform/usage', () => ({
  openUsageAccessSettings: jest.fn(),
  usageAvailability: jest.fn(() => 'granted'),
  listInstalledApps: jest.fn(async () => [
    { packageName: 'com.zhiliaoapp.musically', label: 'TikTok' },
    { packageName: 'com.instagram.android', label: 'Instagram' },
    { packageName: 'com.example.notes', label: 'Notes' },
  ]),
}));

const NOW = new Date(2026, 9, 12, 14, 0, 0).getTime();
const MIN = 60_000;

const SAMPLE_DAYS: DayStats[] = [
  { date: '2026-10-06', activeMs: 40 * MIN, visits: 8, openings: 4, coveredMs: 24 * 60 * MIN, coverage: 1, complete: true, untracked: false, focusMs: 25 * MIN, sessions: 1, completedSessions: 1 },
  { date: '2026-10-07', activeMs: 30 * MIN, visits: 6, openings: 3, coveredMs: 24 * 60 * MIN, coverage: 1, complete: true, untracked: false, focusMs: 0, sessions: 0, completedSessions: 0 },
  { date: '2026-10-08', activeMs: 50 * MIN, visits: 9, openings: 5, coveredMs: 24 * 60 * MIN, coverage: 1, complete: true, untracked: false, focusMs: 25 * MIN, sessions: 1, completedSessions: 1 },
  { date: '2026-10-09', activeMs: 20 * MIN, visits: 4, openings: 2, coveredMs: 24 * 60 * MIN, coverage: 1, complete: true, untracked: false, focusMs: 0, sessions: 0, completedSessions: 0 },
  { date: '2026-10-10', activeMs: 35 * MIN, visits: 7, openings: 4, coveredMs: 24 * 60 * MIN, coverage: 1, complete: true, untracked: false, focusMs: 40 * MIN, sessions: 1, completedSessions: 1 },
  { date: '2026-10-11', activeMs: 25 * MIN, visits: 5, openings: 2, coveredMs: 12 * 60 * MIN, coverage: 0.5, complete: false, untracked: false, focusMs: 0, sessions: 0, completedSessions: 0 },
  { date: '2026-10-12', activeMs: 15 * MIN, visits: 3, openings: 1, coveredMs: 14 * 60 * MIN, coverage: 0.58, complete: false, untracked: false, focusMs: 0, sessions: 0, completedSessions: 0 },
];
const thisWeek = summarizeWeek(SAMPLE_DAYS);
const previousWeek = summarizeWeek(SAMPLE_DAYS);
const comparison = compareWeeks(thisWeek, previousWeek);

const SAMPLE_INSIGHTS: InsightsData = {
  available: true,
  fromAndroid: false,
  today: '2026-10-12',
  days: [...SAMPLE_DAYS, ...SAMPLE_DAYS],
  thisWeek,
  previousWeek,
  comparison,
  comparisonText: describeComparison(comparison),
  apps: [
    { packageName: 'com.instagram.android', avgMs: 20 * MIN, avgOpenings: 2, share: 0.57 },
    { packageName: 'com.zhiliaoapp.musically', avgMs: 15 * MIN, avgOpenings: 1.6, share: 0.43 },
  ],
  windows: [
    { window: 'morning', avgMs: 6 * MIN },
    { window: 'afternoon', avgMs: 10 * MIN },
    { window: 'evening', avgMs: 14 * MIN },
    { window: 'late_night', avgMs: 5 * MIN },
  ],
  windowDays: 5,
};

const mockStore = {
  home: { equipped: { hat: 'hat-party' } },
  setPrefs: jest.fn(async () => undefined),
  clearHistory: jest.fn(async () => undefined),
  refresh: jest.fn(async () => undefined),
  requestCode: jest.fn(async () => undefined),
  confirmCode: jest.fn(async () => ({ ok: true, outcome: { status: 'ok' } })),
  signOut: jest.fn(async () => undefined),
  deleteAccount: jest.fn(async () => undefined),
  syncNow: jest.fn(async () => undefined),
  startFocus: jest.fn(async () => null),
  saveRoutine: jest.fn(async () => ({ ok: true, routine: BUILTIN_ROUTINES[0] })),
  removeRoutine: jest.fn(async () => undefined),
  setTracked: jest.fn(async () => undefined),
  insights: jest.fn(async () => SAMPLE_INSIGHTS),
};

jest.mock('../../../state/app', () => ({
  useApp: (select?: (s: typeof mockStore) => unknown) => (select ? select(mockStore) : mockStore),
}));

describe('Secondary sheets accessibility audit', () => {
  test('SettingsSheet (active guest & signed-in limited) has valid labels and 44pt targets', async () => {
    const active = homeSample(NOW, 20, 20);
    await render(
      <SettingsSheet visible home={active} onClose={jest.fn()} onOpenApps={jest.fn()} onOpenAccount={jest.fn()} />,
    );
    expect(auditControls()).toEqual([]);
    expect(headings()).toContain('Settings');

    const limited = homeSample(NOW, 0, 0, {
      tracking: 'limited',
      account: {
        configured: true,
        signedIn: true,
        email: 'user@example.com',
        lastSyncAt: NOW - 5 * MIN,
        lastError: null,
        pending: 0,
      },
    });
    await render(
      <SettingsSheet visible home={limited} onClose={jest.fn()} onOpenApps={jest.fn()} onOpenAccount={jest.fn()} />,
    );
    expect(auditControls()).toEqual([]);
  });

  test('AccountSheet (signed out & signed in) passes control audit', async () => {
    const guest = homeSample(NOW, 10, 10);
    await render(<AccountSheet visible home={guest} onClose={jest.fn()} />);
    expect(auditControls()).toEqual([]);

    const signedIn = homeSample(NOW, 10, 10, {
      account: {
        configured: true,
        signedIn: true,
        email: 'user@example.com',
        lastSyncAt: NOW - 3 * MIN,
        lastError: 'Offline',
        pending: 2,
      },
    });
    await render(<AccountSheet visible home={signedIn} onClose={jest.fn()} />);
    expect(auditControls()).toEqual([]);
  });

  test('FocusStartSheet (routine list and custom routine editor) passes control audit', async () => {
    const custom = {
      id: 'rt-custom',
      name: 'Deep work',
      kind: 'custom' as const,
      builtin: false,
      workMin: 40,
      shortBreakMin: 8,
      longBreakMin: 20,
      blocks: 2,
      longBreakEvery: 0,
    };
    await render(
      <FocusStartSheet visible routines={[...BUILTIN_ROUTINES, custom]} observed onClose={jest.fn()} />,
    );
    expect(auditControls()).toEqual([]);
    await fireEvent.press(screen.getByRole('button', { name: 'New routine' }));
    expect(auditControls()).toEqual([]);
    expect(headings()).toContain('New routine');
  });

  test('BrainInfoSheet shows medical disclaimer and passes control audit', async () => {
    await render(<BrainInfoSheet visible home={homeSample(NOW, 40, 30)} onClose={jest.fn()} />);
    expect(auditControls()).toEqual([]);
    expect(screen.getByText(/not a measure of brain health/i)).toBeTruthy();
  });

  test('ResultSheet (earned coins, zero coins early end, pending Android) passes control audit', async () => {
    const session = endSession(
      startSession({ id: 's1', routine: BUILTIN_ROUTINES[0], now: NOW - 30 * MIN, basis: 'observed' }),
      NOW - 5 * MIN,
    );
    const earned: SettleResult = {
      session: { ...session, settledAt: NOW },
      settlement: {
        id: 's1',
        qualifiedAtMs: NOW - 20 * MIN,
        blocks: [{ eligibleMs: 25 * MIN, useMs: 0, gapMs: 0, completed: true, bonus: [1, 1] }],
      },
      grants: [],
      coins: 30,
      fresh: true,
      pending: false,
    };
    await render(<ResultSheet result={earned} onClose={jest.fn()} />);
    expect(auditControls()).toEqual([]);

    const pending: SettleResult = { ...earned, pending: true, coins: 0 };
    await render(<ResultSheet result={pending} onClose={jest.fn()} />);
    expect(auditControls()).toEqual([]);
  });

  test('InsightsSheet passes control audit once data loads', async () => {
    await render(<InsightsSheet visible labels={SAMPLE_LABELS} onClose={jest.fn()} />);
    await screen.findByText(/The last 7 days/);
    expect(auditControls()).toEqual([]);
  });

  test('TrackedAppsSheet passes control audit with installed apps and on iPhone unavailable mode', async () => {
    await render(
      <TrackedAppsSheet visible tracked={['com.zhiliaoapp.musically']} canTrack onClose={jest.fn()} />,
    );
    await screen.findByText('TikTok');
    expect(auditControls()).toEqual([]);

    await render(<TrackedAppsSheet visible tracked={[]} canTrack={false} onClose={jest.fn()} />);
    expect(auditControls()).toEqual([]);
  });
});
