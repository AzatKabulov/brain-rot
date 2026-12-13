/**
 * The brain companion, drawn in code as layered paths in a 240 × 240 box. Renderer-agnostic: Skia
 * draws it in the app (Brain.tsx) and tools/brain-preview.ts writes it as SVG for design review.
 *
 * Two channels (docs/CONDITION_MODEL.md §7): `face` follows fog and reacts within minutes; `body`
 * follows build-up and changes over days. Edit the look in palette.ts, expression.ts, and posture.ts.
 */
import { conditionFromLoad, HALVING_LOAD, stateFor, type BrainState } from '../../domain/condition/curve';
import { hatLayers, roomLayers, tintPalette } from './cosmetics';
import { expressionFor, type Expression } from './expression';
import {
  clamp,
  dropPath,
  ellipsePath,
  eyeShape,
  lerp,
  lidLine,
  mixColor,
  questionPath,
  roundedRectPath,
  sleepArc,
  smoothClosedPath,
  smoothOpenPath,
  sparklePath,
  zPath,
} from './geometry';
import { INK, LAVENDER, MINT, paletteFor, SKY, SKY_EDGE, SUN, type Palette } from './palette';
import { postureFor, type Posture } from './posture';
import {
  BOX,
  type BrainLook,
  type BrainMode,
  type BrainScene,
  type Cosmetics,
  type Layer,
  type LayerRole,
  type Point,
  type Shape,
} from './types';

export { BOX };
export type { BrainLook, BrainMode, BrainScene, Cosmetics, Layer, Shape };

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
  [0, '#E4E6EF'],
  [25, '#FFE8DE'],
  [50, '#F1E8FB'],
  [70, '#E4F0FF'],
  [100, '#DDF7EB'],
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

const CX = 120;
const CY = 118;
const RX = 76;
const RY = 64;
const BOTTOM = CY + RY * 0.86;
const FLOOR = 198;
const FOOT_Y = FLOOR - 9;

type Place = (p: Point) => Point;

/** Maps design coordinates to the posed body: squash and spread about the feet, sink, and lean. */
function makePlace(post: Posture): Place {
  const top = CY - RY;
  const bottom = BOTTOM + post.sink;
  const cos = Math.cos(post.tilt);
  const sin = Math.sin(post.tilt);
  return ([x, y]) => {
    const t = clamp((y - top) / (BOTTOM - top));
    const px = CX + (x - CX) * (1 + (post.spread - 1) * (0.4 + 0.6 * t));
    const py = bottom - (BOTTOM - y) * post.squash;
    const dx = px - CX;
    const dy = py - bottom;
    return [CX + dx * cos - dy * sin, bottom + dx * sin + dy * cos];
  };
}

const LOBES = 13;
const LOBE_PHASE = 0.4;

/** A point on the lobed brain outline in design coordinates; `inset` pulls it toward the center. */
function outlineAt(a: number, depth: number, inset = 0): Point {
  const n = 2.35; // slightly squarer than an ellipse, like a brain seen from the front
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const ex = Math.sign(ca) * Math.abs(ca) ** (2 / n);
  const ey = Math.sign(sa) * Math.abs(sa) ** (2 / n);
  const topness = clamp(-sa * 1.15);
  const bump = 0.5 + 0.5 * Math.cos(LOBES * a + LOBE_PHASE);
  let k = 1 + depth * bump * (0.25 + 0.75 * topness) + 0.01 * Math.sin(5 * a + 1);
  const fromTop = a - 1.5 * Math.PI;
  k -= 0.085 * Math.exp(-(fromTop * fromTop) / 0.0035); // the cleft between the hemispheres
  let x = RX * ex * k;
  let y = RY * ey * k;
  if (y > 0) {
    y *= 0.86;
    x *= 1 - 0.1 * sa ** 1.2; // narrower toward the bottom, like a mushroom cap
  }
  const keep = 1 - inset;
  return [CX + x * keep, CY + y * keep];
}

function bodyOutline(place: Place, depth: number): string {
  const steps = 132;
  const points: Point[] = [];
  for (let i = 0; i < steps; i++) points.push(place(outlineAt((i / steps) * Math.PI * 2, depth)));
  return smoothClosedPath(points);
}

