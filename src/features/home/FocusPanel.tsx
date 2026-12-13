import { useEffect, useRef, useState } from 'react';
import { Alert, View } from 'react-native';

import { lastPlannedEnd, phaseAt, type FocusSessionRecord } from '../../domain/focus/session';
import { formatClock } from '../../ui/format';
import { useNow } from '../../ui/hooks';
import { Button, Card, Numeral, Pill, ProgressBar, Small } from '../../ui/kit';

/** The running focus session, shown in place of the start button. All numbers come from saved timestamps. */
export function FocusPanel({
  session,
  onEnd,
  onElapsed,
}: {
  session: FocusSessionRecord;
  onEnd: () => Promise<void>;
  onElapsed: () => void;
}) {
  const now = useNow(1000);
  const [ending, setEnding] = useState(false);
  const phase = phaseAt(session, now);
  const overdue = now >= lastPlannedEnd(session);
  const notified = useRef(false);

  useEffect(() => {
    if (overdue && !notified.current) {
      notified.current = true;
      onElapsed(); // the schedule ran out: let the app close and settle the session
    }
  }, [overdue, onElapsed]);

  const flexible = session.routine.kind === 'flexible';
  const confirmEnd = () =>
    Alert.alert(
      flexible ? 'Finish this block?' : 'End the session early?',
      flexible
        ? 'You will get coins for the minutes you stayed away from your tracked apps.'
        : 'You keep credit for the eligible minutes so far, once there are at least 10. Blocks you already finished keep their bonus; the unfinished one gets none.',
      [
        { text: 'Keep going', style: 'cancel' },
        {
          text: flexible ? 'Finish' : 'End session',
          style: 'destructive',
          onPress: () => {
            setEnding(true);
            onEnd().finally(() => setEnding(false));
          },
        },
      ],
    );

  let label = 'Wrapping up…';
  let remaining = 0;
  let progress = 1;
  if (phase.phase === 'work') {
    label = flexible ? 'Focus' : `Focus · block ${phase.block + 1} of ${phase.blocks}`;
    remaining = phase.endsAt - now;
    progress = (now - phase.blockStart) / (phase.endsAt - phase.blockStart);
  } else if (phase.phase === 'break') {
    label = phase.long ? 'Long break' : 'Break';
    remaining = phase.endsAt - now;
    const blockEnd = session.blocks[phase.block].plannedEnd;
    progress = (now - blockEnd) / (phase.endsAt - blockEnd);
  }
  const onBreak = phase.phase === 'break';

  return (
    <Card tone={onBreak ? 'good' : 'tint'} style={{ alignItems: 'center', gap: 8 }}>
      <Pill label={label} tone={onBreak ? 'good' : 'accent'} icon={onBreak ? 'leaf' : 'focus'} />
      <Numeral
        size={60}
        accessibilityLabel={`${formatClock(remaining)} remaining, ${label}`}
        style={{ includeFontPadding: false }}>
        {formatClock(remaining)}
      </Numeral>
      <View style={{ alignSelf: 'stretch' }}>
        <ProgressBar value={progress} label={onBreak ? 'Break progress' : 'Block progress'} />
      </View>
      {session.intention ? <Small style={{ textAlign: 'center' }}>“{session.intention}”</Small> : null}
      <Small style={{ textAlign: 'center' }}>
        {onBreak
          ? 'Put the phone down. Time away from tracked apps clears the fog.'
          : session.basis === 'observed'
            ? 'Your apps stay usable. If a tracked one opens, you get a gentle nudge.'
            : 'Timer only: this phone cannot see other apps.'}
      </Small>
      <Button
        label={flexible ? 'Finish block' : 'End session'}
        tone="ghost"
        onPress={confirmEnd}
        loading={ending}
        style={{ alignSelf: 'stretch' }}
      />
    </Card>
  );
}
