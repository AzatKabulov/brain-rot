/**
 * Idle motion for the brain, as pure functions of time. Marked as worklets so Reanimated can run them on
 * the UI thread every frame; in tests and on web they are ordinary functions. Worklets may only call other
 * worklets, so everything below uses inline math.
 */
import type { LayerRole } from './types';

export type Motion = {
  breathMs: number;
  breathAmp: number;
  blinkEveryMs: number;
  blinkMs: number;
  /** Arm sway in radians. */
  swayAmp: number;
};

export type Frame = { tx: number; ty: number; rotate: number; sx: number; sy: number; opacity: number };

/** A lively brain breathes quickly and sways its arms; a worn-out one breathes slowly and blinks slowly. */
export function motionFor(face: number, body: number): Motion {
  const energy = Math.min(1, Math.max(0, 1 - (0.5 * face + 0.6 * body)));
  return {
    breathMs: 4600 - 2100 * energy,
    breathAmp: 0.012 + 0.008 * energy,
    blinkEveryMs: 4800 - 1600 * energy,
    blinkMs: 320 - 170 * energy,
    swayAmp: 0.07 * energy ** 1.5,
  };
}

/** A moment when every looping effect has moved into a natural resting pose, for renderers that do not animate. */
export const STATIC_TIME_MS = 700;

export function layerFrame(role: LayerRole, phase: number, t: number, m: Motion): Frame {
  'worklet';
  const tau = Math.PI * 2;
  const frame: Frame = { tx: 0, ty: 0, rotate: 0, sx: 1, sy: 1, opacity: 1 };
  switch (role) {
    case 'eye': {
      const cycle = t % m.blinkEveryMs;
      if (cycle < m.blinkMs) frame.sy = 1 - 0.92 * Math.sin((Math.PI * cycle) / m.blinkMs);
      break;
    }
    case 'armL':
      frame.rotate = -m.swayAmp * Math.sin(tau * (t / 1900) + 0.9);
      break;
    case 'armR':
      frame.rotate = m.swayAmp * Math.sin(tau * (t / 1900));
      break;
    case 'cloud': {
      frame.ty = 2.5 * Math.sin(tau * (t / 3600 + phase));
      const pulse = 1 + 0.02 * Math.sin(tau * (t / 2800));
      frame.sx = pulse;
      frame.sy = pulse;
      break;
    }
    case 'rain': {
      const p = (t / 1100 + phase) % 1;
      frame.ty = 16 * p;
      frame.opacity = Math.min(1, p / 0.15) * (1 - p);
      break;
    }
    case 'sweat': {
      const p = (t / 2600 + phase) % 1;
      frame.ty = 3 * p;
      frame.opacity = 1 - 0.45 * p;
      break;
    }
    case 'sparkle': {
      const s = 0.5 + 0.5 * Math.sin(tau * (t / 1600 + phase));
      frame.sx = 0.78 + 0.32 * s;
      frame.sy = 0.78 + 0.32 * s;
      frame.opacity = 0.55 + 0.45 * s;
      break;
    }
    case 'zzz': {
      const p = (t / 2600 + phase) % 1;
      frame.ty = -14 * p;
      frame.tx = -3 * Math.sin(tau * p);
      frame.opacity = Math.sin(Math.PI * p);
      break;
    }
    case 'badge':
      frame.ty = 1.5 * Math.sin(tau * (t / 2400));
      break;
    case 'hat':
      // A slow, small sway about the hat's base, so a hat looks worn rather than stuck on.
      frame.rotate = 0.022 * Math.sin(tau * (t / 3200 + phase));
      frame.ty = -0.7 * Math.sin(tau * (t / 3200 + phase + 0.25));
      break;
    default:
      break;
  }
  return frame;
}

/** Whole-character breathing, a faint sway, and the jump of a recovery moment (`jump` runs 0 → 1 → 0). */
export function rootFrame(t: number, jump: number, m: Motion): Frame {
  'worklet';
  const tau = Math.PI * 2;
  const breathe = Math.sin(tau * (t / m.breathMs));
  return {
    tx: 0,
    ty: -16 * jump,
    rotate: 0.012 * Math.sin(tau * (t / 5200)),
    sx: 1 - 0.5 * m.breathAmp * breathe + 0.04 * jump,
    sy: 1 + m.breathAmp * breathe - 0.03 * jump,
    opacity: 1,
  };
}

/** The still pose for a layer: looping effects stay put and fully visible (their shapes carry their own opacity). */
export function restFrame(role: LayerRole, phase: number, m: Motion): Frame {
  return { ...layerFrame(role, phase, STATIC_TIME_MS, m), opacity: 1 };
}
