/**
 * What the brain can wear and where it stands (docs/PRODUCT_SPEC.md §5.7). One drawing per id in
 * src/domain/rewards/catalog.ts; a test fails if the two lists drift apart. Like the rest of the brain this is pure
 * path geometry in the 240 × 240 box, so Skia draws it in the app and SVG in previews and tests.
 *
 *  - Hats are layers on the head, placed through the same posture mapping as the body, so they squash, sink, and lean
 *    with it and sway a little on their own (the `hat` role).
 *  - Colors re-tint the body's palette. The eyes, brows, mouth, and tongue are left alone, so every expression reads
 *    the same in every color.
 *  - Rooms are drawn behind the character, in their own group, so they do not breathe with it. A light wash of the
 *    condition's backdrop color stays over every room, so how the brain is doing still shows.
 *
 * Cosmetics never change the brain's rules or numbers; they are drawing only.
 */
import { clamp, ellipsePath, hexToHsl, hslToHex, mixColor, roundedRectPath, sparklePath } from './geometry';
import type { Palette } from './palette';
import { BOX, TILE_RADIUS, type Layer, type Point, type Shape } from './types';

type Place = (p: Point) => Point;

const HEAD_X = 120;
/** The top of the head, in design coordinates. Hats are drawn relative to this. */
const HEAD_TOP = 54;

const r2 = (v: number) => Math.round(v * 100) / 100;
const layer = (id: string, role: Layer['role'], pivot: Point, shapes: Shape[], phase = 0): Layer => ({
  id,
  role,
  pivot,
  phase,
  shapes,
});

// ---------------------------------------------------------------------------------------------------- colors

const TINTS: Record<string, { hue: number; saturation: number }> = {
  'tint-mint': { hue: 158, saturation: 0.82 },
  'tint-lavender': { hue: 258, saturation: 0.7 },
  'tint-sunny': { hue: 40, saturation: 1 },
};

const TINTED_KEYS = ['bodyHi', 'bodyMid', 'bodyLo', 'groove', 'edge', 'limbHi', 'limb', 'limbLo'] as const;

