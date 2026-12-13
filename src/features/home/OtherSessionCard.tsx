import { lastPlannedEnd, phaseAt, type FocusSessionRecord } from '../../domain/focus/session';
import { formatClock } from '../../ui/format';
import { useNow } from '../../ui/hooks';
import { Card, Numeral, Pill, Small } from '../../ui/kit';

/** A focus session running on the account's other phone, read-only. Only one session runs at a time. */
export function OtherSessionCard({ session, deviceName }: { session: FocusSessionRecord; deviceName: string }) {
  const now = useNow(1000);
  if (now >= lastPlannedEnd(session)) return null;
  const phase = phaseAt(session, now);
  const remaining = phase.phase === 'done' ? 0 : phase.endsAt - now;
  const label = phase.phase === 'break' ? 'On a break' : 'Focusing';

  return (
    <Card style={{ alignItems: 'center', gap: 6 }}>
      <Pill label={`${label} on your ${deviceName}`} tone="accent" icon="focus" />
      <Numeral size={40} accessibilityLabel={`${formatClock(remaining)} remaining on your ${deviceName}`}>
        {formatClock(remaining)}
      </Numeral>
      <Small>
        Only one session runs at a time. Starting one here would be a separate session, and overlapping minutes count
        once.
      </Small>
    </Card>
  );
}
