/**
 * The five conditions and the special modes must be told apart without color and without motion (PRODUCT_SPEC §7,
 * Phase 6 acceptance): by the shape of the face, the weather around the head, the posture, and the words. This holds
 * every adjacent pair of conditions to a visible difference in several shape channels.
 */
import { stateFor } from '../../../domain/condition/curve';
import { describeBrain } from '../describe';
import { expressionFor, type Expression } from '../expression';
import { postureFor } from '../posture';
import { BAND_EXAMPLES } from '../presets';
import { brainScene, lookFromLoads } from '../scene';
import type { BrainMode } from '../types';

/** Channels a person can see without color, and how big a change has to be to notice it. */
const SHAPE_CHANNELS: { name: string; read: (e: Expression, posture: ReturnType<typeof postureFor>) => number; visible: number }[] = [
  { name: 'eyes open', read: (e) => e.eyeOpen, visible: 0.1 },
  { name: 'eyes shut to a line', read: (e) => e.slit, visible: 0.2 },
  { name: 'smile or frown', read: (e) => e.mouthCurve, visible: 1.5 },
  { name: 'open mouth', read: (e) => e.mouthOpen, visible: 0.3 },
  { name: 'worried mouth', read: (e) => e.mouthO, visible: 0.2 },
  { name: 'brows', read: (e) => e.browTilt, visible: 1 },
  { name: 'eye bags', read: (e) => e.bags, visible: 0.15 },
  { name: 'sweat drops', read: (e) => e.sweat1 + e.sweat2, visible: 0.3 },
  { name: 'fog cloud', read: (e) => e.cloud, visible: 0.2 },
  { name: 'rain', read: (e) => e.rain, visible: 0.2 },
  { name: 'sparkles', read: (e) => e.sparkles, visible: 0.3 },
  { name: 'arms', read: (_e, p) => p.upperArm / 90, visible: 0.1 },
  { name: 'slump', read: (_e, p) => p.sink / 10, visible: 0.15 },
];

const channels = (example: (typeof BAND_EXAMPLES)[number]) => {
  const look = lookFromLoads(example.fog, example.buildup);
  const e = expressionFor(look.face, 'live');
  const p = postureFor(look.face, look.body);
  return SHAPE_CHANNELS.map((c) => c.read(e, p));
};

describe('the five conditions', () => {
  const states = BAND_EXAMPLES.map((example) => ({ example, look: lookFromLoads(example.fog, example.buildup) }));

  test('are the five conditions, in order', () => {
    expect(states.map((s) => s.look.state)).toEqual(['thriving', 'calm', 'tired', 'frazzled', 'exhausted']);
  });

  test.each([0, 1, 2, 3])('state %i and the next differ in at least three channels you can see without color', (i) => {
    const a = channels(BAND_EXAMPLES[i]);
    const b = channels(BAND_EXAMPLES[i + 1]);
    const differing = SHAPE_CHANNELS.filter((c, k) => Math.abs(a[k] - b[k]) >= c.visible).map((c) => c.name);
    expect(differing.length).toBeGreaterThanOrEqual(3);
  });

  test('every pair differs, so no two conditions ever look alike in shape', () => {
    for (let i = 0; i < BAND_EXAMPLES.length; i++) {
      for (let j = i + 1; j < BAND_EXAMPLES.length; j++) {
        const a = channels(BAND_EXAMPLES[i]);
        const b = channels(BAND_EXAMPLES[j]);
        const differing = SHAPE_CHANNELS.filter((c, k) => Math.abs(a[k] - b[k]) >= c.visible);
        expect(differing.length).toBeGreaterThanOrEqual(3);
      }
    }
  });

  test('only the best state sparkles, and only the worst one rains', () => {
    const sparkles = states.map((s) => expressionFor(s.look.face, 'live').sparkles > 0.3);
    const rain = states.map((s) => expressionFor(s.look.face, 'live').rain > 0.3);
    expect(sparkles).toEqual([true, false, false, false, false]);
    expect(rain).toEqual([false, false, false, false, true]);
  });

  test('the two best look happy and the two worst look unhappy (smile versus frown)', () => {
    const curve = states.map((s) => expressionFor(s.look.face, 'live').mouthCurve);
    expect(curve[0]).toBeGreaterThan(0);
    expect(curve[1]).toBeGreaterThan(0);
    expect(curve[3]).toBeLessThan(0);
    expect(curve[4]).toBeLessThan(0);
  });

  test('a screen reader hears five different descriptions, each starting with the state’s own word', () => {
    const spoken = states.map((s) => describeBrain(stateFor(s.look.condition)));
    expect(new Set(spoken).size).toBe(5);
    expect(spoken[0]).toMatch(/thriving/);
    expect(spoken[1]).toMatch(/calm/);
    expect(spoken[2]).toMatch(/tired/);
    expect(spoken[3]).toMatch(/frazzled/);
    expect(spoken[4]).toMatch(/exhausted/);
  });
});

describe('the special modes', () => {
  const look = { face: 0.4, body: 0.3 };
  const badge = (mode: BrainMode) => brainScene(look, 60, mode).layers.find((l) => l.id === 'badge');

  test('live has no badge; paused, stale, and gathering each have their own', () => {
    expect(badge('live')).toBeUndefined();
    const shapes = (['paused', 'stale', 'gathering'] as const).map((m) => JSON.stringify(badge(m)?.shapes.map((s) => s.d)));
    expect(shapes.every((s) => s !== 'undefined')).toBe(true);
    expect(new Set(shapes).size).toBe(3);
  });

  test('each is described in words, and the words differ', () => {
    const spoken = (['paused', 'stale', 'gathering'] as const).map((m) => describeBrain('calm', m));
    expect(new Set(spoken).size).toBe(3);
    expect(spoken[0]).toMatch(/paused/);
    expect(spoken[1]).toMatch(/out of date/);
    expect(spoken[2]).toMatch(/gathering/);
  });
});
