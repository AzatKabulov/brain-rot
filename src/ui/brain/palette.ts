/** Colors for the brain. Fresh is warm peach-rose; build-up washes it toward dusty rose-grey. */
import { mixColor } from './geometry';

const FRESH = {
  bodyHi: '#FFE6D9',
  bodyMid: '#FFB9BC',
  bodyLo: '#F68CA2',
  groove: '#D9607E',
  edge: '#E8718D',
  limbHi: '#FFC6B4',
  limb: '#FF9D8A',
  limbLo: '#EC736B',
  blush: '#FF8CA6',
  mouthIn: '#8C3445',
  tongue: '#FF8FA0',
};

const WORN = {
  bodyHi: '#EDE0DB',
  bodyMid: '#D8B9BF',
  bodyLo: '#B795A5',
  groove: '#8F6B80',
  edge: '#A07D8E',
  limbHi: '#E6C8BF',
  limb: '#D5A8A1',
  limbLo: '#B88A8D',
  blush: '#D9A5B2',
  mouthIn: '#7A4A56',
  tongue: '#D9A0A8',
};

export const INK = '#4A2C2A';
export const SKY = '#9DDCFF';
export const SKY_EDGE: string = '#5FB9EA';
export const MINT = '#74DDB2';
export const SUN = '#FFD560';
export const LAVENDER = '#A9A4DA';
const GREY = '#A3A0B2';

export type Palette = typeof FRESH;

/** `worn` (0–1) follows build-up; `grey` (0–1) mutes everything for the paused and stale states. */
export function paletteFor(worn: number, grey = 0): Palette {
  const out = { ...FRESH };
  for (const key of Object.keys(FRESH) as (keyof Palette)[]) {
    out[key] = mixColor(mixColor(FRESH[key], WORN[key], worn), GREY, grey);
  }
  return out;
}
