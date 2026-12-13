/** Named fog/build-up combinations (minute-equivalents) for previews, from docs/CONDITION_MODEL.md §8. */
export const BRAIN_PRESETS: readonly { name: string; fog: number; buildup: number }[] = [
  { name: 'Fresh', fog: 0, buildup: 0 },
  { name: 'Light day', fog: 25, buildup: 18 },
  { name: 'Typical evening', fog: 41, buildup: 46 },
  { name: 'Tired', fog: 90, buildup: 80 },
  { name: 'Heavy evening', fog: 116, buildup: 93 },
  { name: 'Exhausted', fog: 256, buildup: 141 },
  { name: 'Rough week, fresh evening', fog: 0, buildup: 141 },
  { name: 'Good week, rough night', fog: 256, buildup: 10 },
];

/** The five condition bands, one representative moment each. */
export const BAND_EXAMPLES: readonly { name: string; fog: number; buildup: number }[] = [
  { name: 'Thriving', fog: 0, buildup: 0 },
  { name: 'Calm', fog: 38, buildup: 30 },
  { name: 'Tired', fog: 90, buildup: 80 },
  { name: 'Frazzled', fog: 150, buildup: 130 },
  { name: 'Exhausted', fog: 256, buildup: 150 },
];
