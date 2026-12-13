/**
 * Which observed period and app a comparison card talks about. A card needs real, well-observed time: this picks it,
 * or returns null, and a null means no card at all (PRODUCT_SPEC §5.8: never from missing data).
 */
import type { CardSource } from '../alternatives/select';
import { displayName } from '../catalog/catalog';
import { localDateOf } from '../rewards/coins';
import { GROUP, type DailySummaryRow } from './daily';
import { dateStart, MIN_DAY_COVERAGE } from './rollup';

const MINUTE = 60_000;
/** An app gets its own card at this many minutes; otherwise the whole tracked group does, at `GROUP_MIN`. */
const APP_MIN_MINUTES = 10;
const GROUP_MIN_MINUTES = 15;
/** Today needs at least this much observed time so far before it says anything. */
const MIN_WINDOW_MS = 15 * MINUTE;

export function pickCardSource(input: {
  todayRows: readonly DailySummaryRow[];
  yesterdayRows: readonly DailySummaryRow[];
  names: ReadonlyMap<string, string>;
  now: number;
  /** How far observations reach, or null if they have not started. */
  coveredUntil: number | null;
  trackingSince: number | null;
}): CardSource | null {
  const { now, coveredUntil, trackingSince } = input;
  if (trackingSince === null || coveredUntil === null) return null;

  const today = localDateOf(now);
  const todayStart = dateStart(today);
  const yesterdayDate = localDateOf(todayStart - 12 * 60 * MINUTE);
  const yesterdayStart = dateStart(yesterdayDate);

  // Today so far, if enough of it was observed.
  const windowStart = Math.max(todayStart, trackingSince);
  const windowEnd = Math.min(now, coveredUntil);
  const todayGroup = input.todayRows.find((r) => r.packageName === GROUP);
  if (todayGroup && windowEnd - windowStart >= MIN_WINDOW_MS && todayGroup.coveredMs / (windowEnd - windowStart) >= MIN_DAY_COVERAGE) {
    const source = fromRows(input.todayRows, today, true, input.names);
    if (source) return source;
  }

  // Otherwise yesterday, if the whole day was observed.
  const yesterdayGroup = input.yesterdayRows.find((r) => r.packageName === GROUP);
  if (yesterdayGroup && trackingSince <= yesterdayStart && yesterdayGroup.coveredMs / (todayStart - yesterdayStart) >= MIN_DAY_COVERAGE) {
    return fromRows(input.yesterdayRows, yesterdayDate, false, input.names);
  }
  return null;
}

function fromRows(
  rows: readonly DailySummaryRow[],
  date: string,
  partial: boolean,
  names: ReadonlyMap<string, string>,
): CardSource | null {
  const group = rows.find((r) => r.packageName === GROUP);
  const top = rows
    .filter((r) => r.packageName !== GROUP)
    .sort((a, b) => b.activeMs - a.activeMs || a.packageName.localeCompare(b.packageName))[0];
  if (top && top.activeMs / MINUTE >= APP_MIN_MINUTES) {
    return { label: displayName(top.packageName, names), minutes: top.activeMs / MINUTE, date, partial };
  }
  if (group && group.activeMs / MINUTE >= GROUP_MIN_MINUTES) {
    return { label: 'your tracked apps', minutes: group.activeMs / MINUTE, date, partial };
  }
  return null;
}
