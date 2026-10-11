import { useCallback, useEffect, useState } from 'react';
import { Platform } from 'react-native';

import {
  clearHeartbeats,
  readHeartbeats,
  reconcileTaskStatus,
  recordHeartbeat,
  registerReconcileTask,
  triggerReconcileForTesting,
  unregisterReconcileTask,
  type Heartbeat,
} from '@/platform/background';
import { Body, Button, Card, DevScreen, Mono, Pill, Row, formatDuration, formatTime } from '@/ui/dev';

type JobSnapshot = { status: { registered: boolean; status: string }; beats: Heartbeat[] };

async function readJob(): Promise<JobSnapshot> {
  const [status, beats] = await Promise.all([reconcileTaskStatus(), readHeartbeats()]);
  return { status, beats };
}

export default function BackgroundJob() {
  const [job, setJob] = useState<JobSnapshot | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const refresh = useCallback(() => {
    void readJob().then(setJob);
  }, []);

  useEffect(() => {
    void readJob().then(setJob);
  }, []);

  const status = job?.status ?? null;
  const beats = job?.beats ?? [];

  if (Platform.OS !== 'android') {
    return (
      <DevScreen>
        <Card title="Android only">
          <Body>Background reconciliation runs on the Android phone, which owns the usage data.</Body>
        </Card>
      </DevScreen>
    );
  }

  const background = beats.filter((b) => b.source === 'background');
  const gaps = background
    .slice(1)
    .map((b, i) => b.at - background[i].at)
    .sort((a, b) => a - b);
  const run = async (action: () => Promise<unknown>, done: string) => {
    try {
      await action();
      setMessage(done);
    } catch (e) {
      setMessage(String(e));
    }
    refresh();
  };

  return (
    <DevScreen>
      <Card title="Reconciliation job">
        <Row>
          <Pill
            label={status?.registered ? 'Registered' : 'Not registered'}
            tone={status?.registered ? 'good' : 'warn'}
          />
          <Pill
            label={`Background tasks ${status?.status ?? '…'}`}
            tone={status?.status === 'available' ? 'good' : 'warn'}
          />
        </Row>
        <Row>
          <Button label="Register (15 min)" onPress={() => run(registerReconcileTask, 'Registered')} />
          <Button label="Unregister" tone="plain" onPress={() => run(unregisterReconcileTask, 'Unregistered')} />
        </Row>
        <Row>
          <Button label="Run now (dev)" tone="plain" onPress={() => run(triggerReconcileForTesting, 'Triggered')} />
          <Button
            label="Manual heartbeat"
            tone="plain"
            onPress={() => run(() => recordHeartbeat('manual'), 'Recorded')}
          />
          <Button label="Clear" tone="plain" onPress={() => run(clearHeartbeats, 'Cleared')} />
        </Row>
        {message && <Body dim>{message}</Body>}
        <Body dim>
          Register, put the app in the background, and leave the phone alone. Android decides when to run the job (at
          least 15 min apart; needs some battery and a network connection). Check back after a day.
        </Body>
      </Card>

      <Card title="Measured cadence">
        <Body>
          {gaps.length
            ? `${background.length} runs · median gap ${formatDuration(gaps[Math.floor(gaps.length / 2)])} · longest ${formatDuration(gaps[gaps.length - 1])}`
            : `${background.length} background runs so far.`}
        </Body>
      </Card>

      <Card title="Heartbeats (newest first)">
        {[...beats]
          .reverse()
          .slice(0, 80)
          .map((b, i, list) => {
            const previous = list[i + 1];
            return (
              <Mono key={`${b.at}-${i}`}>
                {formatTime(b.at)} {b.source.padEnd(10)} {b.access}
                {b.eventsLast30Min !== undefined ? ` · ${b.eventsLast30Min} ev` : ''}
                {previous ? ` · +${formatDuration(b.at - previous.at)}` : ''}
                {b.error ? ` · ${b.error}` : ''}
              </Mono>
            );
          })}
      </Card>
    </DevScreen>
  );
}
