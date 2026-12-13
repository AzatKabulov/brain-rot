import type { AccountPort } from '../services/types';

/** The browser preview is a design surface only: no account, no network. */
export function createAccount(): AccountPort | null {
  return null;
}
