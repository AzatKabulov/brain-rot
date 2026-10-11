/**
 * The brain, drawn in code as a list of paths in a 200 × 200 box. Renderer-agnostic: Skia draws it
 * in the app (BrainCanvas) and tools/brain-preview.ts draws it as SVG for design review.
 *
 * Two channels (docs/CONDITION_MODEL.md §7): `face` follows fog and reacts within minutes;
 * `body` follows build-up and changes over days.
 */
import { conditionFromLoad, HALVING_LOAD, stateFor, type BrainState } from '../../domain/condition/curve';
import {
  clamp,
  dropPath,
  ellipsePath,
  eyeShape,
  leafPath,
  lerp,
  lidLine,
  lidY,
  mixColor,
  smoothClosedPath,
  smoothOpenPath,
  smoothstep,
  sparklePath,
  spiralPath,
  type Point,
} from './geometry';

export type LinearPaint = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  stops: readonly (readonly [number, string])[];
};
export type Paint = string | LinearPaint;

export type Shape = {
  d: string;
  fill?: Paint;
  stroke?: string;
  strokeWidth?: number;
  opacity?: number;
  /** Draw only inside this path. */
  clip?: string;
};

export type BrainScene = { background: string; shapes: Shape[] };

/** 0 = fresh, 1 = as rough as it gets. */
export type BrainLook = { face: number; body: number };

export type BrainDirection = 'gummy' | 'cloud' | 'sticker';

export const BRAIN_DIRECTIONS: readonly { id: BrainDirection; name: string; note: string }[] = [
  { id: 'gummy', name: 'Gummy', note: 'Soft jelly brain with a sprout that wilts' },
  { id: 'cloud', name: 'Cloud', note: 'Puffy brain that grows its own little fog cloud' },
  { id: 'sticker', name: 'Sticker', note: 'Bold outline, flat colors, tiny feet' },
];

// Visual scales: fog reaches full expression around the exhausted band, build-up a little sooner.
const FACE_SCALE = 0.6;
const BODY_SCALE = 0.5;

export function lookFromLoads(fog: number, buildup: number, halvingLoad = HALVING_LOAD) {
  const condition = conditionFromLoad(fog + buildup, halvingLoad);
  return {
    face: 1 - 0.5 ** (Math.max(fog, 0) / (halvingLoad * FACE_SCALE)),
    body: 1 - 0.5 ** (Math.max(buildup, 0) / (halvingLoad * BODY_SCALE)),
    condition,
    state: stateFor(condition) as BrainState,
  };
}

const BACKGROUND_STOPS: readonly (readonly [number, string])[] = [
  [0, '#E3E5EE'],
  [25, '#FFE7DC'],
  [50, '#EFE6FB'],
  [70, '#E3EFFF'],
  [100, '#DDF6EA'],
];

/** Soft backdrop that drifts from mint (thriving) to slate (exhausted). */
export function backgroundFor(condition: number): string {
  const c = clamp(condition, 0, 100);
  for (let i = 1; i < BACKGROUND_STOPS.length; i++) {
    const [v1, c1] = BACKGROUND_STOPS[i - 1];
    const [v2, c2] = BACKGROUND_STOPS[i];
    if (c <= v2) return mixColor(c1, c2, (c - v1) / (v2 - v1));
  }
  return BACKGROUND_STOPS[BACKGROUND_STOPS.length - 1][1];
}

const CX = 100;
const CY = 110;
const RX = 75;
const RY = 59;
const TOP = CY - RY;
const BOTTOM = CY + RY * 0.82;

const INK = '#3B2340';

/** Build-up makes the brain sink and spread at the bottom. */
function makeSag(body: number) {
  return ([x, y]: Point): Point => {
    const t = clamp((y - TOP) / (BOTTOM - TOP));
    return [CX + (x - CX) * (1 + 0.07 * body * t), BOTTOM - (BOTTOM - y) * (1 - 0.1 * body)];
  };
}

function brainOutline(sag: (p: Point) => Point, lobes: number, depth: number): string {
  const points: Point[] = [];
  const steps = 132;
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const topness = clamp(-Math.sin(a));
    let k = 1 + depth * (0.5 + 0.5 * Math.cos(lobes * a)) * (0.35 + 0.65 * topness);
    const fromTop = a - 1.5 * Math.PI;
    k -= 0.075 * Math.exp(-(fromTop * fromTop) / 0.006); // the cleft between hemispheres
    const x = CX + RX * Math.cos(a) * k;
    let y = CY + RY * Math.sin(a) * k;
    if (y > CY) y = CY + (y - CY) * 0.82; // flatter bottom so it sits
    points.push(sag([x, y]));
  }
  return smoothClosedPath(points);
}

