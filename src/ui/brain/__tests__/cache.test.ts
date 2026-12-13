import { characterKey, isSettled, planRuns, roomKey } from '../cache';
import { brainScene } from '../scene';

describe('planning what can be cached', () => {
  const scene = brainScene({ face: 0.5, body: 0.4 }, 55, 'live', { hat: 'hat-crown' });

  test('keeps the scene’s drawing order exactly', () => {
    const flat = planRuns(scene.layers).flatMap((run) => (run.kind === 'static' ? run.layers : [run.layer]));
    expect(flat.map((l) => l.id)).toEqual(scene.layers.map((l) => l.id));
  });

  test('groups consecutive static layers into one run and leaves every animated layer on its own', () => {
    const runs = planRuns(scene.layers);
    for (const run of runs) {
      if (run.kind === 'static') expect(run.layers.every((l) => l.role === 'static')).toBe(true);
      else expect(run.layer.role).not.toBe('static');
    }
    // two static runs never touch: something animated always sits between them
    runs.slice(1).forEach((run, i) => {
      if (run.kind === 'static') expect(runs[i].kind).toBe('animated');
    });
  });

  test('the body and face are cached together, and the arms, eyes, and hat are not', () => {
    const runs = planRuns(scene.layers);
    const staticIds = runs.filter((r) => r.kind === 'static').flatMap((r) => (r.kind === 'static' ? r.layers.map((l) => l.id) : []));
    expect(staticIds).toEqual(expect.arrayContaining(['shadow', 'feet', 'body', 'face']));
    const animatedIds = runs.filter((r) => r.kind === 'animated').map((r) => r.id);
    expect(animatedIds).toEqual(expect.arrayContaining(['armL', 'armR', 'hat']));
    expect(animatedIds.some((id) => id.startsWith('eye'))).toBe(true);
  });

  test('most of what is drawn is in the cached runs, which is the point', () => {
    const runs = planRuns(scene.layers);
    const shapes = (layers: { shapes: unknown[] }[]) => layers.reduce((n, l) => n + l.shapes.length, 0);
    const cached = runs.reduce((n, r) => n + (r.kind === 'static' ? shapes(r.layers) : 0), 0);
    const live = runs.reduce((n, r) => n + (r.kind === 'animated' ? r.layer.shapes.length : 0), 0);
    expect(cached).toBeGreaterThan(live);
  });

  test('every run has a distinct id to use as a key', () => {
    const ids = planRuns(scene.layers).map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test('an empty scene plans nothing, and a scene of only animated layers caches nothing', () => {
    expect(planRuns([])).toEqual([]);
    const animatedOnly = scene.layers.filter((l) => l.role !== 'static');
    expect(planRuns(animatedOnly).every((r) => r.kind === 'animated')).toBe(true);
  });
});

describe('when a cached image is still right', () => {
  const base = { face: 0.3, body: 0.2, mode: 'live', tint: null, size: 328, ratio: 3 };

  test('ignores changes too small to see, so a day of tiny updates does not rebuild it', () => {
    expect(characterKey({ ...base, face: 0.3004 })).toBe(characterKey(base));
    expect(characterKey({ ...base, body: 0.1996 })).toBe(characterKey(base));
  });

  test('rebuilds for anything you could see', () => {
    const key = characterKey(base);
    expect(characterKey({ ...base, face: 0.33 })).not.toBe(key);
    expect(characterKey({ ...base, body: 0.25 })).not.toBe(key);
    expect(characterKey({ ...base, mode: 'paused' })).not.toBe(key);
    expect(characterKey({ ...base, tint: 'tint-mint' })).not.toBe(key);
    expect(characterKey({ ...base, size: 300 })).not.toBe(key);
    expect(characterKey({ ...base, ratio: 2 })).not.toBe(key);
  });

  test('a hat is drawn live, so it is not part of the cached character and changing it rebuilds nothing', () => {
    const withHat = planRuns(brainScene({ face: 0.3, body: 0.2 }, 70, 'live', { hat: 'hat-crown' }).layers);
    const without = planRuns(brainScene({ face: 0.3, body: 0.2 }, 70, 'live').layers);
    const staticIds = (runs: ReturnType<typeof planRuns>) =>
      runs.flatMap((r) => (r.kind === 'static' ? r.layers.map((l) => l.id) : []));
    expect(staticIds(withHat)).toEqual(staticIds(without));
    expect(withHat.some((r) => r.kind === 'animated' && r.id === 'hat')).toBe(true);
  });

  test('a room depends only on which room and how big', () => {
    expect(roomKey({ room: 'room-cozy', size: 328, ratio: 3 })).toBe(roomKey({ room: 'room-cozy', size: 328, ratio: 3 }));
    expect(roomKey({ room: 'room-cozy', size: 328, ratio: 3 })).not.toBe(roomKey({ room: 'room-garden', size: 328, ratio: 3 }));
    expect(roomKey({ size: 328, ratio: 3 })).toBe(roomKey({ room: null, size: 328, ratio: 3 }));
  });

  test('settled means the transition has caught up with its target', () => {
    expect(isSettled({ face: 0.3, body: 0.2 }, { face: 0.3, body: 0.2 })).toBe(true);
    expect(isSettled({ face: 0.3 + 1e-6, body: 0.2 }, { face: 0.3, body: 0.2 })).toBe(true);
    expect(isSettled({ face: 0.25, body: 0.2 }, { face: 0.3, body: 0.2 })).toBe(false);
    expect(isSettled({ face: 0.3, body: 0.19 }, { face: 0.3, body: 0.2 })).toBe(false);
  });
});
