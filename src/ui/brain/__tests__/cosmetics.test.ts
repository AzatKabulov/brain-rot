import { COSMETIC_CATALOG, itemById } from '../../../domain/rewards/catalog';
import { describeBrain, describeCosmetics } from '../describe';
import { DRAWN_COSMETICS, tintPalette } from '../cosmetics';
import { hexToHsl, hslToHex, shiftHue } from '../geometry';
import { layerFrame, motionFor } from '../motion';
import { paletteFor } from '../palette';
import { brainScene } from '../scene';
import { sceneToSvg } from '../svg';
import { BOX, type BrainMode, type Cosmetics, type Layer } from '../types';

// scene.test.ts already draws the base brain in every mode and look; cosmetics only depend on the posture, so a few
// representative combinations keep this suite fast.
const MODES: BrainMode[] = ['live', 'paused'];
const LOOKS: [number, number][] = [
  [0, 0],
  [1, 1],
  [0, 1],
];
const items = (slot: 'hat' | 'tint' | 'room') => COSMETIC_CATALOG.filter((i) => i.slot === slot);

/** The x and y values a path draws at (arc radii and flags are not coordinates). */
function coordinates(d: string): number[] {
  const out: number[] = [];
  for (const [, command, args] of d.matchAll(/([MLCQAHVZ])([^MLCQAHVZ]*)/g)) {
    const values = (args.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
    if (command === 'A') for (let i = 0; i + 6 < values.length; i += 7) out.push(values[i + 5], values[i + 6]);
    else if (command === 'H' || command === 'V') continue;
    else out.push(...values);
  }
  return out;
}

const json = (layers: Layer[]) => JSON.stringify(layers);

describe('the catalog and the drawings agree', () => {
  test('every catalog item has a drawing, and every drawing has a catalog item', () => {
    expect([...DRAWN_COSMETICS].sort()).toEqual(COSMETIC_CATALOG.map((i) => i.id).sort());
  });

  test('ids are unique and prices are positive', () => {
    const ids = COSMETIC_CATALOG.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const item of COSMETIC_CATALOG) expect(item.price).toBeGreaterThan(0);
  });

  test('there are hats, colors, and rooms to choose from', () => {
    expect(items('hat').length).toBeGreaterThanOrEqual(3);
    expect(items('tint').length).toBeGreaterThanOrEqual(3);
    expect(items('room').length).toBeGreaterThanOrEqual(3);
  });
});

describe('every cosmetic draws valid shapes in every mood', () => {
  const cases: [string, Cosmetics][] = COSMETIC_CATALOG.map((i) => [i.id, { [i.slot]: i.id }]);

  test.each(cases)('%s', (_id, cosmetics) => {
    for (const mode of MODES) {
      for (const [face, body] of LOOKS) {
        const scene = brainScene({ face, body }, 100 * (1 - 0.5 * (face + body)), mode, cosmetics);
        const all = [...scene.room, ...scene.layers];
        const ids = all.map((l) => l.id);
        expect(new Set(ids).size).toBe(ids.length);
        for (const layer of all) {
          expect(layer.shapes.length).toBeGreaterThan(0);
          for (const shape of layer.shapes) {
            expect(shape.d).toMatch(/^M/);
            coordinates(shape.d).forEach((n) => {
              expect(Number.isFinite(n)).toBe(true);
              expect(n).toBeGreaterThanOrEqual(-14);
              expect(n).toBeLessThanOrEqual(BOX + 14);
            });
            if (shape.clip) expect(shape.clip).toMatch(/^M/);
          }
        }
      }
    }
  });

  test('an unknown id (from a newer app version) draws nothing and breaks nothing', () => {
    const plain = brainScene({ face: 0.3, body: 0.2 }, 70);
    const odd = brainScene({ face: 0.3, body: 0.2 }, 70, 'live', { hat: 'hat-from-the-future', tint: 'tint-x', room: 'room-y' });
    expect(odd.room).toEqual([]);
    expect(json(odd.layers)).toBe(json(plain.layers));
  });
});