// Gyri for the left hemisphere, relative to the body center: a few smooth S-curves, each one cubic
// Bézier (start, two controls, end). The right side mirrors them with a little variation.
const FOLDS: readonly (readonly [Point, Point, Point, Point])[] = [
  [
    [-14, -61],
    [-32, -53],
    [-8, -42],
    [-25, -30],
  ],
  [
    [-43, -58],
    [-64, -48],
    [-35, -36],
    [-56, -22],
  ],
  [
    [-58, 10],
    [-70, 17],
    [-53, 25],
    [-63, 33],
  ],
];
const CLEFT: readonly Point[] = [
  [0, -67],
  [-2, -59],
  [1.5, -51],
  [-1.5, -43],
  [0, -35],
];

function foldPaths(place: Place): string[] {
  const cubic = (pts: readonly Point[], side: -1 | 1, i: number) => {
    const [a, b, c, d] = pts.map(([x, y]) => place([CX - side * x, CY + y + (side === 1 && i % 2 === 0 ? 2 : 0)]));
    return `M${a[0]} ${a[1]} C${b[0]} ${b[1]} ${c[0]} ${c[1]} ${d[0]} ${d[1]}`;
  };
  const out = FOLDS.flatMap((pts, i) => [cubic(pts, 1, i), cubic(pts, -1, i)]);
  out.push(smoothOpenPath(CLEFT.map(([x, y]) => place([CX + x, CY + y]))));
  return out;
}

