/**
 * The body, as numbers: how build-up (0–1) and fog change posture. Build-up sinks, squashes, and wilts
 * the whole brain; fog adds a sleepy lean. Arms follow overall vigor.
 */
import { clamp, lerp, piecewise } from './geometry';

export type Posture = {
  /** Vertical squash about the feet, horizontal spread, and how far the body sinks toward the floor (px). */
  squash: number;
  spread: number;
  sink: number;
  /** Lean in radians about the feet. */
  tilt: number;
  /** Depth of the lobed outline. */
  lobeDepth: number;
  /** 0 = wilted, 1 = cheering. */
  vigor: number;
  /** Arm direction angles in degrees, measured from straight down; positive swings outward. */
  upperArm: number;
  foreArm: number;
  /** Horizontal foot spread added to the stance (px) and foot squash. */
  stance: number;
};

export function postureFor(faceIn: number, bodyIn: number): Posture {
  const face = clamp(faceIn);
  const body = clamp(bodyIn);
  const vigor = clamp(1 - (0.5 * face + 0.6 * body));
  return {
    squash: lerp(1, 0.88, body),
    spread: lerp(1, 1.07, body),
    sink: lerp(0, 8, body),
    tilt: ((lerp(0, 3.5, face) + lerp(0, 2, body)) * Math.PI) / 180,
    lobeDepth: lerp(0.09, 0.045, body),
    vigor,
    upperArm: piecewise(vigor, [
      [0, 4],
      [0.35, 10],
      [0.6, 20],
      [0.8, 40],
      [1, 62],
    ]),
    foreArm: piecewise(vigor, [
      [0, -12],
      [0.35, 0],
      [0.6, 14],
      [0.8, 62],
      [1, 148],
    ]),
    stance: lerp(0, 6, body),
  };
}
