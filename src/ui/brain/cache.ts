/**
 * Which parts of the brain can be drawn once and reused. Skia re-draws the whole canvas on every animation frame, and
 * the body is dozens of blurred shapes that never move: only the arms, eyes, hat, and weather do. Consecutive static
 * layers are grouped into runs that the renderer rasterizes to an image once the look has settled, and animated
 * layers stay as live vector drawings in between, so the stacking order is exactly the scene's.
 *
 * Pure TypeScript, so the planning is tested without Skia.
 */
import type { Layer } from './types';

export type Run =
  /** Layers that never move on their own, in drawing order. Candidates for one cached image. */
  | { kind: 'static'; id: string; layers: Layer[] }
  /** One layer the animation moves every frame. Always drawn live. */
  | { kind: 'animated'; id: string; layer: Layer };

export function planRuns(layers: readonly Layer[]): Run[] {
  const runs: Run[] = [];
  for (const layer of layers) {
    if (layer.role === 'static') {
      const last = runs[runs.length - 1];
      if (last?.kind === 'static') last.layers.push(layer);
      else runs.push({ kind: 'static', id: `static-${layer.id}`, layers: [layer] });
    } else {
      runs.push({ kind: 'animated', id: layer.id, layer });
    }
  }
  return runs;
}

const q = (n: number) => Math.round(n * 100) / 100;

/**
 * What a cached image of the character depends on. The look is rounded to two decimals, so the constant tiny changes
 * of a day's use do not rebuild it (they are invisible), while any real change does. The condition is left out on
 * purpose (it only colors the backdrop, which is drawn live), and so is the hat (it sways, so it is a live layer).
 */
export function characterKey(input: {
  face: number;
  body: number;
  mode: string;
  tint?: string | null;
  size: number;
  ratio: number;
}): string {
  return [q(input.face), q(input.body), input.mode, input.tint ?? '', input.size, input.ratio].join('|');
}

/** A room's shapes never change, so its image depends only on which room and how big it is drawn. */
export function roomKey(input: { room?: string | null; size: number; ratio: number }): string {
  return [input.room ?? '', input.size, input.ratio].join('|');
}

/** Whether the shown look has caught up with the target (a transition is not running). */
export function isSettled(shown: { face: number; body: number }, target: { face: number; body: number }): boolean {
  return Math.abs(shown.face - target.face) < 1e-4 && Math.abs(shown.body - target.body) < 1e-4;
}
