/** Pure helpers for filtering and exporting the on-device diagnostic log (never uploaded). */
import type { LogEntry, LogLevel } from '../data/repos/basics';

export type LogFilter = 'all' | LogLevel;

export function filterLogs(entries: readonly LogEntry[], filter: LogFilter): LogEntry[] {
  return filter === 'all' ? [...entries] : entries.filter((e) => e.level === filter);
}

export function formatLogLine(entry: LogEntry): string {
  const iso = new Date(entry.at).toISOString();
  const extra = entry.data === null || entry.data === undefined ? '' : ` ${JSON.stringify(entry.data)}`;
  return `${iso} [${entry.level.toUpperCase()}] (${entry.area}) ${entry.message}${extra}`;
}

export function formatLogsForExport(entries: readonly LogEntry[], now: number): string {
  return JSON.stringify(
    {
      exportedAt: new Date(now).toISOString(),
      note: 'Local Brainrot diagnostic log. Never uploaded automatically and contains no messages or content.',
      count: entries.length,
      entries: entries.map((e) => ({
        id: e.id,
        at: new Date(e.at).toISOString(),
        level: e.level,
        area: e.area,
        message: e.message,
        ...(e.data !== null && e.data !== undefined ? { data: e.data } : {}),
      })),
    },
    null,
    2,
  );
}
