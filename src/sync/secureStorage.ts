/** Keeps the sign-in session in the phone's secure store (iOS Keychain, Android Keystore). */
import * as SecureStore from 'expo-secure-store';

import { chunkedStorage, type Backend } from './chunkedStorage';

// Readable after the first unlock so the background job can still refresh the session.
const OPTIONS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };

const secureBackend: Backend = {
  get: (key) => SecureStore.getItemAsync(key, OPTIONS),
  set: (key, value) => SecureStore.setItemAsync(key, value, OPTIONS),
  delete: (key) => SecureStore.deleteItemAsync(key, OPTIONS),
};

export const secureStorage = chunkedStorage(secureBackend);
