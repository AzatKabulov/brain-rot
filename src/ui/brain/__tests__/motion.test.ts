import { layerFrame, motionFor, restFrame, rootFrame } from '../motion';
import type { LayerRole } from '../types';

const ROLES: LayerRole[] = ['static', 'eye', 'armL', 'armR', 'cloud', 'rain', 'sweat', 'sparkle', 'zzz', 'badge'];
const lively = motionFor(0, 0);
const worn = motionFor(1, 1);

test('a worn-out brain breathes and blinks slowly and barely sways', () => {
  expect(worn.breathMs).toBeGreaterThan(lively.breathMs);
  expect(worn.blinkEveryMs).toBeGreaterThan(lively.blinkEveryMs);
  expect(worn.blinkMs).toBeGreaterThan(lively.blinkMs);
  expect(worn.swayAmp).toBeLessThan(lively.swayAmp);
  expect(worn.swayAmp).toBe(0);
});

test('the eyes are open between blinks and nearly shut at the middle of one', () => {
  expect(layerFrame('eye', 0, 0, lively).sy).toBe(1);
  expect(layerFrame('eye', 0, lively.blinkMs + 1, lively).sy).toBe(1);
  expect(layerFrame('eye', 0, lively.blinkMs / 2, lively).sy).toBeLessThan(0.1);
  expect(layerFrame('eye', 0, lively.blinkEveryMs + lively.blinkMs / 2, lively).sy).toBeLessThan(0.1);
});

test('every role stays finite with opacity between 0 and 1 over time', () => {
  for (const m of [lively, worn]) {
    for (const role of ROLES) {
      for (let t = 0; t < 30_000; t += 137) {
        for (const phase of [0, 0.34, 0.67]) {
          const f = layerFrame(role, phase, t, m);
          Object.values(f).forEach((v) => expect(Number.isFinite(v)).toBe(true));
          expect(f.opacity).toBeGreaterThanOrEqual(0);
          expect(f.opacity).toBeLessThanOrEqual(1);
          expect(f.sx).toBeGreaterThan(0);
          expect(f.sy).toBeGreaterThan(0);
        }
      }
    }
  }
});

test('static layers never move', () => {
  expect(layerFrame('static', 0, 12_345, lively)).toEqual({ tx: 0, ty: 0, rotate: 0, sx: 1, sy: 1, opacity: 1 });
});

test('the resting pose keeps looping effects fully visible and the eyes open', () => {
  for (const role of ROLES) {
    expect(restFrame(role, 0.34, lively).opacity).toBe(1);
  }
  expect(restFrame('eye', 0, lively).sy).toBe(1);
  expect(restFrame('eye', 0, worn).sy).toBe(1);
});

test('breathing is centered and a recovery hop lifts and returns', () => {
  const rest = rootFrame(0, 0, lively);
  expect(rest.sy).toBeCloseTo(1);
  expect(rest.ty).toBeCloseTo(0);
  const air = rootFrame(0, 1, lively);
  expect(air.ty).toBeLessThan(-10);
  expect(rootFrame(0, 0, lively).ty).toBeCloseTo(0);
  for (let t = 0; t < 10_000; t += 211) {
    const f = rootFrame(t, 0, lively);
    expect(f.sy).toBeGreaterThan(0.97);
    expect(f.sy).toBeLessThan(1.03);
  }
});
