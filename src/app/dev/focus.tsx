import { useCallback, useEffect, useState } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';

import type { FocusMonitorLogEntry } from '../../../modules/brainrot-usage';
import { loadTrackedPackages } from '@/platform/tracked';
import { listInstalledApps, usageAvailability, usageNative } from '@/platform/usage';
import { Body, Button, Card, DevScreen, Mono, Pill, Row, formatDuration, formatTime } from '@/ui/dev';

/** Reminder copy from PRODUCT_SPEC §5.6 (time-specific lines need a real timer, so they wait for Phase 3). */
const MESSAGES = [
  'One check can become twenty minutes. Back to your focus block?',
  'You chose this time for yourself. Keep going.',
  'Your brain is recovering. Give it a little more space.',
];

type NotificationState = 'granted' | 'denied' | 'not needed' | 'unknown';

async function notificationState(): Promise<NotificationState> {
  if (Platform.OS !== 'android') return 'not needed';
  if (Number(Platform.Version) < 33) return 'not needed';
  return (await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS)) ? 'granted' : 'denied';
}

const median = (values: number[]) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

type MonitorSnapshot = {
  notifications: NotificationState;
  batteryExempt: boolean;
  running: boolean;
  log: FocusMonitorLogEntry[];
};

async function readSnapshot(): Promise<MonitorSnapshot | null> {
  if (!usageNative) return null;
  return {
    notifications: await notificationState(),
    batteryExempt: usageNative.isIgnoringBatteryOptimizations(),
    running: usageNative.isFocusMonitorRunning(),
    log: await usageNative.getFocusMonitorLog(),
  };
}

async function readTracked(): Promise<string[]> {
  const installed = await listInstalledApps();
  return loadTrackedPackages(installed.map((a) => a.packageName));
}

export default function FocusMonitor() {
  const [snapshot, setSnapshot] = useState<MonitorSnapshot | null>(null);
  const [tracked, setTracked] = useState<string[]>([]);
  const [minutes, setMinutes] = useState(25);
  const [pollMs, setPollMs] = useState(5000);
  const [cooldownMinutes, setCooldownMinutes] = useState(5);

  const refresh = useCallback(() => {
    void readSnapshot().then(setSnapshot);
  }, []);

  useEffect(() => {
    void readSnapshot().then(setSnapshot);
    void readTracked().then(setTracked);
    const timer = setInterval(() => void readSnapshot().then(setSnapshot), 3000);
    const sub = usageNative?.addListener('onFocusInterruption', () => void readSnapshot().then(setSnapshot));
    return () => {
      clearInterval(timer);
      sub?.remove();
    };
  }, []);

  const notifications = snapshot?.notifications ?? 'unknown';
  const batteryExempt = snapshot?.batteryExempt ?? false;
  const running = snapshot?.running ?? false;
  const log = snapshot?.log ?? [];

  const native = usageNative;
  if (!native) {
    return (
      <DevScreen>
        <Card title="Not available here">
          <Body>The focus monitor needs the Android development build. iPhone focus sessions are timer-based.</Body>
        </Card>
      </DevScreen>
    );
  }

  const start = () => {
    const now = Date.now();
    native.startFocusMonitor({
      sessionId: `spike-${now}`,
      packages: tracked,
      windows: [now, now + minutes * 60_000],
      untilMs: now + minutes * 60_000,
      cooldownMs: cooldownMinutes * 60_000,
      pollMs,
      remind: true,
      messages: MESSAGES,
      blockDoneText: 'Block complete (spike).',
      breakOverText: "Break's over (spike).",
      sessionDoneText: 'Session complete (spike).',
    });
    setTimeout(() => refresh(), 800);
  };

  const reminders = log.filter(
    (e) => (e.kind === 'reminder' || e.kind === 'reminder_blocked') && e.eventAt && e.detectedAt,
  );
  const delays = reminders.map((e) => (e.detectedAt ?? 0) - (e.eventAt ?? 0));

  return (
    <DevScreen>
      <Card title="Before you start">
        <Row>
          <Pill label={`Notifications: ${notifications}`} tone={notifications === 'denied' ? 'warn' : 'good'} />
          {notifications === 'denied' && (
            <Button
              label="Allow"
              tone="plain"
              onPress={async () => {
                await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
                refresh();
              }}
            />
          )}
        </Row>
        <Row>
          <Pill
            label={batteryExempt ? 'Battery: unrestricted' : 'Battery: optimized'}
            tone={batteryExempt ? 'good' : 'warn'}
          />
          {!batteryExempt && (
            <Button label="Exempt" tone="plain" onPress={() => native.requestIgnoreBatteryOptimizations()} />
          )}
        </Row>
        <Pill
          label={usageAvailability() === 'granted' ? 'Usage access granted' : 'Usage access missing'}
          tone={usageAvailability() === 'granted' ? 'good' : 'warn'}
        />
        <Body dim>Tracked apps ({tracked.length}) come from the Usage signals screen.</Body>
      </Card>

      <Card title="Session">
        <Row>
          {[5, 25].map((m) => (
            <Button
              key={m}
              label={`${m} min`}
              tone={m === minutes ? 'primary' : 'plain'}
              onPress={() => setMinutes(m)}
            />
          ))}
        </Row>
        <Row>
          {[2000, 5000, 10000].map((ms) => (
            <Button
              key={ms}
              label={`Poll ${ms / 1000}s`}
              tone={ms === pollMs ? 'primary' : 'plain'}
              onPress={() => setPollMs(ms)}
            />
          ))}
        </Row>
        <Row>
          {[1, 5].map((m) => (
            <Button
              key={m}
              label={`Cooldown ${m} min`}
              tone={m === cooldownMinutes ? 'primary' : 'plain'}
              onPress={() => setCooldownMinutes(m)}
            />
          ))}
        </Row>
        <Row>
          <Pill label={running ? 'Running' : 'Stopped'} tone={running ? 'good' : 'dim'} />
          <Button label="Start" onPress={start} disabled={running || tracked.length === 0} />
          <Button
            label="Stop"
            tone="plain"
            onPress={() => {
              native.stopFocusMonitor();
              setTimeout(() => refresh(), 500);
            }}
            disabled={!running}
          />
        </Row>
        <Body dim>
          Start, open a tracked app, and note when the reminder appears. Delay = detection time − app open time.
        </Body>
      </Card>

      <Card title="Reminder delay">
        <Body>
          {reminders.length
            ? `${reminders.length} reminders · median ${formatDuration(median(delays))} · max ${formatDuration(Math.max(...delays))}`
            : 'No reminders yet.'}
        </Body>
      </Card>

      <Card title="Log (newest first)">
        <Button
          label="Clear log"
          tone="plain"
          onPress={() => {
            native.clearFocusMonitorLog();
            refresh();
          }}
        />
        {[...log]
          .reverse()
          .slice(0, 60)
          .map((e, i) => (
            <Mono key={`${e.at}-${i}`}>
              {formatTime(e.at)} {e.kind.padEnd(16)}
              {e.packageName ? ` ${e.packageName}` : ''}
              {e.eventAt && e.detectedAt ? ` +${formatDuration(e.detectedAt - e.eventAt)}` : ''}
              {e.battery !== undefined ? ` battery ${e.battery}%` : ''}
              {e.message ? ` ${e.message}` : ''}
            </Mono>
          ))}
      </Card>
    </DevScreen>
  );
}
