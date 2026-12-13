import { fireEvent, render, screen } from '@testing-library/react-native';

import { Button, Chip, Icon, IconButton, Pill, ProgressBar, SwitchRow } from '../kit';

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

describe('the kit speaks and can be tapped', () => {
  test('a button is a named button and presses', async () => {
    const onPress = jest.fn();
    await render(<Button label="Start focus" onPress={onPress} />);
    const button = screen.getByRole('button', { name: 'Start focus' });
    await fireEvent.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  test('a disabled button reports it and does not press', async () => {
    const onPress = jest.fn();
    await render(<Button label="Buy" onPress={onPress} disabled />);
    const button = screen.getByRole('button', { name: 'Buy' });
    expect(button).toBeDisabled();
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  test('a chip says whether it is selected', async () => {
    await render(<Chip label="Balanced" selected onPress={() => undefined} />);
    expect(screen.getByRole('button', { name: 'Balanced' })).toBeSelected();
  });

  test('an icon-only button has the label it was given, and its icon is hidden from screen readers', async () => {
    await render(<IconButton icon="settings" label="Settings" onPress={() => undefined} />);
    expect(screen.getByRole('button', { name: 'Settings' })).toBeTruthy();
    await render(<Icon name="coins" />);
    expect(screen.queryByText('paid')).toBeNull(); // hidden from the accessibility tree
  });

  test('a progress bar exposes its value', async () => {
    await render(<ProgressBar value={0.4} label="Block progress" />);
    expect(screen.getByRole('progressbar', { name: 'Block progress' })).toHaveProp('accessibilityValue', {
      min: 0,
      max: 100,
      now: 40,
    });
  });

  test('a switch row names its switch', async () => {
    const onValueChange = jest.fn();
    await render(<SwitchRow label="Gentle vibrations" hint="A small buzz" value={false} onValueChange={onValueChange} />);
    expect(screen.getByLabelText('Gentle vibrations')).toBeTruthy();
  });

  test('a pill shows its words', async () => {
    await render(<Pill label="Paused" tone="warn" />);
    expect(screen.getByText('Paused')).toBeTruthy();
  });
});
