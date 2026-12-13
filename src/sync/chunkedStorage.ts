/**
 * Stores a session in chunks over any small key-value backend. A session is a few kilobytes, more than one
 * secure-store entry should hold. Kept free of native imports so it can be tested anywhere.
 */
const CHUNK = 1800;

/** Secure-store keys allow letters, digits, `.`, `-`, and `_`. */
const safe = (key: string) => key.replace(/[^A-Za-z0-9._-]/g, '_');
const countKey = (key: string) => `${safe(key)}.n`;
const chunkKey = (key: string, i: number) => `${safe(key)}.${i}`;

export type KeyValueStore = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};

export type Backend = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
};

/** Chunked storage over a small key-value backend. */
export function chunkedStorage(backend: Backend, chunkSize = CHUNK): KeyValueStore {
  const removeChunks = async (key: string) => {
    const count = Number(await backend.get(countKey(key)));
    if (Number.isFinite(count)) for (let i = 0; i < count; i++) await backend.delete(chunkKey(key, i));
    await backend.delete(countKey(key));
  };
  return {
    async getItem(key) {
      const countText = await backend.get(countKey(key));
      if (countText === null) return null;
      const parts: string[] = [];
      for (let i = 0; i < Number(countText); i++) {
        const part = await backend.get(chunkKey(key, i));
        if (part === null) return null; // an interrupted write: treat as signed out rather than use half a session
        parts.push(part);
      }
      return parts.join('');
    },
    async setItem(key, value) {
      await removeChunks(key);
      const parts = value.match(new RegExp(`[\\s\\S]{1,${chunkSize}}`, 'g')) ?? [''];
      for (let i = 0; i < parts.length; i++) await backend.set(chunkKey(key, i), parts[i]);
      await backend.set(countKey(key), String(parts.length)); // written last, so a partial write is never read
    },
    removeItem: removeChunks,
  };
}
