/**
 * Two phones can each run a session while offline, so the account may hold sessions that overlap in time. The
 * engine needs them one after another (docs/ARCHITECTURE.md §9): the earlier session keeps the shared minutes, and
 * the later one only counts from the moment the earlier one ended.
 */
import type { FocusSessionInput } from '../condition/engine';

export function resolveOverlaps(sessions: readonly FocusSessionInput[]): FocusSessionInput[] {
  const ordered = [...sessions].sort((a, b) => a.blocks[0].start - b.blocks[0].start || a.end - b.end);
  const resolved: FocusSessionInput[] = [];
  let busyUntil = -Infinity;
  for (const session of ordered) {
    const blocks = session.blocks
      .map((b) => ({ start: Math.max(b.start, busyUntil), plannedEnd: b.plannedEnd }))
      // A block that starts after the session was ended early never happened.
      .filter((b) => b.plannedEnd > b.start && b.start < session.end);
    if (blocks.length === 0) continue; // entirely inside an earlier session
    resolved.push({ ...session, blocks });
    busyUntil = Math.max(busyUntil, session.end);
  }
  return resolved;
}