describe('hats', () => {
  test.each(items('hat').map((i) => [i.id]))('%s sits above the head and moves with the posture', (id) => {
    const fresh = brainScene({ face: 0, body: 0 }, 100, 'live', { hat: id });
    const worn = brainScene({ face: 0.4, body: 1 }, 40, 'live', { hat: id });
    const hatFresh = fresh.layers.find((l) => l.id === 'hat');
    const hatWorn = worn.layers.find((l) => l.id === 'hat');
    expect(hatFresh?.role).toBe('hat');
    expect(hatWorn).toBeDefined();
    // A worn-out brain sinks toward the floor, and its hat goes with it.
    expect(hatWorn!.pivot[1]).toBeGreaterThan(hatFresh!.pivot[1] + 3);
    // The hat is above the body layer's own top edge and drawn after (over) the face.
    const order = fresh.layers.map((l) => l.id);
    expect(order.indexOf('hat')).toBeGreaterThan(order.indexOf('face'));
    const ys = hatFresh!.shapes.flatMap((s) => coordinates(s.d).filter((_, i) => i % 2 === 1));
    expect(Math.min(...ys)).toBeLessThan(54);
  });

  test('hats sway gently, and never leave their place', () => {
    const m = motionFor(0, 0);
    const swings = Array.from({ length: 40 }, (_, i) => layerFrame('hat', 0, i * 150, m).rotate);
    expect(Math.max(...swings)).toBeGreaterThan(0.01);
    expect(Math.max(...swings.map(Math.abs))).toBeLessThan(0.03);
  });

  test('only one hat at a time: the slot holds one id', () => {
    const scene = brainScene({ face: 0, body: 0 }, 100, 'live', { hat: 'hat-crown' });
    expect(scene.layers.filter((l) => l.role === 'hat')).toHaveLength(1);
  });
});

describe('colors', () => {
  test('a tint moves the body to its hue family and leaves the face untouched', () => {
    const plain = brainScene({ face: 0.4, body: 0.3 }, 60);
    for (const { id } of items('tint')) {
      const tinted = brainScene({ face: 0.4, body: 0.3 }, 60, 'live', { tint: id });
      const byId = (scene: typeof plain, name: string) => scene.layers.find((l) => l.id === name);
      expect(json([byId(tinted, 'body')!])).not.toBe(json([byId(plain, 'body')!]));
      for (const name of ['face', 'eye-1', 'eye1']) {
        if (byId(plain, name)) expect(json([byId(tinted, name)!])).toBe(json([byId(plain, name)!]));
      }
    }
  });

  test.each([
    ['tint-mint', 158],
    ['tint-lavender', 258],
    ['tint-sunny', 40],
  ])('%s lands near hue %i', (id, hue) => {
    const pal = tintPalette(paletteFor(0, 0), id);
    const [h] = hexToHsl(pal.bodyMid);
    expect(Math.abs(h - hue)).toBeLessThan(12);
    // the mouth and tongue keep their color, so every expression reads the same in every tint
    expect(pal.mouthIn).toBe(paletteFor(0, 0).mouthIn);
    expect(pal.tongue).toBe(paletteFor(0, 0).tongue);
    expect(pal.blush).toBe(paletteFor(0, 0).blush);
  });

  test('wear still shows through a tint: a worn brain is duller than a fresh one in the same color', () => {
    const fresh = hexToHsl(tintPalette(paletteFor(0, 0), 'tint-mint').bodyMid);
    const worn = hexToHsl(tintPalette(paletteFor(1, 0), 'tint-mint').bodyMid);
    expect(worn[1]).toBeLessThan(fresh[1]);
  });

  test('no tint, or an unknown one, returns the palette itself', () => {
    const pal = paletteFor(0.2, 0);
    expect(tintPalette(pal, null)).toBe(pal);
    expect(tintPalette(pal, undefined)).toBe(pal);
    expect(tintPalette(pal, 'tint-from-the-future')).toBe(pal);
  });

  test('hue helpers round-trip', () => {
    for (const hex of ['#FFB9BC', '#74DDB2', '#B7A6F0', '#4A2C2A', '#FFFFFF', '#000000']) {
      const [h, s, l] = hexToHsl(hex);
      const back = hslToHex(h, s, l);
      expect(back).toBe(hex.toUpperCase());
    }
    expect(hexToHsl(shiftHue('#FF0000', 120))[0]).toBeCloseTo(120, 0);
  });
});

