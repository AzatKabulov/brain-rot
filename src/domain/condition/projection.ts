/**
 * Projected recovery (docs/CONDITION_MODEL.md §4.7). The iPhone cannot observe anything itself: its brain is the
 * Android phone's, as of the time Android last reported. While a focus session runs on the iPhone, the time after
 * Android's coverage is shown as if it were rest, clearly marked as projected, until real observations arrive and
 * replace it. Time outside any session after coverage stays frozen (a gap), so the iPhone never claims anything
 * about hours nobody watched.
 */
import type { EngineInterval } from './engine';

export type ProjectedSpan = { start: number; end: number };

/**
 * Intervals covering [coverageEnd, end], where `end` is the last moment any span reaches (capped at `now`):
 * rest inside the spans, gaps between them. Returns an empty list when no span reaches past coverage.
 */
export function projectTimeline(coverageEnd: number, now: number, spans: readonly ProjectedSpan[]): EngineInterval[] {
  const clipped = spans
    .map((s) => ({ start: Math.max(s.start, coverageEnd), end: Math.min(s.end, now) }))
    .filter((s) => s.end > s.start)
    .sort((a, b) => a.start - b.start);
  if (clipped.length === 0) return [];

  const tail: EngineInterval[] = [];
  let cursor = coverageEnd;
  const push = (start: number, end: number, kind: 'rest' | 'gap') => {
    if (end <= start) return;
    const last = tail[tail.length - 1];
    if (last && last.kind === kind && last.end === start) last.end = end;
    else tail.push({ start, end, kind });
  };
  for (const span of clipped) {
    push(cursor, span.start, 'gap');
    push(Math.max(cursor, span.start), span.end, 'rest');
    cursor = Math.max(cursor, span.end);
  }
  return tail;
}

/** How much of a timeline tail is projected rest. */
export const projectedMs = (tail: readonly EngineInterval[]): number =>
  tail.filter((iv) => iv.kind === 'rest').reduce((n, iv) => n + iv.end - iv.start, 0);
