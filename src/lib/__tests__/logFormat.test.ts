import type { LogEntry } from '../../data/repos/basics';
import { filterLogs, formatLogLine, formatLogsForExport } from '../logFormat';

const T0 = Date.UTC(2026, 9, 12, 12, 0, 0);

const SAMPLE: LogEntry[] = [
  { id: 3, at: T0 + 2000, level: 'error', area: 'sync', message: 'timeout', data: { code: 504 } },
  { id: 2, at: T0 + 1000, level: 'warn', area: 'plan', message: 'quota reached', data: null },
  { id: 1, at: T0, level: 'info', area: 'setup', message: 'completed', data: { apps: 4 } },
];

describe('logFormat', () => {
  test('filters by level and preserves order', () => {
    expect(filterLogs(SAMPLE, 'all').map((e) => e.id)).toEqual([3, 2, 1]);
    expect(filterLogs(SAMPLE, 'warn').map((e) => e.id)).toEqual([2]);
    expect(filterLogs(SAMPLE, 'error').map((e) => e.id)).toEqual([3]);
    expect(filterLogs(SAMPLE, 'info').map((e) => e.id)).toEqual([1]);
  });

  test('formats a single entry cleanly with optional data', () => {
    expect(formatLogLine(SAMPLE[1])).toBe('2026-10-12T12:00:01.000Z [WARN] (plan) quota reached');
    expect(formatLogLine(SAMPLE[2])).toBe('2026-10-12T12:00:00.000Z [INFO] (setup) completed {"apps":4}');
  });

  test('exports structured JSON with local-only privacy note and omits null data', () => {
    const parsed = JSON.parse(formatLogsForExport(SAMPLE, T0 + 5000));
    expect(parsed.exportedAt).toBe('2026-10-12T12:00:05.000Z');
    expect(parsed.note).toMatch(/Never uploaded/);
    expect(parsed.count).toBe(3);
    expect(parsed.entries[1]).not.toHaveProperty('data');
    expect(parsed.entries[2].data).toEqual({ apps: 4 });
  });
});
