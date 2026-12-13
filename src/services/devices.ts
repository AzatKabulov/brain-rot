/** Which device's observations drive the brain, and what this install calls itself. */
import { getDevice, listDevices } from '../data/repos/sync';
import type { Db } from '../data/db';
import type { Deps, DeviceInfo } from './types';

export function ownDevice(deps: Pick<Deps, 'device' | 'source'>): DeviceInfo {
  if (deps.device) return deps.device;
  return deps.source.access() === 'unavailable'
    ? { platform: 'ios', name: 'iPhone' }
    : { platform: 'android', name: 'Android phone' };
}

export type UsageDevice = {
  id: string;
  /** True when the observations come from another phone (the iPhone reads the Android phone's). */
  remote: boolean;
  name: string | null;
};

/**
 * The device whose observations feed the brain: this one when it can observe other apps (Android), otherwise the
 * account's Android phone that reported most recently. Null on a phone with no linked Android phone.
 */
export async function usageDevice(deps: Pick<Deps, 'db' | 'deviceId' | 'source'>): Promise<UsageDevice | null> {
  if (deps.source.access() !== 'unavailable') {
    return { id: deps.deviceId, remote: false, name: (await getDevice(deps.db, deps.deviceId))?.name ?? null };
  }
  const observers = (await listDevices(deps.db))
    .filter((d) => d.id !== deps.deviceId && d.coveredUntil !== null)
    .sort((a, b) => (b.coveredUntil as number) - (a.coveredUntil as number));
  const best = observers[0];
  return best ? { id: best.id, remote: true, name: best.name } : null;
}

/** A friendly name for a device id, for "Focus running on your Android phone". */
export async function deviceName(db: Db, id: string): Promise<string> {
  const device = await getDevice(db, id);
  if (device?.name) return device.name;
  return device?.platform === 'ios' ? 'iPhone' : device?.platform === 'android' ? 'Android phone' : 'another device';
}