const FOLDS_LEFT: readonly (readonly Point[])[] = [
  [
    [-58, -12],
    [-49, -23],
    [-39, -17],
    [-30, -28],
  ],
  [
    [-44, -40],
    [-34, -46],
    [-22, -40],
    [-12, -46],
  ],
  [
    [-63, 9],
    [-56, 2],
    [-49, 10],
  ],
];
const MIDLINE: readonly Point[] = [
  [0, -50],
  [-2, -42],
  [1, -33],
  [-1, -25],
];

function folds(sag: (p: Point) => Point, body: number): string[] {
  const shift = (pts: readonly Point[], mirror: boolean, dy: number) =>
    pts.map(([x, y]) => sag([CX + (mirror ? -x : x), CY + y + dy + body * 2.5]));
  const paths = FOLDS_LEFT.flatMap((pts, i) => [
    smoothOpenPath(shift(pts, false, 0)),
    smoothOpenPath(shift(pts, true, i === 1 ? 2 : -2)),
  ]);
  paths.push(smoothOpenPath(MIDLINE.map(([x, y]) => sag([CX + x, CY + y]))));
  return paths;
}

type FaceStyle = {
  eyeRx: number;
  eyeRy: number;
  eyeFill: string;
  eyeOutline?: string;
  eyeOutlineWidth?: number;
  pupil: string;
  dotEyes?: boolean;
  lid: string;
  bags: string;
  mouthWidth: number;
};

