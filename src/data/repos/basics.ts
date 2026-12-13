/** Small key-value repositories: meta (device identity, flags), preferences, and the local log. */
import { newId } from '../../lib/id';
import type { Db } from '../db';

export async function getMeta(db: Db, key: string): Promise<string | null> {
  const row = await db.get<{ value: string }>('SELECT value FROM meta WHERE key = ?', [key]);
  return row?.value ?? null;
}

export async function setMeta(db: Db, key: string, value: string): Promise<void> {
  await db.run('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', [
    key,
    value,
  ]);
}

/** This install's stable identity, created on first use. */
export async function ensureDeviceId(db: Db): Promise<string> {
  const existing = await getMeta(db, 'device_id');
  if (existing) return existing;
  const id = newId('dev');
  await setMeta(db, 'device_id', id);
  return id;
}

export type Preferences = {
  /** What the user named the brain. */
  name: string;
  /** Setup finished. */
  onboarded: boolean;
  /** Focus reminders when a tracked app opens during a session. */
  reminders: boolean;
  /** `system` follows the phone's reduced-motion setting. */
  motion: 'system' | 'still';
  /** The user agreed to send their facts to the AI service to generate a plan (opt-in; off until they say so). */
  aiSharing: boolean;
  /** How demanding the suggestions in a plan are. */
  coachIntensity: 'gentle' | 'balanced' | 'challenging';
  /** Small vibrations for finished blocks, coins, and purchases. Stays on this phone: each phone decides for itself. */
  haptics: boolean;
};

export const DEFAULT_PREFERENCES: Preferences = {
  name: 'Brainy',
  onboarded: false,
  reminders: true,
  motion: 'system',
  aiSharing: false,
  coachIntensity: 'balanced',
  haptics: true,
};

export async function getPreferences(db: Db): Promise<Preferences> {
  const rows = await db.all<{ key: string; value_json: string }>('SELECT key, value_json FROM preference');
  const out: Record<string, unknown> = { ...DEFAULT_PREFERENCES };
  for (const row of rows) {
    if (row.key in DEFAULT_PREFERENCES) out[row.key] = JSON.parse(row.value_json);
  }
  return out as Preferences;
}

export async function setPreferences(db: Db, patch: Partial<Preferences>, now: number): Promise<void> {
  await db.transaction(async (tx) => {
    for (const [key, value] of Object.entries(patch)) {
      if (!(key in DEFAULT_PREFERENCES) || value === undefined) continue;
      await tx.run(
        'INSERT INTO preference (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at',
        [key, JSON.stringify(value), now],
      );
    }
  });
}

export type LogLevel = 'info' | 'warn' | 'error';
export type LogEntry = { id: number; at: number; level: LogLevel; area: string; message: string; data: unknown };

const LOG_LIMIT = 2000;

/** Appends to the on-device log (never uploaded), keeping the newest 2,000 entries. */
export async function writeLog(
  db: Db,
  now: number,
  level: LogLevel,
  area: string,
  message: string,
  data?: unknown,
): Promise<void> {
  await db.run('INSERT INTO log_entry (at, level, area, message, data_json) VALUES (?, ?, ?, ?, ?)', [
    now,
    level,
    area,
    message,
    data === undefined ? null : JSON.stringify(data),
  ]);
  await db.run('DELETE FROM log_entry WHERE id <= (SELECT MAX(id) FROM log_entry) - ?', [LOG_LIMIT]);
}

export async function readLog(db: Db, limit = 200): Promise<LogEntry[]> {
  const rows = await db.all<{
    id: number;
    at: number;
    level: LogLevel;
    area: string;
    message: string;
    data_json: string | null;
  }>('SELECT id, at, level, area, message, data_json FROM log_entry ORDER BY id DESC LIMIT ?', [limit]);
  return rows.map((r) => ({
    id: r.id,
    at: r.at,
    level: r.level,
    area: r.area,
    message: r.message,
    data: r.data_json ? JSON.parse(r.data_json) : null,
  }));
}