/** Offsets every "x y" pair in an M/C path (the only commands the fold and limb paths use). */
const shift = (d: string, dx: number, dy: number) =>
  d.replace(
    /(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g,
    (_, x: string, y: string) => `${Math.round((+x + dx) * 100) / 100} ${Math.round((+y + dy) * 100) / 100}`,
  );

const layer = (id: string, role: LayerRole, pivot: Point, shapes: Shape[], phase = 0): Layer => ({
  id,
  role,
  pivot,
  phase,
  shapes,
});

function bodyLayer(pal: Palette, post: Posture, place: Place): Layer {
  const outline = bodyOutline(place, post.lobeDepth);
  const [hx, hy] = place([CX - 24, CY - 36]);
  const [bx, by] = place([CX, BOTTOM - 2]);
  const [fx, fy] = place([CX, CY + 14]);
  const [tx, ty] = place([CX - 32, CY - 45]);
  const [sx, sy] = place([CX - 46, CY - 33]);
  const shapes: Shape[] = [
    {
      d: outline,
      fill: {
        type: 'radial',
        cx: hx,
        cy: hy,
        r: 128,
        stops: [
          [0, pal.bodyHi],
          [0.5, pal.bodyMid],
          [1, pal.bodyLo],
        ],
      },
    },
    { d: ellipsePath(bx, by, RX * 0.95, 24), fill: pal.groove, opacity: 0.3, blur: 9, clip: outline },
    { d: ellipsePath(fx, fy, 54, 40), fill: pal.bodyHi, opacity: 0.5, blur: 12, clip: outline },
    // Carved-in folds: a soft shadow on the upper-left wall, the dark groove, a highlight on the lower-right wall.
    ...foldPaths(place).flatMap((d): Shape[] => [
      { d: shift(d, -1.4, -1.6), stroke: pal.groove, strokeWidth: 8, opacity: 0.16, blur: 2.2, clip: outline },
      { d, stroke: pal.groove, strokeWidth: 4.4, opacity: 0.7, blur: 0.35, clip: outline },
      { d: shift(d, 2.4, 2.6), stroke: '#FFFFFF', strokeWidth: 3, opacity: 0.5, blur: 0.8, clip: outline },
    ]),
    { d: ellipsePath(tx, ty, 34, 15, -24), fill: '#FFFFFF', opacity: 0.5, blur: 7, clip: outline },
    { d: ellipsePath(sx, sy, 8, 4, -30), fill: '#FFFFFF', opacity: 0.75, blur: 1.2, clip: outline },
    { d: outline, stroke: pal.edge, strokeWidth: 1.5, opacity: 0.5 },
  ];
  return layer('body', 'static', [CX, FLOOR], shapes);
}

function faceLayers(pal: Palette, ex: Expression, place: Place): Layer[] {
  const layers: Layer[] = [];
  const [mx, my] = place([CX, CY + 37]);
  const faceShapes: Shape[] = [];

  for (const side of [-1, 1]) {
    const [bx, by] = place([CX + side * 47, CY + 29]);
    faceShapes.push({ d: ellipsePath(bx, by, 11, 7), fill: pal.blush, opacity: ex.blush, blur: 2.6 });
  }
  for (const side of [-1, 1]) {
    if (ex.bags < 0.02) break;
    const [bx, by] = place([CX + side * 25, CY + 8]);
    faceShapes.push({
      d: smoothOpenPath([
        [bx - 10, by + 16],
        [bx, by + 19.5],
        [bx + 10, by + 16],
      ]),
      stroke: pal.groove,
      strokeWidth: 2,
      opacity: ex.bags * (1 - 0.85 * ex.slit),
      blur: 0.4,
    });
  }
  for (const side of [-1, 1]) {
    const [bx, by] = place([CX + side * 25 + ex.gaze[0] * 0.5, CY + 8 + ex.gaze[1] * 0.5]);
    const lift = side === 1 ? ex.browAsym : 0;
    const y = by - 13.5 - 5 + ex.browY - lift;
    const outer: Point = [bx + side * 10.5, y + 1.5];
    const inner: Point = [bx - side * 8.5, y - ex.browTilt];
    const ctrl: Point = [bx + side * 1, (outer[1] + inner[1]) / 2 - ex.browArch];
    faceShapes.push({
      d: `M${outer[0]} ${outer[1]} Q${ctrl[0]} ${ctrl[1]} ${inner[0]} ${inner[1]}`,
      stroke: INK,
      strokeWidth: 2.8,
      opacity: 0.88,
    });
  }

  const w = ex.mouthWidth * 1.08;
  if (ex.mouthOpen > 0.01) {
    const h = 11;
    const mouth = `M${mx - w - 1.5} ${my} Q${mx} ${my + 3} ${mx + w + 1.5} ${my} Q${mx + (w + 1.5) * 0.75} ${my + h} ${mx} ${my + h} Q${
      mx - (w + 1.5) * 0.75
    } ${my + h} ${mx - w - 1.5} ${my} Z`;
    faceShapes.push({ d: mouth, fill: pal.mouthIn, opacity: ex.mouthOpen });
    faceShapes.push({
      d: ellipsePath(mx, my + h - 3, w * 0.6, 3.8),
      fill: pal.tongue,
      opacity: ex.mouthOpen,
      clip: mouth,
    });
  }
  const lineOpacity = (1 - ex.mouthOpen) * (1 - ex.mouthO);
  if (lineOpacity > 0.01) {
    // Positive curvature smiles: the middle sags below the corners. Negative curvature frowns.
    const pts: Point[] = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      pts.push([
        mx - w + 2 * w * t,
        my - 1 + 0.6 * ex.mouthCurve * Math.sin(Math.PI * t) + ex.mouthWobble * Math.sin(4 * Math.PI * t),
      ]);
    }
    faceShapes.push({ d: smoothOpenPath(pts), stroke: INK, strokeWidth: 2.8, opacity: lineOpacity });
  }
  if (ex.mouthO > 0.01) {
    const rx = Math.max(ex.mouthWidth * 0.5, 3.2);
    const o = ellipsePath(mx, my + 3, rx, rx * 1.15);
    faceShapes.push({ d: o, fill: pal.mouthIn, opacity: ex.mouthO });
    faceShapes.push({
      d: ellipsePath(mx, my + 3 + rx * 0.85, rx * 0.6, rx * 0.35),
      fill: pal.tongue,
      opacity: 0.8 * ex.mouthO,
      clip: o,
    });
  }
  layers.push(layer('face', 'static', [mx, my], faceShapes));

  for (const side of [-1, 1]) {
    const [bx, by] = place([CX + side * 25, CY + 8]);
    const cx = bx + ex.gaze[0];
    const cy = by + ex.gaze[1];
    const rx = 10.5;
    const ry = 13.5;
    const shape = eyeShape(cx, cy, rx, ry, ex.eyeOpen);
    const eyeOpacity = 1 - ex.slit;
    const shapes: Shape[] = [
      {
        d: shape,
        fill: {
          type: 'radial',
          cx: cx - 2,
          cy: cy - 4,
          r: rx * 1.8,
          stops: [
            [0, '#744A3F'],
            [0.55, INK],
            [1, '#2E1A19'],
          ],
        },
        opacity: eyeOpacity,
      },
      {
        d: ellipsePath(cx + 3.3, cy - 5.2, 3.9, 3.9),
        fill: '#FFFFFF',
        opacity: ex.catchlight * eyeOpacity,
        clip: shape,
      },
      {
        d: ellipsePath(cx - 3.6, cy + 5.2, 2, 2),
        fill: '#FFFFFF',
        opacity: 0.85 * ex.catchlight * eyeOpacity,
        clip: shape,
      },
    ];
    if (ex.eyeOpen < 0.97) {
      shapes.push({
        d: lidLine(cx, cy, rx, ry, ex.eyeOpen),
        stroke: INK,
        strokeWidth: 2.2,
        opacity: 0.85 * eyeOpacity,
      });
    }
    if (ex.slit > 0.01) {
      shapes.push({ d: sleepArc(cx, cy + 1, rx * 0.95, 2.8), stroke: INK, strokeWidth: 3.2, opacity: ex.slit });
    }
    layers.push(layer(`eye${side}`, 'eye', [cx, cy], shapes));
  }
  return layers;
}

