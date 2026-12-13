import { fireEvent, render, screen } from '@testing-library/react-native';

import { COSMETIC_CATALOG } from '../../../domain/rewards/catalog';
import { auditControls, headings } from '../../../ui/__tests__/a11y';
import { ShopSheet } from '../ShopSheet';

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('../../../ui/brain/Brain', () => require('../../../ui/__tests__/brainMock'));

const mockBuy = jest.fn();
const mockWear = jest.fn();
jest.mock('../../../state/app', () => {
  const state = { buy: (...a: unknown[]) => mockBuy(...a), wear: (...a: unknown[]) => mockWear(...a) };
  return { useApp: (select?: (s: typeof state) => unknown) => (select ? select(state) : state) };
});
jest.mock('../../../platform/haptics', () => ({ haptic: jest.fn() }));

async function open(balance: number, owned: string[] = [], equipped: Record<string, string> = {}) {
  await render(<ShopSheet visible balance={balance} owned={owned} equipped={equipped} onClose={jest.fn()} />);
}

beforeEach(() => {
  mockBuy.mockReset();
  mockWear.mockReset();
});

describe('the shop', () => {
  test('every control has a spoken name and a target of at least 44 points', async () => {
    await open(100, ['hat-party'], { hat: 'hat-party' });
    expect(auditControls()).toEqual([]);
  });

  test('there is a heading per kind of thing, and one tile for every item', async () => {
    await open(100);
    expect(headings()).toEqual(expect.arrayContaining(['Shop', 'Hats', 'Colors', 'Rooms']));
    for (const item of COSMETIC_CATALOG) {
      expect(screen.getByRole('button', { name: new RegExp(`^${item.name},`) })).toBeTruthy();
    }
  });

  test('each tile says what it is and whether it is owned or worn, in words', async () => {
    await open(100, ['hat-party', 'tint-mint'], { hat: 'hat-party' });
    expect(screen.getByRole('button', { name: 'Party hat, Wearing. Tap to try it on.' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mint, Owned. Tap to try it on.' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Little crown, 150 coins. Tap to try it on.' })).toBeTruthy();
  });

  test('trying on an item shows it on the brain before anything is bought', async () => {
    await open(500);
    expect(screen.getByRole('image').props.accessibilityLabel).not.toMatch(/wearing/);
    await fireEvent.press(screen.getByRole('button', { name: /^Little crown,/ }));
    expect(screen.getByRole('image').props.accessibilityLabel).toMatch(/wearing the little crown/);
    expect(screen.getByText('Trying on: Little crown')).toBeTruthy();
    expect(mockBuy).not.toHaveBeenCalled();
    // choosing it again puts it back
    await fireEvent.press(screen.getByRole('button', { name: /^Little crown,/ }));
    expect(screen.getByRole('image').props.accessibilityLabel).not.toMatch(/wearing/);
  });

  test('trying on a color keeps the hat that is already on', async () => {
    await open(500, ['hat-party'], { hat: 'hat-party' });
    await fireEvent.press(screen.getByRole('button', { name: /^Lavender,/ }));
    expect(screen.getByRole('image').props.accessibilityLabel).toMatch(/party hat, colored lavender/);
  });

  test('buying needs the coins, says how many more, and is disabled until you have them', async () => {
    await open(100);
    await fireEvent.press(screen.getByRole('button', { name: /^Little crown,/ }));
    const buyButton = screen.getByRole('button', { name: 'Buy for 150 coins' });
    expect(buyButton).toBeDisabled();
    expect(screen.getByText(/You need 50 more coins/)).toBeTruthy();
  });

  test('buying wears the item straight away', async () => {
    mockBuy.mockResolvedValue({ ok: true, balance: 10 });
    mockWear.mockResolvedValue(true);
    await open(200);
    await fireEvent.press(screen.getByRole('button', { name: /^Cozy beanie,/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Buy for 60 coins' }));
    await screen.findByText('Cozy beanie is yours, and it is on.');
    expect(mockBuy).toHaveBeenCalledWith('hat-beanie');
    expect(mockWear).toHaveBeenCalledWith('hat', 'hat-beanie');
  });

  test('a refused purchase says why in words and wears nothing', async () => {
    mockBuy.mockResolvedValue({ ok: false, reason: 'not-enough-coins' });
    await open(200);
    await fireEvent.press(screen.getByRole('button', { name: /^Cozy beanie,/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Buy for 60 coins' }));
    await screen.findByText('Not enough coins yet.');
    expect(mockWear).not.toHaveBeenCalled();
  });

  test('an owned item can be worn', async () => {
    await open(0, ['hat-party']);
    await fireEvent.press(screen.getByRole('button', { name: /^Party hat,/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Wear it' }));
    expect(mockWear).toHaveBeenCalledWith('hat', 'hat-party');
  });

  test('a worn item can be taken off', async () => {
    await open(0, ['hat-party'], { hat: 'hat-party' });
    await fireEvent.press(screen.getByRole('button', { name: /^Party hat,/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Take it off' }));
    expect(mockWear).toHaveBeenLastCalledWith('hat', null);
  });
});