function face(look: BrainLook, sag: (p: Point) => Point, style: FaceStyle): Shape[] {
  const shapes: Shape[] = [];
  // Sleepy lids through tired and frazzled, then wide dizzy "@_@" eyes when exhausted.
  const dizzy = smoothstep(0.74, 0.88, look.face);
  const open = lerp(lerp(1, 0.22, smoothstep(0.12, 0.8, look.face)), 0.9, dizzy);

  for (const side of [-1, 1]) {
    const [ex, ey] = sag([CX + side * 25, CY + 14]);
    const { eyeRx: rx, eyeRy: ry } = style;
    const eye = eyeShape(ex, ey, rx, ry, open);
    shapes.push({
      d: eye,
      fill: style.eyeFill,
      stroke: style.eyeOutline,
      strokeWidth: style.eyeOutlineWidth,
      opacity: style.dotEyes ? 1 - dizzy : 1,
    });
    if (style.dotEyes && dizzy > 0) {
      shapes.push({ d: spiralPath(ex, ey, rx * 1.15, 2.2), stroke: style.pupil, strokeWidth: 2.4, opacity: dizzy });
    }
    if (!style.dotEyes) {
      const pr = rx * 0.62 * lerp(1, 0.86, look.face);
      const pupilY = Math.max(ey + 1.5, lidY(ey, ry, open) + pr * 0.55);
      const gaze = side * 0.8;
      if (dizzy < 1) {
        shapes.push({
          d: ellipsePath(ex + gaze, pupilY, pr, pr * 1.05),
          fill: style.pupil,
          clip: eye,
          opacity: 1 - dizzy,
        });
        shapes.push({
          d: ellipsePath(ex + gaze + pr * 0.36, pupilY - pr * 0.4, pr * 0.34, pr * 0.34),
          fill: '#FFFFFF',
          clip: eye,
          opacity: (1 - dizzy) * lerp(1, 0.55, look.face),
        });
        shapes.push({
          d: ellipsePath(ex + gaze - pr * 0.32, pupilY + pr * 0.36, pr * 0.15, pr * 0.15),
          fill: '#FFFFFF',
          clip: eye,
          opacity: (1 - dizzy) * lerp(0.9, 0.3, look.face),
        });
      }
      if (dizzy > 0) {
        shapes.push({
          d: spiralPath(ex, ey + 2, rx * 0.85, 2.2),
          stroke: style.pupil,
          strokeWidth: 2.6,
          opacity: dizzy,
          clip: eye,
        });
      }
    } else {
      shapes.push({
        d: ellipsePath(ex + rx * 0.3, ey - ry * 0.25, rx * 0.28, rx * 0.28),
        fill: '#FFFFFF',
        clip: eye,
        opacity: lerp(0.95, 0.2, look.face) * (1 - dizzy),
      });
    }
    if (open < 0.98) {
      shapes.push({
        d: lidLine(ex, ey, rx, ry, open),
        stroke: style.eyeOutline ?? style.lid,
        strokeWidth: style.eyeOutlineWidth ?? 2.2,
        opacity: (style.eyeOutline ? 1 : smoothstep(0.98, 0.75, open)) * (style.dotEyes ? 1 - dizzy : 1),
      });
    }
    const bags = smoothstep(0.42, 0.78, look.face);
    if (bags > 0) {
      shapes.push({
        d: smoothOpenPath([
          [ex - rx * 0.75, ey + ry + 2],
          [ex, ey + ry + 5.5],
          [ex + rx * 0.75, ey + ry + 2],
        ]),
        stroke: style.bags,
        strokeWidth: 2,
        opacity: bags * 0.6,
      });
    }
  }

  // Blush fades as the brain gets tired and pale.
  for (const side of [-1, 1]) {
    const [bx, by] = sag([CX + side * 43, CY + 29]);
    shapes.push({
      d: ellipsePath(bx, by, 7.5, 4.2),
      fill: '#FF7FA8',
      opacity: lerp(0.55, 0.1, look.face) * lerp(1, 0.6, look.body),
    });
  }

  // Mouth: open smile when fresh, flat, then a wobbly frown.
  const [mx, my] = sag([CX, CY + 34]);
  const w = style.mouthWidth;
  const openSmile = 1 - smoothstep(0.02, 0.16, look.face);
  if (openSmile > 0) {
    const mouth = `M${mx - w} ${my - 1} Q${mx} ${my - 2} ${mx + w} ${my - 1} Q${mx + w * 0.6} ${my + 10} ${mx} ${my + 10} Q${
      mx - w * 0.6
    } ${my + 10} ${mx - w} ${my - 1} Z`;
    shapes.push({ d: mouth, fill: INK, opacity: openSmile });
    shapes.push({ d: ellipsePath(mx, my + 8, w * 0.5, 3.6), fill: '#FF7A9C', clip: mouth, opacity: openSmile });
  }
  const smile = lerp(6.5, 0, smoothstep(0.05, 0.5, look.face));
  const frown = smoothstep(0.55, 1, look.face) * 3.4;
  const wobble = smoothstep(0.5, 0.9, look.face) * 1.5;
  const points: Point[] = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    points.push([
      mx - w + 2 * w * t,
      my + Math.sin(Math.PI * t) * (smile - frown) + Math.sin(t * Math.PI * 4) * wobble,
    ]);
  }
  shapes.push({ d: smoothOpenPath(points), stroke: INK, strokeWidth: 2.8, opacity: 1 - openSmile });

  // Sweat, then dizzy sparkles.
  const sweat1 = smoothstep(0.36, 0.6, look.face);
  const sweat2 = smoothstep(0.6, 0.8, look.face);
  for (const [s, px, py, size] of [
    [sweat1, CX + 58, CY - 4, 10],
    [sweat2, CX - 61, CY + 8, 8],
  ] as const) {
    if (s <= 0) continue;
    const [x, y] = sag([px, py]);
    shapes.push({ d: dropPath(x, y, size * s), fill: '#9ADAFF', stroke: '#5FB6E8', strokeWidth: 1.2, opacity: s });
    shapes.push({
      d: ellipsePath(x - size * 0.12 * s, y - size * 0.05 * s, size * 0.1 * s, size * 0.16 * s),
      fill: '#FFFFFF',
      opacity: s * 0.9,
    });
  }
  const stars = smoothstep(0.78, 0.92, look.face);
  if (stars > 0) {
    for (const [px, py, r] of [
      [CX - 30, TOP - 14, 5.5],
      [CX + 2, TOP - 24, 4.5],
      [CX + 32, TOP - 13, 5],
    ] as const) {
      shapes.push({ d: sparklePath(px, py, r), fill: '#FFD45C', stroke: '#F0A93B', strokeWidth: 1, opacity: stars });
    }
  }
  return shapes;
}

