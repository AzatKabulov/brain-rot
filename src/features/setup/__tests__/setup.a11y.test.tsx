import { fireEvent, render, screen } from '@testing-library/react-native';

import { auditControls, headings } from '../../../ui/__tests__/a11y';
import { SetupFlow } from '../SetupFlow';

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('../../../ui/brain/Brain', () => require('../../../ui/__tests__/brainMock'));
jest.mock('expo-router', () => ({ router: { replace: jest.fn() } }));
jest.mock('../../../platform/permissions', () => ({
  notificationsAllowed: jest.fn(async () => false),
  requestNotifications: jest.fn(async () => true),
}));
jest.mock('../../../platform/usage', () => ({
  openUsageAccessSettings: jest.fn(),
  usageAvailability: jest.fn(() => 'denied'),
  listInstalledApps: jest.fn(async () => [{ packageName: 'com.zhiliaoapp.musically', label: 'TikTok' }]),
}));
jest.mock('../../../state/app', () => {
  const state = { finishSetup: jest.fn(async () => undefined) };
  return { useApp: (select?: (s: typeof state) => unknown) => (select ? select(state) : state) };
});

describe('SetupFlow accessibility audit', () => {
  test('welcome and name steps pass control audit and expose step progress', async () => {
    await render(<SetupFlow />);
    expect(auditControls()).toEqual([]);
    expect(headings()).toContain('Meet your brain');
    expect(screen.getByRole('progressbar').props.accessibilityLabel).toMatch(/Step 1 of/);

    await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
    expect(auditControls()).toEqual([]);
    expect(screen.getByRole('progressbar').props.accessibilityLabel).toMatch(/Step 2 of/);
  });
});
