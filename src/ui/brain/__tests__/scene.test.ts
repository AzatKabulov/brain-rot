import { conditionFromLoad, stateFor, type BrainState } from '@/domain/condition/curve';
import { describeBrain } from '../describe';
import { expressionFor } from '../expression';
import { groupByClip } from '../geometry';
import { postureFor } from '../posture';
import { BAND_EXAMPLES } from '../presets';
import { backgroundFor, brainScene, lookFromLoads } from '../scene';
import { sceneToSvg } from '../svg';
import { BOX, type BrainMode, type LayerRole, type Shape } from '../types';

const ROLES: LayerRole[] = ['static', 'eye', 'armL', 'armR', 'cloud', 'rain', 'sweat', 'sparkle', 'zzz', 'badge'];
const MODES: BrainMode[] = ['live', 'paused', 'stale', 'gathering'];
const LOOKS = [
  [0, 0],
  [0.5, 0.5],
  [1, 1],
  [0, 1],
  [1, 0],
];
const steps = (n: number) => Array.from({ length: n + 1 }, (_, i) => i / n);

/** The x and y values a path actually draws at (arc radii, rotations, and flags are not coordinates). */
function coordinates(d: string): number[] {
  const out: number[] = [];
  for (const [, command, args] of d.matchAll(/([MLCQAHVZ])([^MLCQAHVZ]*)/g)) {
    const values = (args.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
    if (command === 'A') for (let i = 0; i + 6 < values.length + 0; i += 7) out.push(values[i + 5], values[i + 6]);
    else out.push(...values);
  }
  return out;
}
const nonIncreasing = (xs: number[]) => xs.every((x, i) => i === 0 || x <= xs[i - 1] + 1e-9);
const nonDecreasing = (xs: number[]) => xs.every((x, i) => i === 0 || x >= xs[i - 1] - 1e-9);

test('the condition curve halves every 150 minute-equivalents and maps to five states', () => {
  expect(conditionFromLoad(0)).toBe(100);
  expect(conditionFromLoad(150)).toBeCloseTo(50);
  expect(conditionFromLoad(-10)).toBe(100);
  expect([95, 80, 79.9, 60, 45, 20, 19.9].map(stateFor)).toEqual([
    'thriving',
    'thriving',
    'calm',
    'calm',
    'tired',
    'frazzled',
    'exhausted',
  ]);
});

test('face follows fog only and body follows build-up only', () => {
  const fogOnly = lookFromLoads(200, 0);
  const buildupOnly = lookFromLoads(0, 200);
  expect(fogOnly.body).toBe(0);
  expect(fogOnly.face).toBeGreaterThan(0.7);
  expect(buildupOnly.face).toBe(0);
  expect(buildupOnly.body).toBeGreaterThan(0.8);
  expect(lookFromLoads(0, 0)).toMatchObject({ face: 0, body: 0, condition: 100, state: 'thriving' });
});

test('the band examples land in their own bands', () => {
  const states = BAND_EXAMPLES.map((e) => lookFromLoads(e.fog, e.buildup).state);
  expect(states).toEqual(['thriving', 'calm', 'tired', 'frazzled', 'exhausted']);
});

test('every look and mode draws valid, in-bounds, uniquely named layers', () => {
  for (const mode of MODES) {
    for (const [face, body] of LOOKS) {
      const scene = brainScene({ face, body }, 50, mode);
      expect(scene.size).toBe(BOX);
      const ids = scene.layers.map((l) => l.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const layer of scene.layers) {
        expect(ROLES).toContain(layer.role);
        expect(layer.shapes.length).toBeGreaterThan(0);
        for (const shape of layer.shapes) {
          expect(shape.d).toMatch(/^M/);
          coordinates(shape.d).forEach((n) => {
            expect(n).toBeGreaterThanOrEqual(-12);
            expect(n).toBeLessThanOrEqual(BOX + 12);
          });
          if (shape.opacity !== undefined) {
            expect(shape.opacity).toBeGreaterThanOrEqual(0);
            expect(shape.opacity).toBeLessThanOrEqual(1);
          }
          expect(shape.blur ?? 0).toBeGreaterThanOrEqual(0);
        }
      }
    }
  }
});

test('the face reacts to fog: eyes close, brows lower, the cloud grows, the sparkles fade', () => {
  const faces = steps(40).map((f) => expressionFor(f));
  expect(nonIncreasing(faces.map((e) => e.eyeOpen))).toBe(true);
  expect(nonDecreasing(faces.map((e) => e.slit))).toBe(true);
  expect(nonDecreasing(faces.map((e) => e.browY))).toBe(true);
  expect(nonDecreasing(faces.map((e) => e.cloud))).toBe(true);
  expect(nonDecreasing(faces.map((e) => e.sweat1))).toBe(true);
  expect(nonIncreasing(faces.map((e) => e.sparkles))).toBe(true);
  expect(nonIncreasing(faces.map((e) => e.mouthOpen))).toBe(true);
  expect(faces[0]).toMatchObject({ eyeOpen: 1, slit: 0, cloud: 0, mouthOpen: 1 });
  expect(faces[40].slit).toBe(1);
});

test('the body reacts to build-up: it sinks, squashes, spreads, and wilts', () => {
  const posture = steps(40).map((b) => postureFor(0, b));
  expect(nonIncreasing(posture.map((p) => p.squash))).toBe(true);
  expect(nonDecreasing(posture.map((p) => p.spread))).toBe(true);
  expect(nonDecreasing(posture.map((p) => p.sink))).toBe(true);
  expect(nonIncreasing(posture.map((p) => p.vigor))).toBe(true);
  expect(nonIncreasing(posture.map((p) => p.upperArm))).toBe(true);
  expect(nonIncreasing(posture.map((p) => p.lobeDepth))).toBe(true);
  expect(posture[0].vigor).toBe(1);
});

test('the special modes carry a badge and the live mode does not', () => {
  const look = { face: 0.4, body: 0.3 };
  const badge = (mode: BrainMode) => brainScene(look, 60, mode).layers.some((l) => l.role === 'badge');
  expect([badge('live'), badge('paused'), badge('stale'), badge('gathering')]).toEqual([false, true, true, true]);
  expect(expressionFor(0.2, 'paused').slit).toBe(1);
  expect(expressionFor(0.9, 'gathering').cloud).toBe(0);
});

test('scenes are deterministic and render to compact SVG', () => {
  const a = sceneToSvg(brainScene({ face: 0.4, body: 0.3 }, 60));
  const b = sceneToSvg(brainScene({ face: 0.4, body: 0.3 }, 60));
  expect(a).toBe(b);
  expect(a.startsWith('<svg')).toBe(true);
  expect(a).toContain('radialGradient');
  expect(a).toContain('feGaussianBlur');
  expect(a).toContain('data-layer="body"');
  expect(a.length).toBeLessThan(60_000);
  // The shared outline clip is written once per clipped run, not once per shape.
  expect(a.match(/<clipPath/g)?.length ?? 0).toBeLessThan(10);
});

test('the five bands look different from each other', () => {
  const svgs = BAND_EXAMPLES.map((e) => {
    const look = lookFromLoads(e.fog, e.buildup);
    return sceneToSvg(brainScene(look, look.condition));
  });
  expect(new Set(svgs).size).toBe(5);
});

test('out-of-range looks are clamped', () => {
  expect(sceneToSvg(brainScene({ face: 3, body: -1 }, 50))).toBe(sceneToSvg(brainScene({ face: 1, body: 0 }, 50)));
});

test('the backdrop drifts from mint to slate as condition falls', () => {
  expect(backgroundFor(100)).toBe('#ddf7eb');
  expect(backgroundFor(0)).toBe('#e4e6ef');
  expect(backgroundFor(150)).toBe(backgroundFor(100));
});

test('there is a text description for every state and mode', () => {
  const states: BrainState[] = ['thriving', 'calm', 'tired', 'frazzled', 'exhausted'];
  const live = states.map((s) => describeBrain(s));
  expect(new Set(live).size).toBe(5);
  live.forEach((text) => expect(text.length).toBeGreaterThan(20));
  expect(describeBrain('calm', 'paused')).toMatch(/paused/);
  expect(describeBrain('calm', 'stale')).toMatch(/out of date/);
  expect(describeBrain('calm', 'gathering')).toMatch(/gathering/);
});

test('shapes that share a clip are grouped into one run', () => {
  const clipA = 'M0 0 L1 1';
  const shape = (clip?: string): Shape => ({ d: 'M0 0 L1 1', clip });
  const runs = groupByClip([shape(), shape(clipA), shape(clipA), shape(clipA), shape()]);
  expect(runs.map((r) => [r.clip, r.shapes.length])).toEqual([
    [undefined, 1],
    [clipA, 3],
    [undefined, 1],
  ]);
});