describe('rooms', () => {
  test.each(items('room').map((i) => [i.id]))('%s is behind the character and leaves it alone', (id) => {
    const plain = brainScene({ face: 0.3, body: 0.3 }, 70);
    const inRoom = brainScene({ face: 0.3, body: 0.3 }, 70, 'live', { room: id });
    expect(plain.room).toEqual([]);
    expect(inRoom.room.length).toBeGreaterThan(0);
    expect(json(inRoom.layers)).toBe(json(plain.layers));
    // everything in the room stays inside the rounded tile
    for (const layer of inRoom.room) {
      for (const shape of layer.shapes) {
        if (layer.id === 'room') expect(shape.clip).toBeDefined();
        expect(shape.blur ?? 0).toBeLessThanOrEqual(14);
      }
    }
  });

  test('how the brain is doing still shows in every room: the wash follows the condition', () => {
    for (const { id } of items('room')) {
      const good = brainScene({ face: 0, body: 0 }, 100, 'live', { room: id });
      const bad = brainScene({ face: 1, body: 1 }, 5, 'live', { room: id });
      const wash = (s: typeof good) => s.room.find((l) => l.id === 'room-wash')!.shapes[0].fill;
      expect(wash(good)).toBe(good.background);
      expect(wash(bad)).toBe(bad.background);
      expect(wash(good)).not.toBe(wash(bad));
    }
  });

  test('the room is built once per id, not once per frame of a transition', () => {
    const a = brainScene({ face: 0.1, body: 0.1 }, 90, 'live', { room: 'room-cozy' });
    const b = brainScene({ face: 0.6, body: 0.5 }, 40, 'live', { room: 'room-cozy' });
    expect(a.room[0].shapes).toBe(b.room[0].shapes);
  });

  test('the SVG draws the room before the character and the hat after the face', () => {
    const scene = brainScene({ face: 0.2, body: 0.1 }, 80, 'live', { hat: 'hat-party', room: 'room-garden', tint: 'tint-mint' });
    const svg = sceneToSvg(scene, 240, 't');
    const at = (name: string) => svg.indexOf(`data-layer="${name}"`);
    expect(at('room')).toBeGreaterThan(-1);
    expect(at('room')).toBeLessThan(at('shadow'));
    expect(at('hat')).toBeGreaterThan(at('face'));
  });
});

describe('what a screen reader hears', () => {
  test('the brain says what it wears and where it stands, using the shop names', () => {
    const text = describeCosmetics({ hat: 'hat-party', tint: 'tint-mint', room: 'room-cozy' });
    expect(text).toBe('It is wearing the party hat, colored mint, standing in the cozy corner.');
    expect(describeCosmetics({ hat: 'hat-crown' })).toBe('It is wearing the little crown.');
    expect(describeCosmetics({})).toBe('');
    expect(describeCosmetics({ hat: 'hat-from-the-future' })).toBe('');
    expect(describeBrain('thriving', 'live', { hat: 'hat-crown' })).toMatch(/thriving.*little crown/);
    expect(describeBrain('calm', 'paused', { room: 'room-night' })).toMatch(/paused.*starry night/);
    expect(describeBrain('calm', 'live')).not.toMatch(/wearing|standing/);
  });

  test('every shop item has a plain name and a swatch color', () => {
    for (const item of COSMETIC_CATALOG) {
      expect(itemById(item.id)?.name.length).toBeGreaterThan(2);
      expect(item.swatch).toMatch(/^#[0-9A-F]{6}$/i);
    }
  });
});
