/** Small, renderer-agnostic drawing helpers. Coordinates use a 200 × 200 box. */

export type Point = readonly [number, number];

export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (edge0: number, edge1: number, v: number) => {
  const t = clamp((v - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
};

const f = (n: number) => (Math.round(n * 100) / 100).toString();

/** Closed Catmull-Rom spline through the points, as cubic Bézier segments. */
export function smoothClosedPath(points: readonly Point[], tension = 1): string {
  const n = points.length;
  let d = `M${f(points[0][0])} ${f(points[0][1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n];
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const p3 = points[(i + 2) % n];
    const c1x = p1[0] + ((p2[0] - p0[0]) / 6) * tension;
    const c1y = p1[1] + ((p2[1] - p0[1]) / 6) * tension;
    const c2x = p2[0] - ((p3[0] - p1[0]) / 6) * tension;
    const c2y = p2[1] - ((p3[1] - p1[1]) / 6) * tension;
    d += ` C${f(c1x)} ${f(c1y)} ${f(c2x)} ${f(c2y)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return `${d} Z`;
}

/** Open Catmull-Rom spline (end points repeated). */
export function smoothOpenPath(points: readonly Point[]): string {
  const n = points.length;
  let d = `M${f(points[0][0])} ${f(points[0][1])}`;
  for (let i = 0; i < n - 1; i++) {
    const p0 = points[Math.max(i - 1, 0)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(i + 2, n - 1)];
    d += ` C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(
      p2[1] - (p3[1] - p1[1]) / 6,
    )} ${f(p2[0])} ${f(p2[1])}`;
  }
  return d;
}

export function ellipsePath(cx: number, cy: number, rx: number, ry: number, rotationDeg = 0): string {
  const steps = 32;
  const r = (rotationDeg * Math.PI) / 180;
  const points: Point[] = [];
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const x = rx * Math.cos(a);
    const y = ry * Math.sin(a);
    points.push([cx + x * Math.cos(r) - y * Math.sin(r), cy + x * Math.sin(r) + y * Math.cos(r)]);
  }
  return smoothClosedPath(points);
}

/** Height of the eyelid line for an eye of radius `ry`; `open` 1 = fully open, 0 = a sliver. */
export const lidY = (cy: number, ry: number, open: number) => cy - ry + (1 - clamp(open)) * ry * 1.7;

/** The visible part of an eye: the ellipse below the eyelid line, closed by a softly drooping lid. */
export function eyeShape(cx: number, cy: number, rx: number, ry: number, open: number): string {
  if (open >= 0.999) return ellipsePath(cx, cy, rx, ry);
  const lid = lidY(cy, ry, open);
  const start = Math.asin(clamp((lid - cy) / ry, -1, 1)); // right intersection; SVG y grows downward
  const end = Math.PI - start; // left intersection
  const points: Point[] = [];
  const steps = 24;
  for (let i = 0; i <= steps; i++) {
    const a = start + ((end - start) * i) / steps; // right → bottom → left
    points.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
  }
  const right = points[0];
  const droop = (1 - clamp(open)) * ry * 0.25;
  return `${smoothOpenPath(points)} Q${f(cx)} ${f(lid + droop)} ${f(right[0])} ${f(right[1])} Z`;
}

/** The eyelid edge of `eyeShape` as an open path, for drawing a heavy-lid line. */
export function lidLine(cx: number, cy: number, rx: number, ry: number, open: number): string {
  const lid = lidY(cy, ry, open);
  const half = rx * Math.sqrt(1 - clamp((lid - cy) / ry, -1, 1) ** 2);
  const droop = (1 - clamp(open)) * ry * 0.25;
  return `M${f(cx - half)} ${f(lid)} Q${f(cx)} ${f(lid + droop)} ${f(cx + half)} ${f(lid)}`;
}

/** Pointed leaf from (x, y) along `angle` (radians, 0 = up, clockwise). */
export function leafPath(x: number, y: number, length: number, width: number, angle: number): string {
  const along = (d: number, side: number): Point => [
    x + Math.sin(angle) * d + Math.cos(angle) * side,
    y - Math.cos(angle) * d + Math.sin(angle) * side,
  ];
  const tip = along(length, 0);
  const c1 = along(length * 0.5, width);
  const c2 = along(length * 0.5, -width);
  return `M${f(x)} ${f(y)} Q${f(c1[0])} ${f(c1[1])} ${f(tip[0])} ${f(tip[1])} Q${f(c2[0])} ${f(c2[1])} ${f(x)} ${f(y)} Z`;
}

/** Archimedean spiral used for dizzy eyes. */
export function spiralPath(cx: number, cy: number, radius: number, turns: number): string {
  const points: Point[] = [];
  const steps = Math.round(turns * 24);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = t * turns * Math.PI * 2;
    points.push([cx + Math.cos(a) * radius * t, cy + Math.sin(a) * radius * t]);
  }
  return smoothOpenPath(points);
}

/** Four-point sparkle star. */
export function sparklePath(cx: number, cy: number, r: number): string {
  const k = r * 0.28;
  return `M${f(cx)} ${f(cy - r)} Q${f(cx + k)} ${f(cy - k)} ${f(cx + r)} ${f(cy)} Q${f(cx + k)} ${f(cy + k)} ${f(cx)} ${f(
    cy + r,
  )} Q${f(cx - k)} ${f(cy + k)} ${f(cx - r)} ${f(cy)} Q${f(cx - k)} ${f(cy - k)} ${f(cx)} ${f(cy - r)} Z`;
}

/** Teardrop pointing up, used for sweat and rain. */
export function dropPath(cx: number, cy: number, size: number): string {
  const r = size * 0.5;
  return `M${f(cx)} ${f(cy - size)} C${f(cx + r * 0.4)} ${f(cy - size * 0.55)} ${f(cx + r)} ${f(cy - r * 0.6)} ${f(
    cx + r,
  )} ${f(cy)} A${f(r)} ${f(r)} 0 0 1 ${f(cx - r)} ${f(cy)} C${f(cx - r)} ${f(cy - r * 0.6)} ${f(cx - r * 0.4)} ${f(
    cy - size * 0.55,
  )} ${f(cx)} ${f(cy - size)} Z`;
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Linear mix of two #rrggbb colors. */
export function mixColor(a: string, b: string, t: number): string {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  const c = (x: number, y: number) =>
    Math.round(lerp(x, y, clamp(t)))
      .toString(16)
      .padStart(2, '0');
  return `#${c(r1, r2)}${c(g1, g2)}${c(b1, b2)}`;
}