function limbGradient(pal: Palette, cx: number, cy: number, r: number): Shape['fill'] {
  return {
    type: 'radial',
    cx: cx - r * 0.35,
    cy: cy - r * 0.4,
    r: r * 1.6,
    stops: [
      [0, pal.limbHi],
      [0.5, pal.limb],
      [1, pal.limbLo],
    ],
  };
}

/** A soft tube along `points`: dark underlay, body color, and a thin highlight. */
function tube(points: readonly Point[], width: number, pal: Palette): Shape[] {
  const d = smoothOpenPath(points);
  return [
    { d, stroke: pal.limbLo, strokeWidth: width + 2 },
    { d, stroke: pal.limb, strokeWidth: width },
    { d: shift(d, -1.3, -1.6), stroke: pal.limbHi, strokeWidth: width * 0.28, opacity: 0.75, blur: 0.6 },
  ];
}

function armLayer(side: -1 | 1, post: Posture, pal: Palette, place: Place): Layer {
  const shoulder = place([CX + side * RX * 0.86, CY + 10]);
  const dir = (deg: number): Point => [Math.sin((deg * Math.PI) / 180) * side, Math.cos((deg * Math.PI) / 180)];
  const [u, f] = [dir(post.upperArm), dir(post.foreArm)];
  const elbow: Point = [shoulder[0] + u[0] * 23, shoulder[1] + u[1] * 23];
  const hand: Point = [elbow[0] + f[0] * 20, elbow[1] + f[1] * 20];
  const shapes: Shape[] = [
    ...tube([shoulder, elbow, hand], 12, pal),
    { d: ellipsePath(hand[0], hand[1], 9.6, 9.2), fill: limbGradient(pal, hand[0], hand[1], 9.6) },
    { d: ellipsePath(hand[0] - 2.8, hand[1] - 3.2, 3, 1.9, -30), fill: '#FFFFFF', opacity: 0.5, blur: 0.8 },
  ];
  return layer(side === -1 ? 'armL' : 'armR', side === -1 ? 'armL' : 'armR', shoulder, shapes);
}

function feetLayer(post: Posture, pal: Palette, place: Place): Layer {
  const shapes: Shape[] = [];
  for (const side of [-1, 1]) {
    const hip = place([CX + side * 27, BOTTOM - 10]);
    const foot: Point = [CX + side * (30 + post.stance), FOOT_Y];
    shapes.push(...tube([hip, foot], 13, pal));
    shapes.push({
      d: ellipsePath(foot[0] + side * 2, foot[1], 15.5, 8.8, side * 5),
      fill: limbGradient(pal, foot[0], foot[1], 15),
    });
    shapes.push({ d: ellipsePath(foot[0] - 3, foot[1] - 3.6, 6, 2.3, -8), fill: '#FFFFFF', opacity: 0.4, blur: 0.9 });
  }
  return layer('feet', 'static', [CX, FLOOR], shapes);
}

