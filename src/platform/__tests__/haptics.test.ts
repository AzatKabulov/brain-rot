/** Haptics never break anything: missing module, a refusing module, and the user's switch are all handled. */
describe('haptics', () => {
  const load = (factory: () => unknown) => {
    jest.resetModules();
    jest.doMock('expo-haptics', factory as () => object, { virtual: false });
    return require('../haptics') as typeof import('../haptics');
  };

  afterEach(() => {
    jest.dontMock('expo-haptics');
  });

  test('fires the right feedback for each kind', () => {
    const impactAsync = jest.fn().mockResolvedValue(undefined);
    const notificationAsync = jest.fn().mockResolvedValue(undefined);
    const selectionAsync = jest.fn().mockResolvedValue(undefined);
    const { haptic } = load(() => ({
      impactAsync,
      notificationAsync,
      selectionAsync,
      ImpactFeedbackStyle: { Light: 'light' },
      NotificationFeedbackType: { Success: 'success', Warning: 'warning' },
    }));
    haptic('tap');
    haptic('select');
    haptic('success');
    haptic('warning');
    expect(impactAsync).toHaveBeenCalledWith('light');
    expect(selectionAsync).toHaveBeenCalledTimes(1);
    expect(notificationAsync).toHaveBeenNthCalledWith(1, 'success');
    expect(notificationAsync).toHaveBeenNthCalledWith(2, 'warning');
  });

  test('does nothing when the user turned vibrations off, and again after turning them back on', () => {
    const selectionAsync = jest.fn().mockResolvedValue(undefined);
    const { haptic, configureHaptics } = load(() => ({
      selectionAsync,
      impactAsync: jest.fn(),
      notificationAsync: jest.fn(),
      ImpactFeedbackStyle: {},
      NotificationFeedbackType: {},
    }));
    configureHaptics(false);
    haptic('select');
    expect(selectionAsync).not.toHaveBeenCalled();
    configureHaptics(true);
    haptic('select');
    expect(selectionAsync).toHaveBeenCalledTimes(1);
  });

  test('a build without the native module simply stays quiet', () => {
    const { haptic } = load(() => {
      throw new Error("Cannot find native module 'ExpoHaptics'");
    });
    expect(() => haptic('success')).not.toThrow();
    expect(() => haptic('tap')).not.toThrow();
  });

  test('a module that throws or rejects does not break the caller', () => {
    const { haptic } = load(() => ({
      selectionAsync: () => {
        throw new Error('no motor');
      },
      impactAsync: () => Promise.reject(new Error('refused')),
      notificationAsync: jest.fn(),
      ImpactFeedbackStyle: { Light: 'light' },
      NotificationFeedbackType: {},
    }));
    expect(() => haptic('select')).not.toThrow();
    expect(() => haptic('tap')).not.toThrow();
  });
});