/** Moves the body's colors to another hue family, keeping their lightness and their relation to each other. */
export function tintPalette(pal: Palette, tintId: string | null | undefined): Palette {
  const tint = tintId ? TINTS[tintId] : undefined;
  if (!tint) return pal;
  const baseHue = hexToHsl(pal.bodyMid)[0];
  const out = { ...pal };
  for (const key of TINTED_KEYS) {
    const [h, s, l] = hexToHsl(pal[key]);
    // Keep each color's offset from the body's middle tone (limbs are a little warmer than the body), at 60%.
    const offset = ((((h - baseHue) % 360) + 540) % 360) - 180;
    out[key] = hslToHex((tint.hue + offset * 0.6 + 360) % 360, clamp(s * tint.saturation), l);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------- hats

/** Turns hat-local coordinates (x right, y down, origin on the head's top) into design coordinates. */
function hatSpace(place: Place, tiltDeg: number, dy: number) {
  const a = (tiltDeg * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const P = (x: number, y: number): Point => place([HEAD_X + x * cos - y * sin, HEAD_TOP + dy + x * sin + y * cos]);
  const pt = (x: number, y: number) => {
    const [px, py] = P(x, y);
    return `${r2(px)} ${r2(py)}`;
  };
  return {
    P,
    M: (x: number, y: number) => `M${pt(x, y)}`,
    L: (x: number, y: number) => `L${pt(x, y)}`,
    Q: (cx: number, cy: number, x: number, y: number) => `Q${pt(cx, cy)} ${pt(x, y)}`,
    C: (c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number) =>
      `C${pt(c1x, c1y)} ${pt(c2x, c2y)} ${pt(x, y)}`,
    oval: (x: number, y: number, rx: number, ry: number, deg = 0) => {
      const [px, py] = P(x, y);
      return ellipsePath(px, py, rx, ry, deg + tiltDeg);
    },
  };
}

type Hat = (place: Place) => { shapes: Shape[]; pivot: Point };

const partyHat: Hat = (place) => {
  const h = hatSpace(place, 12, 4);
  const cone = [h.M(-26, 0), h.L(0, -54), h.L(26, 0), h.Q(0, 13, -26, 0), 'Z'].join(' ');
  const [lx, ly] = h.P(-26, -10);
  const [rx, ry] = h.P(26, -10);
  const stripe = (t: number): Shape => {
    const y = -54 * t;
    const w = 26 * (1 - t) + 3;
    return {
      d: [h.M(-w, y + 3), h.Q(0, y + 10, w, y + 3)].join(' '),
      stroke: '#FFFFFF',
      strokeWidth: 5.2,
      opacity: 0.88,
      clip: cone,
    };
  };
  const dot = (x: number, y: number, r: number): Shape => ({ d: h.oval(x, y, r, r), fill: '#FFD560', clip: cone });
  const shapes: Shape[] = [
    { d: h.oval(0, 5, 29, 7), fill: '#8C3445', opacity: 0.2, blur: 3 },
    {
      d: cone,
      fill: {
        type: 'linear',
        x1: lx,
        y1: ly,
        x2: rx,
        y2: ry,
        stops: [
          [0, '#FFA6C4'],
          [0.55, '#FF7FA8'],
          [1, '#E2608D'],
        ],
      },
    },
    stripe(0.3),
    stripe(0.58),
    stripe(0.82),
    dot(-8, -13, 2),
    dot(9, -21, 2),
    dot(-3, -42, 1.7),
    { d: cone, stroke: '#D95A86', strokeWidth: 1.1, opacity: 0.55 },
    { d: h.oval(0, 1, 28, 6.8), fill: '#FFD560', stroke: '#F5AE3C', strokeWidth: 1.1 },
    { d: h.oval(-8, -0.5, 9, 1.8, -4), fill: '#FFF6C9', opacity: 0.8 },
    { d: h.oval(0, -54, 7.6, 7.6), fill: '#FFFFFF', stroke: '#FFB6CF', strokeWidth: 1.4 },
    { d: h.oval(-2.2, -56.3, 2.6, 1.8, -30), fill: '#FFE6F0', opacity: 0.9 },
  ];
  return { shapes, pivot: h.P(0, 3) };
};

const beanie: Hat = (place) => {
  const h = hatSpace(place, -4, 6);
  const dome = [h.M(-46, 14), h.C(-48, -12, -28, -34, 0, -34), h.C(28, -34, 48, -12, 46, 14), 'Z'].join(' ');
  const cuff = [
    h.M(-49, 12),
    h.Q(-49, 5, -42, 5),
    h.L(42, 5),
    h.Q(49, 5, 49, 12),
    h.L(49, 19),
    h.Q(49, 27, 41, 27),
    h.L(-41, 27),
    h.Q(-49, 27, -49, 19),
    'Z',
  ].join(' ');
  const [tx, ty] = h.P(0, -34);
  const [bx, by] = h.P(0, 14);
  const [cx1, cy1] = h.P(-49, 16);
  const [cx2, cy2] = h.P(49, 16);
  const ribs: Shape[] = [];
  for (let x = -42; x <= 42; x += 7) {
    ribs.push({ d: [h.M(x, 5), h.L(x, 27)].join(' '), stroke: '#3F78C8', strokeWidth: 1.5, opacity: 0.45, clip: cuff });
  }
  const pomBits: [number, number, number][] = [
    [-8, -3, 6],
    [8, -3, 6],
    [-5, 6, 5.6],
    [6, 6, 5.6],
    [0, -9, 6],
  ];
  const shapes: Shape[] = [
    { d: h.oval(0, 14, 50, 8), fill: '#8C3445', opacity: 0.16, blur: 3 },
    {
      d: dome,
      fill: {
        type: 'linear',
        x1: tx,
        y1: ty,
        x2: bx,
        y2: by,
        stops: [
          [0, '#B2D3FF'],
          [0.5, '#7FB6FF'],
          [1, '#5E98EA'],
        ],
      },
    },
    { d: [h.M(-47, 1), h.Q(0, -12, 47, 1)].join(' '), stroke: '#FFFFFF', strokeWidth: 5, opacity: 0.85, clip: dome },
    { d: [h.M(-49, -6), h.Q(0, -19, 49, -6)].join(' '), stroke: '#4A82D0', strokeWidth: 2, opacity: 0.35, clip: dome },
    { d: h.oval(-16, -22, 14, 6, -28), fill: '#FFFFFF', opacity: 0.5, blur: 3.5, clip: dome },
    {
      d: cuff,
      fill: {
        type: 'linear',
        x1: cx1,
        y1: cy1,
        x2: cx2,
        y2: cy2,
        stops: [
          [0, '#4C86D6'],
          [0.5, '#6FA6F2'],
          [1, '#4C86D6'],
        ],
      },
    },
    ...ribs,
    { d: cuff, stroke: '#3F78C8', strokeWidth: 1.1, opacity: 0.6 },
    ...pomBits.map(([x, y, r]): Shape => ({ d: h.oval(x, -34 + y, r, r), fill: '#FFFFFF', stroke: '#DCE6F6', strokeWidth: 1 })),
    { d: h.oval(-4, -39, 4, 2.6, -20), fill: '#FFFFFF', opacity: 0.9 },
  ];
  return { shapes, pivot: h.P(0, 10) };
};

const crown: Hat = (place) => {
  const h = hatSpace(place, -7, 8);
  const body = [h.M(-25, 8), h.L(-26, -14), h.L(-13, -3), h.L(0, -22), h.L(13, -3), h.L(26, -14), h.L(25, 8), h.Q(0, 15, -25, 8), 'Z'].join(' ');
  const [gx1, gy1] = h.P(0, -22);
  const [gx2, gy2] = h.P(0, 12);
  const tip = (x: number, y: number, r: number): Shape => ({
    d: h.oval(x, y, r, r),
    fill: '#FFF6C9',
    stroke: '#F5AE3C',
    strokeWidth: 1.2,
  });
  const gem = (x: number, y: number, r: number, c: string): Shape => ({
    d: h.oval(x, y, r, r),
    fill: c,
    stroke: '#FFFFFF',
    strokeWidth: 0.9,
  });
  const shapes: Shape[] = [
    { d: h.oval(0, 8, 28, 6), fill: '#8C3445', opacity: 0.2, blur: 3 },
    {
      d: body,
      fill: {
        type: 'linear',
        x1: gx1,
        y1: gy1,
        x2: gx2,
        y2: gy2,
        stops: [
          [0, '#FFEB9A'],
          [0.5, '#FFD560'],
          [1, '#F2A93A'],
        ],
      },
    },
    { d: [h.M(-25, 2), h.Q(0, 8, 25, 2)].join(' '), stroke: '#F2A93A', strokeWidth: 2.4, opacity: 0.8, clip: body },
    { d: h.oval(-14, -6, 5, 2, -40), fill: '#FFFFFF', opacity: 0.6, blur: 1.2, clip: body },
    { d: body, stroke: '#E39A2D', strokeWidth: 1.2, opacity: 0.8 },
    tip(-26, -16, 3.6),
    tip(0, -24, 4),
    tip(26, -16, 3.6),
    gem(0, 4, 3.4, '#FF5C8A'),
    gem(-14, 3, 2.6, '#6FB6E8'),
    gem(14, 3, 2.6, '#74DDB2'),
  ];
  return { shapes, pivot: h.P(0, 8) };
};

const sprout: Hat = (place) => {
  const h = hatSpace(place, 3, 6);
  const leaf = (side: -1 | 1, size: number): Shape[] => {
    const d = [
      h.M(side * 1, -23),
      h.C(side * 9, -23 - 14 * size, side * 28 * size, -22 - 12 * size, side * 31 * size, -23 - 2 * size),
      h.C(side * 21 * size, -12, side * 8, -14, side * 1, -23),
      'Z',
    ].join(' ');
    const [x1, y1] = h.P(side * 2, -22);
    const [x2, y2] = h.P(side * 30 * size, -22);
    return [
      {
        d,
        fill: {
          type: 'linear',
          x1,
          y1,
          x2,
          y2,
          stops: [
            [0, '#4FAE7A'],
            [1, '#8FE8BE'],
          ],
        },
        stroke: '#3E9A68',
        strokeWidth: 1,
      },
      { d: [h.M(side * 3, -22), h.Q(side * 15 * size, -22 - 5 * size, side * 26 * size, -23 - size)].join(' '), stroke: '#3E9A68', strokeWidth: 1.2, opacity: 0.6 },
    ];
  };
  const shapes: Shape[] = [
    { d: h.oval(0, 6, 9, 3), fill: '#8C3445', opacity: 0.16, blur: 2 },
    { d: [h.M(0, 6), h.C(-3, -4, 3, -14, 1, -24)].join(' '), stroke: '#3E9A68', strokeWidth: 4.2 },
    { d: [h.M(0, 6), h.C(-3, -4, 3, -14, 1, -24)].join(' '), stroke: '#5CBF8A', strokeWidth: 2.6 },
    ...leaf(-1, 0.9),
    ...leaf(1, 1),
    { d: h.oval(1, -24, 2.6, 2.6), fill: '#8FE8BE', stroke: '#3E9A68', strokeWidth: 1 },
  ];
  return { shapes, pivot: h.P(0, 6) };
};

const HATS: Record<string, Hat> = {
  'hat-party': partyHat,
  'hat-beanie': beanie,
  'hat-crown': crown,
  'hat-sprout': sprout,
};

export function hatLayers(hatId: string | null | undefined, place: Place): Layer[] {
  const hat = hatId ? HATS[hatId] : undefined;
  if (!hat) return [];
  const { shapes, pivot } = hat(place);
  return [layer('hat', 'hat', pivot, shapes)];
}

// ---------------------------------------------------------------------------------------------------- rooms

const TILE = roundedRectPath(0, 0, BOX, BOX, TILE_RADIUS);
const FLOOR_Y = 188;

const rect = (x: number, y: number, w: number, h: number, fill: Shape['fill'], extra: Partial<Shape> = {}): Shape => ({
  d: `M${x} ${y} H${x + w} V${y + h} H${x} Z`,
  fill,
  clip: TILE,
  ...extra,
});
const vertical = (y1: number, y2: number, top: string, bottom: string): Shape['fill'] => ({
  type: 'linear',
  x1: 0,
  y1,
  x2: 0,
  y2,
  stops: [
    [0, top],
    [1, bottom],
  ],
});
const oval = (cx: number, cy: number, rx: number, ry: number, fill: Shape['fill'], extra: Partial<Shape> = {}): Shape => ({
  d: ellipsePath(cx, cy, rx, ry),
  fill,
  clip: TILE,
  ...extra,
});
const line = (d: string, stroke: string, strokeWidth: number, opacity = 1): Shape => ({ d, stroke, strokeWidth, opacity, clip: TILE });

function cozyCorner(): Shape[] {
  const planks: Shape[] = [];
  [200, 213, 227].forEach((y) => planks.push(line(`M0 ${y} H${BOX}`, '#B97F57', 1.4, 0.4)));
  [[40, 200, 213], [150, 200, 213], [90, 213, 227], [200, 213, 227], [30, 227, 240]].forEach(([x, y1, y2]) =>
    planks.push(line(`M${x} ${y1} V${y2}`, '#B97F57', 1.2, 0.35)),
  );
  return [
    rect(0, 0, BOX, FLOOR_Y, vertical(0, FLOOR_Y, '#FCE6D3', '#F5CDB0')),
    line(`M0 150 H${BOX}`, '#E7B28F', 1.6, 0.7),
    rect(0, FLOOR_Y, BOX, BOX - FLOOR_Y, vertical(FLOOR_Y, BOX, '#E4B28A', '#C58C63')),
    rect(0, 183, BOX, 6, '#FFF3E6'),
    ...planks,
    // Window with curtains.
    line('M10 28 H86', '#B07C58', 3),
    { d: roundedRectPath(18, 32, 58, 64, 8), fill: '#FFF3E6', clip: TILE },
    rect(24, 38, 46, 52, vertical(38, 90, '#BFE3FF', '#E9F6FF')),
    oval(40, 56, 9, 4.5, '#FFFFFF', { opacity: 0.9 }),
    oval(52, 53, 8, 5, '#FFFFFF', { opacity: 0.9 }),
    line('M47 38 V90', '#FFF3E6', 3),
    line('M24 63 H70', '#FFF3E6', 3),
    { d: 'M10 30 Q22 60 14 98 L26 98 Q30 60 28 32 Z', fill: '#F29DB3', clip: TILE },
    { d: 'M86 30 Q74 60 82 98 L70 98 Q66 60 68 32 Z', fill: '#F29DB3', clip: TILE },
    // Lamp.
    oval(205, 112, 30, 26, '#FFE9A8', { opacity: 0.55, blur: 12 }),
    line('M205 187 V120', '#B07C58', 4),
    oval(205, 188, 15, 4.2, '#B07C58'),
    { d: 'M189 120 H221 L214 96 H196 Z', fill: '#FFD97A', stroke: '#F2B84B', strokeWidth: 1.2, clip: TILE },
    // Rug.
    oval(120, 213, 94, 17, '#E8877E'),
    oval(120, 213, 72, 12.5, '#F6B7AE'),
    oval(120, 213, 46, 7.5, '#E8877E'),
  ];
}

function littleGarden(): Shape[] {
  const flowers: Shape[] = [];
  const flower = (x: number, y: number, petal: string, scale = 1) => {
    flowers.push(line(`M${x} ${y} V${y + 16 * scale}`, '#5BAF6E', 2.4));
    [0, 72, 144, 216, 288].forEach((deg) => {
      const a = (deg * Math.PI) / 180;
      flowers.push(oval(x + Math.cos(a) * 4.6 * scale, y + Math.sin(a) * 4.6 * scale, 3.6 * scale, 3.6 * scale, petal));
    });
    flowers.push(oval(x, y, 2.6 * scale, 2.6 * scale, '#FFD560'));
  };
  flower(28, 208, '#FF8FB3');
  flower(62, 222, '#FFFFFF', 0.9);
  flower(197, 206, '#B7A6F0');
  flower(224, 222, '#FF8FB3', 1.05);
  flower(168, 228, '#FFFFFF', 0.85);
  const pickets: Shape[] = [];
  for (let x = 8; x < 92; x += 12) {
    pickets.push({ d: roundedRectPath(x, 148, 8, 38, 3), fill: '#FFFFFF', stroke: '#DDEBD9', strokeWidth: 1, clip: TILE });
  }
  return [
    rect(0, 0, BOX, FLOOR_Y, vertical(0, 170, '#B9E6FF', '#EAF9FF')),
    oval(196, 46, 28, 28, '#FFF0A8', { opacity: 0.55, blur: 8 }),
    oval(196, 46, 16, 16, '#FFE27A'),
    oval(58, 50, 20, 9, '#FFFFFF', { opacity: 0.95 }),
    oval(76, 44, 15, 10, '#FFFFFF', { opacity: 0.95 }),
    oval(150, 74, 15, 7, '#FFFFFF', { opacity: 0.9 }),
    oval(164, 70, 11, 8, '#FFFFFF', { opacity: 0.9 }),
    { d: `M0 154 Q60 124 120 148 T${BOX} 138 V${FLOOR_Y} H0 Z`, fill: '#C3E8AC', clip: TILE },
    { d: `M0 172 Q70 152 130 170 T${BOX} 162 V${FLOOR_Y} H0 Z`, fill: '#9EDA9A', clip: TILE },
    ...pickets,
    line('M4 160 H96', '#E8F2E4', 4),
    line('M4 176 H96', '#E8F2E4', 4),
    rect(0, FLOOR_Y - 2, BOX, BOX - FLOOR_Y + 2, vertical(FLOOR_Y, BOX, '#88CD88', '#6DBB78')),
    line('M20 196 Q24 190 26 196 M26 196 Q30 188 33 196', '#5BAF6E', 1.8, 0.8),
    line('M190 218 Q194 210 197 218 M197 218 Q201 209 204 218', '#5BAF6E', 1.8, 0.8),
    ...flowers,
  ];
}

function starryNight(): Shape[] {
  const skyAt = (y: number) => mixColor('#25234F', '#4B4A8C', y / FLOOR_Y);
  const stars: Shape[] = [
    [34, 36, 5],
    [70, 22, 3.4],
    [96, 56, 4.4],
    [150, 28, 3.6],
    [212, 92, 4.6],
    [28, 104, 3.2],
    [226, 40, 3.2],
    [180, 128, 3],
  ].map(([x, y, r]) => ({ d: sparklePath(x, y, r), fill: '#FFF6C9', opacity: 0.95, clip: TILE }));
  const dots: Shape[] = [
    [52, 70],
    [124, 38],
    [196, 70],
    [84, 108],
    [160, 100],
    [18, 140],
    [220, 140],
  ].map(([x, y]) => oval(x, y, 1.5, 1.5, '#FFFFFF', { opacity: 0.8 }));
  const fireflies: Shape[] = [
    [44, 168],
    [190, 160],
    [208, 190],
    [30, 196],
  ].map(([x, y]) => oval(x, y, 3, 3, '#FFF6C9', { opacity: 0.9, blur: 2.2 }));
  return [
    rect(0, 0, BOX, FLOOR_Y, vertical(0, FLOOR_Y, '#25234F', '#4B4A8C')),
    oval(184, 48, 21, 21, '#FFF1B8'),
    oval(193, 42, 19, 19, skyAt(42)),
    ...stars,
    ...dots,
    { d: `M0 168 Q50 146 100 168 T200 160 T${BOX} 166 V${FLOOR_Y} H0 Z`, fill: '#36356F', clip: TILE },
    rect(0, FLOOR_Y, BOX, BOX - FLOOR_Y, vertical(FLOOR_Y, BOX, '#3A3977', '#2A2958')),
    line(`M0 ${FLOOR_Y + 1} H${BOX}`, '#7371BC', 1.6, 0.55),
    ...fireflies,
  ];
}

const ROOMS: Record<string, { shapes: () => Shape[]; wash: number }> = {
  'room-cozy': { shapes: cozyCorner, wash: 0.2 },
  'room-garden': { shapes: littleGarden, wash: 0.2 },
  'room-night': { shapes: starryNight, wash: 0.1 },
};

/**
 * The room as layers behind the character. A wash of the condition's backdrop color stays on top of it, so a worn-out
 * brain still looks like it is having a worse day, whatever room it is in.
 */
const roomShapeCache = new Map<string, Shape[]>();

/** A room's shapes never change, so they are built once: the scene is rebuilt on every frame of a transition. */
function shapesOf(roomId: string): Shape[] {
  let shapes = roomShapeCache.get(roomId);
  if (!shapes) {
    shapes = ROOMS[roomId].shapes();
    roomShapeCache.set(roomId, shapes);
  }
  return shapes;
}

export function roomLayers(roomId: string | null | undefined, background: string): Layer[] {
  const room = roomId ? ROOMS[roomId] : undefined;
  if (!roomId || !room) return [];
  return [
    layer('room', 'static', [BOX / 2, BOX / 2], shapesOf(roomId)),
    layer('room-wash', 'static', [BOX / 2, BOX / 2], [{ d: TILE, fill: background, opacity: room.wash }]),
  ];
}

/** Every cosmetic id this file can draw, for the test that keeps it in step with the catalog. */
export const DRAWN_COSMETICS: readonly string[] = [...Object.keys(TINTS), ...Object.keys(HATS), ...Object.keys(ROOMS)];
