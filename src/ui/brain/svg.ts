import { groupByClip } from './geometry';
import { BACKDROP_GLOW, TILE_RADIUS, type BrainScene, type Paint, type Shape } from './types';

/** Renders a brain scene as standalone SVG markup (design previews and tests). */
export function sceneToSvg(scene: BrainScene, size = 240, idPrefix = 'brain'): string {
  const defs: string[] = [];
  let counter = 0;
  const id = (kind: string) => `${idPrefix}-${kind}${counter++}`;

  const paintRef = (paint: Paint | undefined): string => {
    if (!paint) return 'none';
    if (typeof paint === 'string') return paint;
    const name = id('g');
    const stops = paint.stops.map(([offset, color]) => `<stop offset="${offset}" stop-color="${color}"/>`).join('');
    if (paint.type === 'linear') {
      defs.push(
        `<linearGradient id="${name}" gradientUnits="userSpaceOnUse" x1="${paint.x1}" y1="${paint.y1}" x2="${paint.x2}" y2="${paint.y2}">${stops}</linearGradient>`,
      );
    } else {
      defs.push(
        `<radialGradient id="${name}" gradientUnits="userSpaceOnUse" cx="${paint.cx}" cy="${paint.cy}" r="${paint.r}">${stops}</radialGradient>`,
      );
    }
    return `url(#${name})`;
  };

  const shapeToSvg = (shape: Shape): string => {
    if (shape.opacity !== undefined && shape.opacity <= 0.001) return '';
    const attrs: string[] = [`d="${shape.d}"`, `fill="${paintRef(shape.fill)}"`];
    if (shape.stroke) {
      attrs.push(
        `stroke="${shape.stroke}"`,
        `stroke-width="${shape.strokeWidth ?? 1}"`,
        'stroke-linecap="round"',
        'stroke-linejoin="round"',
      );
    }
    if (shape.opacity !== undefined && shape.opacity < 1) attrs.push(`opacity="${shape.opacity.toFixed(3)}"`);
    if (shape.blur) {
      const name = id('b');
      defs.push(
        `<filter id="${name}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${shape.blur}"/></filter>`,
      );
      attrs.push(`filter="url(#${name})"`);
    }
    return `<path ${attrs.join(' ')}/>`;
  };

  const runToSvg = (run: { clip?: string; shapes: Shape[] }): string => {
    const inner = run.shapes.map(shapeToSvg).join('');
    if (!run.clip) return inner;
    // The clip wraps the run, so each blur filter is applied before clipping, as in Skia.
    const name = id('c');
    defs.push(`<clipPath id="${name}"><path d="${run.clip}"/></clipPath>`);
    return `<g clip-path="url(#${name})">${inner}</g>`;
  };
  const layerToSvg = (layer: BrainScene['layers'][number]) =>
    `<g data-layer="${layer.id}">${groupByClip(layer.shapes).map(runToSvg).join('')}</g>`;
  const room = scene.room.map(layerToSvg);
  const body = scene.layers.map(layerToSvg);
  const glow = id('bg');
  const { cx, cy, r, opacity } = BACKDROP_GLOW;
  defs.push(
    `<radialGradient id="${glow}" gradientUnits="userSpaceOnUse" cx="${cx}" cy="${cy}" r="${r}"><stop offset="0" stop-color="#FFFFFF" stop-opacity="${opacity}"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></radialGradient>`,
  );
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${scene.size} ${scene.size}" width="${size}" height="${size}">` +
    `<defs>${defs.join('')}</defs>` +
    `<rect width="${scene.size}" height="${scene.size}" rx="${TILE_RADIUS}" fill="${scene.background}"/>` +
    `<rect width="${scene.size}" height="${scene.size}" rx="${TILE_RADIUS}" fill="url(#${glow})"/>` +
    room.join('') +
    body.join('') +
    '</svg>'
  );
}
