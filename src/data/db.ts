/** A small async database interface, so repositories and services run unchanged on expo-sqlite and in Node tests. */

export type SqlValue = string | number | null;

export interface Db {
  exec(sql: string): Promise<void>;
  run(sql: string, params?: readonly SqlValue[]): Promise<{ changes: number }>;
  all<T>(sql: string, params?: readonly SqlValue[]): Promise<T[]>;
  get<T>(sql: string, params?: readonly SqlValue[]): Promise<T | null>;
  /** Runs `fn` atomically: it commits when `fn` resolves and rolls back when it throws. Use the `tx` it is given. */
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
}