function shadowLayer(post: Posture): Layer {
  const rx = 62 + post.stance * 1.2;
  return layer(
    'shadow',
    'static',
    [CX, FLOOR],
    [{ d: ellipsePath(CX, FLOOR + 1, rx, 7.5), fill: '#6B3D4F', opacity: 0.17, blur: 4.5 }],
  );
}

function sweatLayers(ex: Expression, place: Place): Layer[] {
  const out: Layer[] = [];
  const drops: [number, number, number, number, number][] = [
    [ex.sweat1, CX + 60, CY - 4, 12, 0],
    [ex.sweat2, CX - 62, CY + 8, 9.5, 0.5],
  ];
  drops.forEach(([amount, x, y, size, phase], i) => {
    if (amount < 0.02) return;
    const [px, py] = place([x, y]);
    out.push(
      layer(
        `sweat${i}`,
        'sweat',
        [px, py],
        [
          { d: dropPath(px, py, size * amount), fill: SKY, stroke: SKY_EDGE, strokeWidth: 1.1, opacity: amount },
          {
            d: ellipsePath(
              px - size * 0.13 * amount,
              py - size * 0.2 * amount,
              size * 0.1 * amount,
              size * 0.17 * amount,
            ),
            fill: '#FFFFFF',
            opacity: 0.9 * amount,
          },
        ],
        phase,
      ),
    );
  });
  return out;
}

function fogLayers(ex: Expression, place: Place): Layer[] {
  if (ex.cloud < 0.02) return [];
  const [cx, cy] = place([CX + 46, CY - RY - 14]);
  const s = lerp(0.5, 1.08, ex.cloud);
  const top = mixColor('#F3F4FB', '#C9CDDF', ex.cloud);
  const bottom = mixColor('#D3D7E8', '#8D93AE', ex.cloud);
  const fill = {
    type: 'linear',
    x1: cx,
    y1: cy - 14 * s,
    x2: cx,
    y2: cy + 14 * s,
    stops: [
      [0, top],
      [1, bottom],
    ],
  } as const;
  const puffs: [number, number, number][] = [
    [-17, 5, 11],
    [-5, -4, 14.5],
    [10, 0, 13],
    [21, 6, 9.5],
    [1, 8, 13],
  ];
  const shapes: Shape[] = puffs.map(([dx, dy, r]) => ({
    d: ellipsePath(cx + dx * s, cy + dy * s, r * s, r * s),
    fill,
    opacity: ex.cloud,
  }));
  shapes.push({
    d: ellipsePath(cx - 7 * s, cy - 8 * s, 6 * s, 3 * s, -20),
    fill: '#FFFFFF',
    opacity: 0.7 * ex.cloud,
    blur: 1.2,
  });
  const layers: Layer[] = [layer('cloud', 'cloud', [cx, cy], shapes)];
  if (ex.rain > 0.02) {
    [0, 0.34, 0.67].forEach((phase, i) => {
      const x = cx + (-9 + i * 10) * s;
      const y = cy + 21 * s;
      layers.push(
        layer(
          `rain${i}`,
          'rain',
          [x, y],
          [{ d: dropPath(x, y, 6.5), fill: SKY, stroke: SKY_EDGE, strokeWidth: 0.9, opacity: ex.rain }],
          phase,
        ),
      );
    });
  }
  return layers;
}

function sparkleLayers(ex: Expression, place: Place): Layer[] {
  if (ex.sparkles < 0.02) return [];
  const a = ex.sparkles;
  const specs: [number, number, number, number][] = [
    [CX - 66, CY - 46, 7.5, 0],
    [CX + 70, CY - 40, 8.5, 0.37],
    [CX + 52, CY - 72, 5.5, 0.7],
  ];
  // Short mint dashes radiating from the head, up-left and up-right, like cheering lines.
  const ticks = (side: -1 | 1): Shape[] =>
    [-14, 0, 14].map((spread) => {
      const angle = (((side === -1 ? -142 : -38) + spread) * Math.PI) / 180;
      const at = (r: number) => place([CX + Math.cos(angle) * r, CY - 8 + Math.sin(angle) * r * 0.82]);
      const [x1, y1] = at(86);
      const [x2, y2] = at(97);
      return { d: `M${x1} ${y1} L${x2} ${y2}`, stroke: MINT, strokeWidth: 3.2, opacity: a };
    });
  return specs.map(([x, y, r, phase], i) => {
    const [px, py] = place([x, y]);
    const shapes: Shape[] = [
      { d: sparklePath(px, py, r), fill: SUN, stroke: '#F5AE3C', strokeWidth: 1, opacity: a },
      { d: sparklePath(px, py, r * 0.4), fill: '#FFF6C9', opacity: 0.9 * a },
    ];
    if (i === 0) shapes.push(...ticks(-1));
    if (i === 1) shapes.push(...ticks(1));
    return layer(`sparkle${i}`, 'sparkle', [px, py], shapes, phase);
  });
}

