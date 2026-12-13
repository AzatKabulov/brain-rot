/** A real SQLite database in Node (built-in `node:sqlite`), adapted to the app's `Db` interface for tests. */
import type { Db, SqlValue } from '../db';
import { migrate } from '../migrations';

type NodeStatement = {
  run(...p: SqlValue[]): { changes: number | bigint };
  all(...p: SqlValue[]): unknown[];
  get(...p: SqlValue[]): unknown;
};
type NodeDatabase = { exec(sql: string): void; prepare(sql: string): NodeStatement; close(): void };

class NodeDb implements Db {
  private depth = 0;
  private closed = false;

  constructor(private readonly database: NodeDatabase) {}

  async exec(sql: string): Promise<void> {
    this.database.exec(sql);
  }

  async run(sql: string, params: readonly SqlValue[] = []): Promise<{ changes: number }> {
    return { changes: Number(this.database.prepare(sql).run(...params).changes) };
  }

  async all<T>(sql: string, params: readonly SqlValue[] = []): Promise<T[]> {
    return this.database.prepare(sql).all(...params) as T[];
  }

  async get<T>(sql: string, params: readonly SqlValue[] = []): Promise<T | null> {
    return (this.database.prepare(sql).get(...params) as T | undefined) ?? null;
  }

  async transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
    if (this.depth > 0) return fn(this); // nested use inside a transaction shares it
    this.database.exec('BEGIN IMMEDIATE');
    this.depth += 1;
    try {
      const result = await fn(this);
      this.database.exec('COMMIT');
      return result;
    } catch (error) {
      this.database.exec('ROLLBACK');
      throw error;
    } finally {
      this.depth -= 1;
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.database.close();
  }
}

export type TestDb = Db & { close(): void };

/** A fresh in-memory database, migrated to the latest schema (or to `schemaVersion`, to test an upgrade). */
export async function createTestDb(schemaVersion?: number): Promise<TestDb> {
  const { DatabaseSync } = require('node:sqlite') as { DatabaseSync: new (path: string) => NodeDatabase };
  const db = new NodeDb(new DatabaseSync(':memory:'));
  await migrate(db, schemaVersion);
  return db;
}
