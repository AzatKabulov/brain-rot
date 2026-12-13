import type { BrainState } from '../../domain/condition/curve';
import { itemById } from '../../domain/rewards/catalog';
import type { BrainMode, Cosmetics } from './types';

const LIVE: Record<BrainState, string> = {
  thriving: 'Your brain is thriving: bright-eyed, smiling, and cheering.',
  calm: 'Your brain is calm: relaxed and content.',
  tired: 'Your brain is tired: heavy eyelids, a sweat drop, and a small cloud of fog.',
  frazzled: 'Your brain is frazzled: worn out, under a growing fog cloud.',
  exhausted: 'Your brain is exhausted: eyes closed, resting under a rain cloud. It can recover.',
};

/** What the brain wears, in a sentence (empty when it wears nothing). */
export function describeCosmetics(cosmetics: Cosmetics = {}): string {
  const name = (id: string | null | undefined) => (id ? itemById(id)?.name.toLowerCase() : undefined);
  const parts = [
    name(cosmetics.hat) && `wearing the ${name(cosmetics.hat)}`,
    name(cosmetics.tint) && `colored ${name(cosmetics.tint)}`,
    name(cosmetics.room) && `standing in the ${name(cosmetics.room)}`,
  ].filter(Boolean);
  return parts.length > 0 ? `It is ${parts.join(', ')}.` : '';
}

/** The text alternative for the brain drawing; color and motion are never the only signal. */
export function describeBrain(state: BrainState, mode: BrainMode = 'live', cosmetics?: Cosmetics): string {
  const worn = describeCosmetics(cosmetics);
  const add = (text: string) => (worn ? `${text} ${worn}` : text);
  if (mode === 'paused') return add('Your brain is paused. Usage tracking is off, so nothing is changing.');
  if (mode === 'stale') return add(`${LIVE[state]} The data behind it is out of date.`);
  if (mode === 'gathering') return add('Your brain is curious. It is still gathering a few days of data.');
  return add(LIVE[state]);
}
