import { Platform } from 'react-native';

export type DevToolsEnv = {
  dev: boolean;
  os: string;
  flag?: string;
};

/**
 * Whether developer measurement and sample-data preview screens are available.
 * Enabled in development builds (`__DEV__`), on the web design preview, or when explicitly opted in via
 * `EXPO_PUBLIC_ENABLE_DEV_TOOLS=1`; disabled in release builds (PLAN.md §3).
 */
export function showDevTools(env?: DevToolsEnv): boolean {
  const actual: DevToolsEnv = env ?? {
    dev: typeof __DEV__ !== 'undefined' && __DEV__,
    os: Platform.OS,
    flag: process.env.EXPO_PUBLIC_ENABLE_DEV_TOOLS,
  };
  return actual.dev || actual.os === 'web' || actual.flag === '1';
}
