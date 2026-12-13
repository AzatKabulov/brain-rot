import { PermissionsAndroid, Platform } from 'react-native';

/** Android 13+ asks before an app may post notifications; earlier versions and other platforms need no prompt here. */
const needsPrompt = Platform.OS === 'android' && Number(Platform.Version) >= 33;

export async function notificationsAllowed(): Promise<boolean> {
  if (!needsPrompt) return true;
  return PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
}

export async function requestNotifications(): Promise<boolean> {
  if (!needsPrompt) return true;
  const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
  return result === PermissionsAndroid.RESULTS.GRANTED;
}
