import { showDevTools } from '../env';

describe('showDevTools', () => {
  test('enabled in development builds on Android and iOS', () => {
    expect(showDevTools({ dev: true, os: 'android' })).toBe(true);
    expect(showDevTools({ dev: true, os: 'ios' })).toBe(true);
  });

  test('hidden in release builds on Android and iOS unless explicitly opted in', () => {
    expect(showDevTools({ dev: false, os: 'android' })).toBe(false);
    expect(showDevTools({ dev: false, os: 'ios' })).toBe(false);
    expect(showDevTools({ dev: false, os: 'android', flag: '0' })).toBe(false);
    expect(showDevTools({ dev: false, os: 'android', flag: '1' })).toBe(true);
  });

  test('always enabled on the web design preview surface', () => {
    expect(showDevTools({ dev: false, os: 'web' })).toBe(true);
  });
});
