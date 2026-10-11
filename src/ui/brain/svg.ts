import type { BrainScene } from './scene';

/** Renders a brain scene as standalone SVG markup (design previews and tests). */
export function sceneToSvg(scene: BrainScene, size = 200, idPrefix = 'brain'): string {
  const defs: string[] = [];
  let counter = 0;
  const body = scene.shapes
    .filter((shape) => shape.opacity === undefined || shape.opacity > 0.001)
    .map((shape) => {
      let fill = 'none';
      if (typeof shape.fill === 'string') {
        fill = shape.fill;
      } else if (shape.fill) {
        const id = `${idPrefix}-g${counter++}`;
        const { x1, y1, x2, y2, stops } = shape.fill;
        defs.push(
          `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">` +
            stops.map(([offset, color]) => `<stop offset="${offset}" stop-color="${color}"/>`).join('') +
            '</linearGradient>',
        );
        fill = `url(#${id})`;
      }
      let clip = '';
      if (shape.clip) {
        const id = `${idPrefix}-c${counter++}`;
        defs.push(`<clipPath id="${id}"><path d="${shape.clip}"/></clipPath>`);
        clip = ` clip-path="url(#${id})"`;
      }
      const stroke = shape.stroke
        ? ` stroke="${shape.stroke}" stroke-width="${shape.strokeWidth ?? 1}" stroke-linecap="round" stroke-linejoin="round"`
        : '';
      const opacity = shape.opacity !== undefined && shape.opacity < 1 ? ` opacity="${shape.opacity.toFixed(3)}"` : '';
      return `<path d="${shape.d}" fill="${fill}"${stroke}${opacity}${clip}/>`;
    });
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="${size}" height="${size}">` +
    `<defs>${defs.join('')}</defs>` +
    `<rect width="200" height="200" rx="28" fill="${scene.background}"/>` +
    body.join('') +
    '</svg>'
  );
}
