/**
 * Small vibrations for the few moments that earn one: a block finished, coins arrived, something was bought. Never
 * the only signal (every one of these also shows text), and off when the user turns "Gentle vibrations" off.
 *
 * `expo-haptics` is a native module. An Android build made before it was added does not contain it, and Expo Go on the
 * iPhone does, so it is loaded lazily inside a try: when it is missing, every call quietly does nothing.
 */
export type Haptic = 'select' | 'tap' | 'success' | 'warning';

type HapticsModule = typeof import('expo-haptics');

let module: HapticsModule | null | undefined;
let enabled = true;

function native(): HapticsModule | null {
  if (module === undefined) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      module = require('expo-haptics') as HapticsModule;
    } catch {
      module = null;
    }
  }
  return module;
}

/** Follows the user's setting. Called whenever the preferences are read. */
export function configureHaptics(on: boolean): void {
  enabled = on;
}

/** Fire and forget: a failed vibration must never break the screen that asked for it. */
export function haptic(kind: Haptic): void {
  if (!enabled) return;
  const h = native();
  if (!h) return;
  try {
    const run =
      kind === 'select'
        ? h.selectionAsync()
        : kind === 'tap'
          ? h.impactAsync(h.ImpactFeedbackStyle.Light)
          : h.notificationAsync(kind === 'success' ? h.NotificationFeedbackType.Success : h.NotificationFeedbackType.Warning);
    void Promise.resolve(run).catch(() => undefined);
  } catch {
    // no vibration motor, or the module refused: nothing to do
  }
}

/** Test hook: forget what was loaded. */
export function resetHapticsForTests(): void {
  module = undefined;
  enabled = true;
}
