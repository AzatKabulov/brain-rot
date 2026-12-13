/**
 * A stand-in for the Skia brain in unit tests: a View with what a screen reader would be given. Use it with
 * `jest.mock('<path>/ui/brain/Brain', () => require('<path>/ui/__tests__/brainMock'))`.
 */
import { View } from 'react-native';

import { stateFor } from '../../domain/condition/curve';
import { describeBrain } from '../brain/describe';
import type { BrainMode, Cosmetics } from '../brain/types';

export function Brain(props: { condition: number; mode?: BrainMode; cosmetics?: Cosmetics }) {
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={describeBrain(stateFor(props.condition), props.mode, props.cosmetics)}
    />
  );
}