function zzzLayers(ex: Expression, place: Place): Layer[] {
  if (ex.zzz < 0.02) return [];
  return [
    [CX - 82, CY - 50, 7, 0],
    [CX - 92, CY - 64, 10, 0.34],
    [CX - 100, CY - 80, 13, 0.67],
  ].map(([x, y, s, phase], i) => {
    const [px, py] = place([x, y]);
    return layer(
      `zzz${i}`,
      'zzz',
      [px, py],
      [{ d: zPath(px, py, s), stroke: LAVENDER, strokeWidth: 2.6, opacity: ex.zzz }],
      phase,
    );
  });
}

function badgeLayer(mode: BrainMode, pal: Palette): Layer[] {
  if (mode === 'live') return [];
  const [x, y] = [CX + 78, 44];
  const ring = mode === 'paused' ? '#8F8BA8' : mode === 'stale' ? '#C9A24A' : '#6FB6E8';
  const shapes: Shape[] = [
    { d: ellipsePath(x, y + 1.5, 17, 17), fill: '#6B3D4F', opacity: 0.14, blur: 2.5 },
    { d: ellipsePath(x, y, 16, 16), fill: '#FFFFFF', stroke: ring, strokeWidth: 2.2 },
  ];
  if (mode === 'paused') {
    shapes.push(
      { d: roundedRectPath(x - 6, y - 7, 4.2, 14, 1.6), fill: ring },
      { d: roundedRectPath(x + 1.8, y - 7, 4.2, 14, 1.6), fill: ring },
    );
  } else if (mode === 'stale') {
    shapes.push(
      { d: ellipsePath(x, y, 9.2, 9.2), stroke: ring, strokeWidth: 2 },
      { d: `M${x} ${y - 5} L${x} ${y} L${x + 4} ${y + 2.6}`, stroke: ring, strokeWidth: 2 },
    );
  } else {
    shapes.push(
      { d: questionPath(x, y - 1.5, 7.5), stroke: ring, strokeWidth: 2.6 },
      { d: ellipsePath(x, y + 8, 1.7, 1.7), fill: ring },
    );
  }
  void pal;
  return [layer('badge', 'badge', [x, y], shapes)];
}

export function brainScene(
  lookIn: BrainLook,
  condition: number,
  mode: BrainMode = 'live',
  cosmetics: Cosmetics = {},
): BrainScene {
  const look = { face: clamp(lookIn.face), body: clamp(lookIn.body) };
  const post = postureFor(mode === 'paused' ? 0.8 : look.face, look.body);
  const grey = mode === 'paused' ? 0.45 : mode === 'stale' ? 0.18 : 0;
  const pal = tintPalette(paletteFor(look.body, grey), cosmetics.tint);
  const ex = expressionFor(look.face, mode);
  const place = makePlace(post);
  // A paused brain has no live state to show, so its backdrop goes neutral instead of staying mint or slate.
  const live = backgroundFor(clamp(condition, 0, 100));
  const background = mode === 'paused' ? mixColor(live, '#E4E6EF', 0.75) : live;

  const layers: Layer[] = [
    shadowLayer(post),
    feetLayer(post, pal, place),
    armLayer(-1, post, pal, place),
    armLayer(1, post, pal, place),
    bodyLayer(pal, post, place),
    ...faceLayers(pal, ex, place),
    ...hatLayers(cosmetics.hat, place),
    ...sweatLayers(ex, place),
    ...fogLayers(ex, place),
    ...sparkleLayers(ex, place),
    ...zzzLayers(ex, place),
    ...badgeLayer(mode, pal),
  ];
  return { size: BOX, background, room: roomLayers(cosmetics.room, background), layers };
}