/** A sprout on top that stands up when build-up is low and wilts over a rough week. */
function sprout(body: number, sag: (p: Point) => Point, outline?: string): Shape[] {
  const [bx, by] = sag([CX + 5, TOP + 3]);
  const bend = lerp(-0.18, 1.35, smoothstep(0.08, 0.95, body));
  const len = 24;
  const tip: Point = [bx + Math.sin(bend) * len, by - Math.cos(bend) * len];
  const mid: Point = [bx + Math.sin(bend * 0.45) * len * 0.55, by - Math.cos(bend * 0.45) * len * 0.55];
  const stem = smoothOpenPath([[bx, by], mid, tip]);
  const leafColor = mixColor('#5CCB80', '#BDB27A', body);
  const shapes: Shape[] = [];
  if (outline) shapes.push({ d: stem, stroke: outline, strokeWidth: 6.5 });
  shapes.push({ d: stem, stroke: mixColor('#3FA866', '#9D9562', body), strokeWidth: 3.2 });
  shapes.push({
    d: leafPath(tip[0], tip[1], 17, 7.5, bend + 0.75),
    fill: leafColor,
    stroke: outline,
    strokeWidth: outline ? 2.6 : undefined,
  });
  shapes.push({
    d: leafPath(mid[0], mid[1], 11.5, 5, bend - 0.95),
    fill: mixColor('#7AD898', '#C9C08A', body),
    stroke: outline,
    strokeWidth: outline ? 2.2 : undefined,
  });
  return shapes;
}

function shadow(body: number, sag: (p: Point) => Point): Shape {
  const [, bottom] = sag([CX, BOTTOM]);
  return { d: ellipsePath(CX, bottom + 9, 52 * (1 + 0.07 * body), 6.5), fill: INK, opacity: 0.09 };
}

function gummy(look: BrainLook): Shape[] {
  const sag = makeSag(look.body);
  const outline = brainOutline(sag, 11, 0.045);
  const fill: LinearPaint = {
    x1: CX,
    y1: TOP,
    x2: CX,
    y2: BOTTOM,
    stops: [
      [0, mixColor('#FFC6D8', '#DDD2DA', look.body)],
      [1, mixColor('#FF8DB3', '#B9A7B8', look.body)],
    ],
  };
  const foldColor = mixColor('#E2668F', '#8F7D8F', look.body);
  const [gx, gy] = sag([CX - 32, CY - 30]);
  return [
    shadow(look.body, sag),
    ...sprout(look.body, sag),
    { d: outline, fill, stroke: mixColor('#EC6F9A', '#9C8A9B', look.body), strokeWidth: 2 },
    ...folds(sag, look.body).map((d) => ({
      d,
      stroke: foldColor,
      strokeWidth: 2.6,
      opacity: lerp(0.7, 0.45, look.body),
    })),
    { d: ellipsePath(gx, gy, 15, 7, -28), fill: '#FFFFFF', opacity: lerp(0.5, 0.12, look.body) },
    ...face(look, sag, {
      eyeRx: 11,
      eyeRy: 13,
      eyeFill: '#FFFFFF',
      pupil: '#3A2140',
      lid: '#C24C77',
      bags: mixColor('#C76A93', '#8A7488', look.body),
      mouthWidth: 9,
    }),
  ];
}

