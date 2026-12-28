import { useEffect, useMemo, useState } from 'react';
import { AppState, Share, StyleSheet, Switch, Text, View } from 'react-native';

import type { InstalledApp } from '../../../modules/brainrot-usage';
import { normalizeUsage, type ObservationKind, type RawUsageEvent } from '@/domain/usage/normalize';
import { saveTrackedPackages, loadTrackedPackages } from '@/platform/tracked';
import {
  listInstalledApps,
  openUsageAccessSettings,
  queryUsageEvents,
  usageAvailability,
  usageNative,
} from '@/platform/usage';
import { Body, Button, Card, DevScreen, Mono, Pill, Row, devColors, formatDuration, formatTime } from '@/ui/dev';

/** Hours. The 72 h and 7-day windows measure how long Android keeps event history. */
const WINDOWS = [1, 6, 24, 72, 168] as const;
/** Events before the window establish the screen and foreground state at its start. */
const LOOKBACK_MS = 3 * 60 * 60 * 1000;
const KIND_LABELS: Record<ObservationKind, string> = {
  use: 'Tracked use',
  untracked: 'Untracked use',
  rest: 'Screen off (rest)',
  gap: 'Gap (unknown)',
};

export default function UsageSignals() {
  const [access, setAccess] = useState(usageAvailability());
  const [apps, setApps] = useState<InstalledApp[]>([]);
  const [tracked, setTracked] = useState<string[]>([]);
  const [showPicker, setShowPicker] = useState(false);
  const [hours, setHours] = useState<(typeof WINDOWS)[number]>(1);
  const [capture, setCapture] = useState<{ events: RawUsageEvent[]; from: number; to: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') setAccess(usageAvailability());
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const installed = await listInstalledApps();
      const saved = await loadTrackedPackages(installed.map((a) => a.packageName));
      if (!cancelled) {
        setApps(installed);
        setTracked(saved);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const labels = useMemo(() => new Map(apps.map((a) => [a.packageName, a.label])), [apps]);
  const label = (pkg: string) => labels.get(pkg) ?? pkg;

  const result = useMemo(() => {
    if (!capture) return null;
    return normalizeUsage(capture.events, { from: capture.from, to: capture.to, tracked: new Set(tracked) });
  }, [capture, tracked]);

  const load = async () => {
    setError(null);
    try {
      const to = Date.now();
      const from = to - hours * 60 * 60 * 1000;
      setCapture({ events: await queryUsageEvents(from - LOOKBACK_MS, to), from, to });
    } catch (e) {
      setError(String(e));
    }
  };

  const toggle = (pkg: string, on: boolean) => {
    const next = on ? [...tracked, pkg] : tracked.filter((p) => p !== pkg);
    setTracked(next);
    void saveTrackedPackages(next);
  };

  const shareRaw = async () => {
    if (!capture) return;
    const device = usageNative?.getDeviceInfo();
    await Share.share({ message: JSON.stringify({ device, tracked, ...capture }) });
  };

  if (access === 'unavailable') {
    return (
      <DevScreen>
        <Card title="Tracking unavailable on this device">
          <Body>
            This build has no usage module. On the iPhone that is expected: sign in with the same account to view synced
            Android data. On Android, install the development build (npm run android) instead of Expo Go.
          </Body>
        </Card>
      </DevScreen>
    );
  }

  const typeCounts = capture
    ? Object.entries(
        capture.events.reduce<Record<string, number>>((acc, e) => {
          acc[e.type] = (acc[e.type] ?? 0) + 1;
          return acc;
        }, {}),
      ).sort((a, b) => b[1] - a[1])
    : [];

  return (
    <DevScreen>
      <Card title="Usage access">
        <Row>
          <Pill
            label={access === 'granted' ? 'Granted' : 'Not granted'}
            tone={access === 'granted' ? 'good' : 'warn'}
          />
          <Button label="Open settings" tone="plain" onPress={openUsageAccessSettings} />
        </Row>
        {access !== 'granted' && (
          <Body dim>Find Brainrot in the list, allow usage access, then come back. The status updates on return.</Body>
        )}
      </Card>

      <Card title={`Tracked apps (${tracked.length})`}>
        <Body dim>
          {tracked.length ? tracked.map(label).join(', ') : 'None yet. Pick at least one app you can test with.'}
        </Body>
        <Button
          label={showPicker ? 'Hide apps' : `Choose from ${apps.length} installed apps`}
          tone="plain"
          onPress={() => setShowPicker(!showPicker)}
        />
        {showPicker &&
          apps.map((app) => (
            <View key={app.packageName} style={styles.appRow}>
              <View style={styles.appText}>
                <Text style={styles.appLabel}>{app.label}</Text>
                <Text style={styles.appPackage}>{app.packageName}</Text>
              </View>
              <Switch value={tracked.includes(app.packageName)} onValueChange={(on) => toggle(app.packageName, on)} />
            </View>
          ))}
      </Card>

      <Card title="Window">
        <Row>
          {WINDOWS.map((h) => (
            <Button
              key={h}
              label={h >= 72 ? `${h / 24} days` : `${h} h`}
              tone={h === hours ? 'primary' : 'plain'}
              onPress={() => setHours(h)}
            />
          ))}
        </Row>
        <Row>
          <Button label="Load events" onPress={load} disabled={access !== 'granted'} />
          {capture && <Button label="Share raw JSON" tone="plain" onPress={shareRaw} />}
        </Row>
        {error && <Body>{error}</Body>}
      </Card>

      {result && capture && (
        <>
          <Card title="Time by observation">
            {(Object.keys(KIND_LABELS) as ObservationKind[]).map((kind) => (
              <Row key={kind}>
                <Text style={styles.metricLabel}>{KIND_LABELS[kind]}</Text>
                <Text style={styles.metricValue}>{formatDuration(result.totals[kind])}</Text>
              </Row>
            ))}
            <Body dim>
              {new Date(capture.from).toLocaleString()} – {formatTime(capture.to)} · {capture.events.length} events
              (incl. 3 h lookback)
              {capture.events.length
                ? ` · oldest event ${new Date(
                    capture.events.reduce((min, e) => Math.min(min, e.timestamp), Infinity),
                  ).toLocaleString()}`
                : ''}
            </Body>
          </Card>

          <Card title="Per tracked app">
            {Object.keys(result.perApp).length === 0 && <Body dim>No tracked use in this window.</Body>}
            {Object.entries(result.perApp).map(([pkg, app]) => (
              <Row key={pkg}>
                <Text style={styles.metricLabel}>{label(pkg)}</Text>
                <Text style={styles.metricValue}>
                  {formatDuration(app.activeMs)} · {app.visits} visits · {app.openings} openings
                </Text>
              </Row>
            ))}
          </Card>

          <Card title="Visits (newest first)">
            {result.visits
              .slice(-40)
              .reverse()
              .map((visit) => (
                <Mono key={`${visit.packageName}-${visit.start}`}>
                  {formatTime(visit.start)} {visit.isOpening ? '● opening' : '○ quick  '}{' '}
                  {formatDuration(visit.activeMs).padStart(7)} {label(visit.packageName)}
                  {visit.start <= capture.from ? ' (started earlier)' : ''}
                </Mono>
              ))}
          </Card>

          <Card title="Raw event types">
            {typeCounts.map(([type, count]) => (
              <Mono key={type}>
                {String(count).padStart(5)} {type}
              </Mono>
            ))}
          </Card>
        </>
      )}
    </DevScreen>
  );
}

const styles = StyleSheet.create({
  appRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  appText: { flex: 1 },
  appLabel: { fontSize: 14, color: devColors.ink },
  appPackage: { fontSize: 11, color: devColors.dim },
  metricLabel: { flex: 1, fontSize: 14, color: devColors.ink },
  metricValue: { fontSize: 14, fontWeight: '700', color: devColors.ink },
});
