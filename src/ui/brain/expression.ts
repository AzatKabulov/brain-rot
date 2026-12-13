/**
 * The face, as numbers: how fog (0–1) changes the eyes, brows, mouth, and the little effects around
 * the head. Tune the look here. Every curve is piecewise-linear through readable knots.
 */
import { clamp, piecewise, smoothstep } from './geometry';
import type { BrainMode } from './types';

export type Expression = {
  /** Visible fraction of the eye (1 = wide open). */
  eyeOpen: number;
  /** 0–1: replace the eyes with closed ‿ arcs. */
  slit: number;
  /** Eye offset in px: positive x looks right, positive y looks down. */
  gaze: readonly [number, number];
  catchlight: number;
  /** Brow height in px (positive = lower), inner-end lift in px, and arch in px. */
  browY: number;
  browTilt: number;
  browArch: number;
  /** Extra lift for the right brow (the curious look). */
  browAsym: number;
  /** Big open smile weight, line-mouth curvature (px, negative = frown), mouth half-width, weary "o" weight. */
  mouthOpen: number;
  mouthCurve: number;
  mouthWidth: number;
  mouthWobble: number;
  mouthO: number;
  blush: number;
  bags: number;
  sweat1: number;
  sweat2: number;
  /** Fog cloud size and its rain. */
  cloud: number;
  rain: number;
  zzz: number;
  sparkles: number;
};

export function expressionFor(faceIn: number, mode: BrainMode = 'live'): Expression {
  const face = clamp(faceIn);
  const base: Expression = {
    eyeOpen: piecewise(face, [
      [0, 1],
      [0.12, 1],
      [0.3, 0.86],
      [0.5, 0.56],
      [0.7, 0.36],
      [0.85, 0.16],
      [1, 0.05],
    ]),
    slit: smoothstep(0.82, 0.94, face),
    gaze: [
      0,
      piecewise(face, [
        [0, 0],
        [0.5, 1],
        [1, 2.2],
      ]),
    ],
    catchlight: 1 - 0.7 * smoothstep(0.4, 0.8, face),
    browY: piecewise(face, [
      [0, -3],
      [0.3, -1],
      [0.55, 0],
      [0.8, 1],
      [1, 2],
    ]),
    browTilt: piecewise(face, [
      [0, -2],
      [0.3, 0],
      [0.5, 1.5],
      [0.7, 4.5],
      [0.9, 5],
      [1, 4],
    ]),
    browArch: piecewise(face, [
      [0, 4],
      [0.3, 2.2],
      [0.55, 0.8],
      [1, 0],
    ]),
    browAsym: 0,
    mouthOpen: 1 - smoothstep(0.03, 0.18, face),
    mouthCurve: piecewise(face, [
      [0, 7],
      [0.2, 6],
      [0.4, 3],
      [0.55, 0.5],
      [0.7, -2.5],
      [0.9, -4],
      [1, -4.5],
    ]),
    mouthWidth: piecewise(face, [
      [0, 11],
      [0.4, 9],
      [0.7, 8],
      [1, 6.5],
    ]),
    mouthWobble: 1.4 * smoothstep(0.55, 0.9, face),
    mouthO: smoothstep(0.82, 0.95, face),
    blush: piecewise(face, [
      [0, 0.62],
      [0.5, 0.42],
      [1, 0.2],
    ]),
    bags: 0.55 * smoothstep(0.4, 0.75, face),
    sweat1: smoothstep(0.38, 0.55, face),
    sweat2: smoothstep(0.62, 0.8, face),
    cloud: smoothstep(0.26, 0.78, face),
    rain: smoothstep(0.7, 0.9, face),
    zzz: smoothstep(0.86, 0.97, face),
    sparkles: 1 - smoothstep(0.04, 0.2, face),
  };

  if (mode === 'paused') {
    return {
      ...base,
      eyeOpen: 0.05,
      slit: 1,
      mouthOpen: 0,
      mouthCurve: 0.5,
      mouthWidth: 6.5,
      mouthWobble: 0,
      mouthO: 0,
      browY: 3,
      browTilt: 0,
      blush: 0.25,
      bags: 0,
      sweat1: 0,
      sweat2: 0,
      cloud: 0,
      rain: 0,
      zzz: 1,
      sparkles: 0,
    };
  }
  if (mode === 'gathering') {
    return {
      ...base,
      eyeOpen: 1,
      slit: 0,
      gaze: [3, -2.5],
      catchlight: 1,
      browY: -2,
      browTilt: 0,
      browArch: 3,
      browAsym: 5,
      mouthOpen: 0,
      mouthCurve: 0,
      mouthWidth: 4,
      mouthWobble: 0,
      mouthO: 1,
      blush: 0.55,
      bags: 0,
      sweat1: 0,
      sweat2: 0,
      cloud: 0,
      rain: 0,
      zzz: 0,
      sparkles: 0,
    };
  }
  return base;
}