function cloud(look: BrainLook): Shape[] {
  const sag = makeSag(look.body);
  const deflate = 1 - 0.12 * look.body;
  const fill: LinearPaint = {
    x1: CX,
    y1: TOP - 10,
    x2: CX,
    y2: BOTTOM,
    stops: [
      [0, mixColor('#FBD3EE', '#DCD6E0', look.body)],
      [1, mixColor('#E9A0D6', '#B8AFC2', look.body)],
    ],
  };
  const puffs: Shape[] = [];
  const ring = [-170, -140, -112, -90, -68, -40, -10, 18, 162];
  for (const deg of ring) {
    const a = (deg * Math.PI) / 180;
    const [x, y] = sag([CX + Math.cos(a) * RX * 0.78, CY + Math.sin(a) * RY * 0.7]);
    const r = (deg === -90 ? 25 : 22) * deflate;
    puffs.push({ d: ellipsePath(x, y, r, r), fill });
  }
  const [bx, by] = sag([CX, CY + 6]);
  puffs.push({ d: ellipsePath(bx, by, RX * 0.86, RY * 0.76 * deflate), fill });

  // Soft curls so the cloud still reads as a brain.
  const curls: Shape[] = (
    [
      [-34, -30, 1],
      [30, -32, -1],
      [-52, -2, 1],
      [50, -6, -1],
      [-4, -44, 1],
    ] as const
  ).map(([dx, dy, dir]) => {
    const pts: Point[] = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      pts.push(sag([CX + dx + dir * (t * 16 - 8), CY + dy + Math.sin(t * Math.PI * 2) * 3.2]));
    }
    return {
      d: smoothOpenPath(pts),
      stroke: mixColor('#D982C2', '#9D93A6', look.body),
      strokeWidth: 2.4,
      opacity: lerp(0.55, 0.35, look.body),
    };
  });

  const highlights: Shape[] = [-140, -90, -40].map((deg) => {
    const a = (deg * Math.PI) / 180;
    const [x, y] = sag([CX + Math.cos(a) * RX * 0.78, CY + Math.sin(a) * RY * 0.7]);
    return {
      d: smoothOpenPath([
        [x - 9, y - 6],
        [x - 3, y - 11],
        [x + 5, y - 11],
      ]),
      stroke: '#FFFFFF',
      strokeWidth: 3,
      opacity: lerp(0.6, 0.2, look.body),
    };
  });

  // The signature: a little fog cloud of its own when fog builds up.
  const fogCloud = smoothstep(0.32, 0.68, look.face);
  const rain = smoothstep(0.66, 0.86, look.face);
  const fogShapes: Shape[] = [];
  if (fogCloud > 0) {
    const s = lerp(0.6, 1, fogCloud);
    const fx = CX + 30;
    const fy = TOP - 18;
    const grey = mixColor('#C9CDDB', '#8E95AB', look.face);
    for (const [dx, dy, r] of [
      [-11, 2, 9],
      [0, -4, 11],
      [12, 2, 8.5],
      [0, 5, 9],
    ] as const) {
      fogShapes.push({ d: ellipsePath(fx + dx * s, fy + dy * s, r * s, r * s), fill: grey, opacity: fogCloud });
    }
    for (const dx of [-8, 3, 13]) {
      if (rain > 0)
        fogShapes.push({
          d: dropPath(fx + dx * s - 2, fy + 18 * s + (dx === 3 ? 5 : 0), 6),
          fill: '#8FC9F2',
          opacity: rain,
        });
    }
  }

  return [
    shadow(look.body, sag),
    ...puffs,
    ...curls,
    ...highlights,
    ...fogShapes,
    ...face(look, sag, {
      eyeRx: 7,
      eyeRy: 8.5,
      eyeFill: INK,
      dotEyes: true,
      pupil: INK,
      lid: INK,
      bags: mixColor('#B77BAE', '#8A7488', look.body),
      mouthWidth: 7,
    }),
  ];
}

function sticker(look: BrainLook): Shape[] {
  const sag = makeSag(look.body);
  const outline = brainOutline(sag, 9, 0.06);
  const fill = mixColor('#FF9EBF', '#C7B6C5', look.body);
  const feet: Shape[] = [-1, 1].map((side) => {
    const [fx, fy] = sag([CX + side * 24, BOTTOM + 3]);
    return {
      d: ellipsePath(fx, fy, 12, 7, side * 8 * look.body),
      fill: mixColor('#F37FA8', '#B3A1B1', look.body),
      stroke: INK,
      strokeWidth: 4,
    };
  });
  return [
    shadow(look.body, sag),
    ...feet,
    ...sprout(look.body, sag, INK),
    { d: outline, fill, stroke: INK, strokeWidth: 5 },
    ...folds(sag, look.body).map((d) => ({ d, stroke: INK, strokeWidth: 3.2, opacity: 0.85 })),
    ...face(look, sag, {
      eyeRx: 12,
      eyeRy: 14,
      eyeFill: '#FFFFFF',
      eyeOutline: INK,
      eyeOutlineWidth: 3,
      pupil: INK,
      lid: INK,
      bags: mixColor('#B5577F', '#7C6A7C', look.body),
      mouthWidth: 9,
    }),
  ];
}

export function brainScene(direction: BrainDirection, look: BrainLook, condition: number): BrainScene {
  const clamped = { face: clamp(look.face), body: clamp(look.body) };
  const shapes = direction === 'cloud' ? cloud(clamped) : direction === 'sticker' ? sticker(clamped) : gummy(clamped);
  return { background: backgroundFor(condition), shapes };
}
