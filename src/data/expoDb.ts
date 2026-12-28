import * as SQLite from 'expo-sqlite';

import type { Db, SqlValue } from './db';
import { migrate } from './migrations';

const DATABASE_NAME = 'brainrot.db';
const BACKUP_DATABASE_NAME = 'brainrot.pre-migration.db';

class ExpoDb implements Db {
  /** `nested` is true for the handle given to a transaction body: a transaction inside it simply joins it. */
  constructor(
    private readonly database: SQLite.SQLiteDatabase,
    private readonly nested = false,
  ) {}

  async exec(sql: string): Promise<void> {
    await this.database.execAsync(sql);
  }

  async run(sql: string, params: readonly SqlValue[] = []): Promise<{ changes: number }> {
    const result = await this.database.runAsync(sql, [...params]);
    return { changes: result.changes };
  }

  all<T>(sql: string, params: readonly SqlValue[] = []): Promise<T[]> {
    return this.database.getAllAsync<T>(sql, [...params]);
  }

  get<T>(sql: string, params: readonly SqlValue[] = []): Promise<T | null> {
    return this.database.getFirstAsync<T>(sql, [...params]);
  }

  async transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
    if (this.nested) return fn(this);
    let result: T | undefined;
    await this.database.withExclusiveTransactionAsync(async (txn) => {
      result = await fn(new ExpoDb(txn, true));
    });
    return result as T;
  }
}

async function copyDatabase(sourceDatabase: SQLite.SQLiteDatabase, destName: string): Promise<void> {
  const destDatabase = await SQLite.openDatabaseAsync(destName, { useNewConnection: true });
  try {
    await SQLite.backupDatabaseAsync({ sourceDatabase, destDatabase });
  } finally {
    await destDatabase.closeAsync();
  }
}

async function restoreDatabase(backupName: string, destDatabase: SQLite.SQLiteDatabase): Promise<void> {
  const sourceDatabase = await SQLite.openDatabaseAsync(backupName, { useNewConnection: true });
  try {
    await SQLite.backupDatabaseAsync({ sourceDatabase, destDatabase });
  } finally {
    await sourceDatabase.closeAsync();
  }
}

let opening: Promise<Db> | null = null;

/** The app's single database: opened once per JavaScript runtime (the UI and the background job each get one). */
export function getDb(): Promise<Db> {
  opening ??= (async () => {
    const database = await SQLite.openDatabaseAsync(DATABASE_NAME);
    await database.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    const db = new ExpoDb(database);
    let backedUp = false;
    await migrate(db, undefined, {
      onBeforeUpgrade: async () => {
        await copyDatabase(database, BACKUP_DATABASE_NAME);
        backedUp = true;
      },
      onUpgradeFailed: async () => {
        if (!backedUp) return;
        await restoreDatabase(BACKUP_DATABASE_NAME, database).catch(() => undefined);
      },
      onAfterUpgrade: async () => {
        if (!backedUp) return;
        await SQLite.deleteDatabaseAsync(BACKUP_DATABASE_NAME).catch(() => undefined);
      },
    });
    return db;
  })();
  return opening;
}
