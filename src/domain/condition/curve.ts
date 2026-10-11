/** Load → condition → state (docs/CONDITION_MODEL.md §4.5). The full engine arrives in Phase 2. */

export const HALVING_LOAD = 150;

export type BrainState = 'thriving' | 'calm' | 'tired' | 'frazzled' | 'exhausted';

export const STATE_LABELS: Record<BrainState, string> = {
  thriving: 'Thriving',
  calm: 'Calm',
  tired: 'Tired',
  frazzled: 'Frazzled',
  exhausted: 'Exhausted',
};

export function conditionFromLoad(load: number, halvingLoad = HALVING_LOAD): number {
  return 100 * 0.5 ** (Math.max(load, 0) / halvingLoad);
}

export function stateFor(condition: number): BrainState {
  if (condition >= 80) return 'thriving';
  if (condition >= 60) return 'calm';
  if (condition >= 40) return 'tired';
  if (condition >= 20) return 'frazzled';
  return 'exhausted';
}
