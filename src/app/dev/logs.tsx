import { useCallback, useEffect, useMemo, useState } from 'react';
import { Share, View } from 'react-native';

import { getDb } from '@/data/expoDb';
import { readLog, type LogEntry } from '@/data/repos/basics';
import { filterLogs, formatLogLine, formatLogsForExport, type LogFilter } from '@/lib/logFormat';
import { Body, Button, Card, DevScreen, Mono, Pill, Row } from '@/ui/dev';

const FILTERS: { id: LogFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'info', label: 'Info' },
  { id: 'warn', label: 'Warn' },
  { id: 'error', label: 'Error' },
];

const LEVEL_TONE = {
  info: 'dim',
  warn: 'warn',
  error: 'bad',
} as const;

/** Viewer and exporter for the local 2,000-entry SQLite ring buffer (never uploaded). */
export default function LocalLogs() {
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const [filter, setFilter] = useState<LogFilter>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [refreshTick, setRefreshTick] = useState(0);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    setRefreshTick((n) => n + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const db = await getDb();
        const rows = await readLog(db, 2000);
        if (!cancelled) {
          setEntries(rows);
          setError(null);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshTick]);

  const shown = useMemo(() => filterLogs(entries, filter), [entries, filter]);

  const exportLogs = async () => {
    await Share.share({
      title: 'Brainrot local diagnostic log',
      message: formatLogsForExport(shown, Date.now()),
    });
  };

  return (
    <DevScreen>
      <Card title="Local diagnostic log">
        <Body>
          The newest 2,000 entries stored in SQLite on this device. This log is never uploaded and never records
          messages, feed content, or browsing history.
        </Body>
        <Row>
          <Pill label={`${entries.length} stored`} tone="dim" />
          <Pill label={`${shown.length} shown`} tone="good" />
        </Row>
        <Row>
          <Button label="Refresh" onPress={() => void load()} disabled={loading} />
          <Button
            label="Export JSON"
            tone="plain"
            onPress={() => void exportLogs()}
            disabled={loading || shown.length === 0}
          />
        </Row>
      </Card>

      <Card title="Filter">
        <Row>
          {FILTERS.map((f) => (
            <Button
              key={f.id}
              label={f.label}
              tone={filter === f.id ? 'primary' : 'plain'}
              onPress={() => setFilter(f.id)}
            />
          ))}
        </Row>
      </Card>

      {error ? (
        <Card title="Could not read log">
          <Body>{error}</Body>
        </Card>
      ) : null}

      <Card title={`Entries (${shown.length})`}>
        {loading ? (
          <Body>Loading…</Body>
        ) : shown.length === 0 ? (
          <Body>No log entries match this filter yet.</Body>
        ) : (
          <View style={{ gap: 10 }}>
            {shown.slice(0, 200).map((entry) => (
              <View key={entry.id} style={{ gap: 4 }}>
                <Row>
                  <Pill label={entry.level} tone={LEVEL_TONE[entry.level]} />
                  <Pill label={entry.area} tone="dim" />
                </Row>
                <Mono>{formatLogLine(entry)}</Mono>
              </View>
            ))}
            {shown.length > 200 ? (
              <Body>Showing the newest 200 entries on screen. Use Export JSON to inspect all {shown.length}.</Body>
            ) : null}
          </View>
        )}
      </Card>
    </DevScreen>
  );
}
