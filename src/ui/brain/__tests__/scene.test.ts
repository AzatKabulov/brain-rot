import { conditionFromLoad, stateFor } from '@/domain/condition/curve';
import { BRAIN_DIRECTIONS, backgroundFor, brainScene, lookFromLoads } from '../scene';
import { sceneToSvg } from '../svg';

const coordinates = (d: string) => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);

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

test('every direction draws inside the 200 × 200 box with valid paths', () => {
  for (const { id } of BRAIN_DIRECTIONS) {
    for (const [face, body] of [
      [0, 0],
      [0.5, 0.5],
      [1, 1],
    ]) {
      const scene = brainScene(id, { face, body }, 50);
      expect(scene.shapes.length).toBeGreaterThan(10);
      for (const shape of scene.shapes) {
        expect(shape.d).toMatch(/^M/);
        for (const value of coordinates(shape.d)) {
          expect(value).toBeGreaterThanOrEqual(-1);
          expect(value).toBeLessThanOrEqual(201);
        }
      }
    }
  }
});

test('scenes are deterministic and render to SVG', () => {
  const a = sceneToSvg(brainScene('gummy', { face: 0.4, body: 0.3 }, 60));
  const b = sceneToSvg(brainScene('gummy', { face: 0.4, body: 0.3 }, 60));
  expect(a).toBe(b);
  expect(a.startsWith('<svg')).toBe(true);
  expect(a).toContain('linearGradient');
});

test('rougher looks change the drawing; out-of-range looks are clamped', () => {
  const fresh = sceneToSvg(brainScene('sticker', { face: 0, body: 0 }, 100));
  const rough = sceneToSvg(brainScene('sticker', { face: 1, body: 1 }, 10));
  expect(rough).not.toBe(fresh);
  expect(sceneToSvg(brainScene('cloud', { face: 3, body: -1 }, 50))).toBe(
    sceneToSvg(brainScene('cloud', { face: 1, body: 0 }, 50)),
  );
});

test('the backdrop drifts from mint to slate as condition falls', () => {
  expect(backgroundFor(100)).toBe('#ddf6ea');
  expect(backgroundFor(0)).toBe('#e3e5ee');
  expect(backgroundFor(150)).toBe(backgroundFor(100));
});
