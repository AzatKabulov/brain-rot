import type { Db } from './db';

/** The browser design preview has no local database (expo-sqlite's web build needs a wasm file we do not ship). */
export function getDb(): Promise<Db> {
  return Promise.reject(new Error('The browser preview has no local database. Open the app on a phone.'));
}
