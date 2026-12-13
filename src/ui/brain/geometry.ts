/** Small, renderer-agnostic drawing helpers. */
import type { Point, Shape } from './types';

export type { Point };

export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (edge0: number, edge1: number, v: number) => {
  const t = clamp((v - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
};

/** Linear interpolation through (x, y) knots, clamped at both ends. */
export function piecewise(x: number, knots: readonly (readonly [number, number])[]): number {
  if (x <= knots[0][0]) return knots[0][1];
  for (let i = 1; i < knots.length; i++) {
    const [x1, y1] = knots[i];
    if (x <= x1) {
      const [x0, y0] = knots[i - 1];
      return lerp(y0, y1, (x - x0) / (x1 - x0));
    }
  }
  return knots[knots.length - 1][1];
}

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

/** An ellipse as two SVG arcs (compact, and parsed natively by Skia and browsers). */
export function ellipsePath(cx: number, cy: number, rx: number, ry: number, rotationDeg = 0): string {
  const r = (rotationDeg * Math.PI) / 180;
  const dx = rx * Math.cos(r);
  const dy = rx * Math.sin(r);
  return (
    `M${f(cx - dx)} ${f(cy - dy)} A${f(rx)} ${f(ry)} ${f(rotationDeg)} 1 1 ${f(cx + dx)} ${f(cy + dy)} ` +
    `A${f(rx)} ${f(ry)} ${f(rotationDeg)} 1 1 ${f(cx - dx)} ${f(cy - dy)} Z`
  );
}

export function roundedRectPath(x: number, y: number, w: number, h: number, r: number): string {
  const k = Math.min(r, w / 2, h / 2);
  return (
    `M${f(x + k)} ${f(y)} H${f(x + w - k)} Q${f(x + w)} ${f(y)} ${f(x + w)} ${f(y + k)} V${f(y + h - k)} ` +
    `Q${f(x + w)} ${f(y + h)} ${f(x + w - k)} ${f(y + h)} H${f(x + k)} Q${f(x)} ${f(y + h)} ${f(x)} ${f(y + h - k)} ` +
    `V${f(y + k)} Q${f(x)} ${f(y)} ${f(x + k)} ${f(y)} Z`
  );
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

/** A closed, sleeping eye: a gentle ‿ arc. */
export function sleepArc(cx: number, cy: number, rx: number, depth: number): string {
  return `M${f(cx - rx)} ${f(cy)} Q${f(cx)} ${f(cy + depth * 2)} ${f(cx + rx)} ${f(cy)}`;
}

/** Four-point sparkle star. */
export function sparklePath(cx: number, cy: number, r: number): string {
  const k = r * 0.26;
  return `M${f(cx)} ${f(cy - r)} Q${f(cx + k)} ${f(cy - k)} ${f(cx + r)} ${f(cy)} Q${f(cx + k)} ${f(cy + k)} ${f(cx)} ${f(
    cy + r,
  )} Q${f(cx - k)} ${f(cy + k)} ${f(cx - r)} ${f(cy)} Q${f(cx - k)} ${f(cy - k)} ${f(cx)} ${f(cy - r)} Z`;
}

/** Teardrop pointing up; `cy` is the bottom of the round part. */
export function dropPath(cx: number, cy: number, size: number): string {
  const r = size * 0.5;
  return `M${f(cx)} ${f(cy - size)} C${f(cx + r * 0.4)} ${f(cy - size * 0.55)} ${f(cx + r)} ${f(cy - r * 0.6)} ${f(
    cx + r,
  )} ${f(cy)} A${f(r)} ${f(r)} 0 0 1 ${f(cx - r)} ${f(cy)} C${f(cx - r)} ${f(cy - r * 0.6)} ${f(cx - r * 0.4)} ${f(
    cy - size * 0.55,
  )} ${f(cx)} ${f(cy - size)} Z`;
}

/** A "Z" drawn with one stroke, for the sleeping letters. */
export function zPath(x: number, y: number, s: number): string {
  return `M${f(x)} ${f(y)} H${f(x + s)} L${f(x)} ${f(y + s)} H${f(x + s)}`;
}

/** A "?" drawn with strokes plus a separate dot position. */
export function questionPath(cx: number, cy: number, s: number): string {
  return `M${f(cx - s * 0.5)} ${f(cy - s * 0.35)} C${f(cx - s * 0.5)} ${f(cy - s * 1.05)} ${f(cx + s * 0.62)} ${f(
    cy - s * 1.05,
  )} ${f(cx + s * 0.62)} ${f(cy - s * 0.35)} C${f(cx + s * 0.62)} ${f(cy + s * 0.1)} ${f(cx)} ${f(cy + s * 0.1)} ${f(cx)} ${f(
    cy + s * 0.55,
  )}`;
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

/** Hue (0-360), saturation and lightness (0-1) of a #rrggbb color. */
export function hexToHsl(hex: string): [number, number, number] {
  const [r, g, b] = hexToRgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}

export function hslToHex(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const hex = (v: number) =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`.toUpperCase();
}

/** Rotates a color's hue by `degrees` and scales its saturation, keeping its lightness. */
export function shiftHue(hex: string, degrees: number, saturation = 1): string {
  const [h, s, l] = hexToHsl(hex);
  return hslToHex((h + degrees + 360) % 360, clamp(s * saturation), l);
}

export type ShapeRun = { clip?: string; shapes: Shape[] };

/** Groups consecutive shapes that share a clip, so renderers apply (and parse) each clip once. */
export function groupByClip(shapes: readonly Shape[]): ShapeRun[] {
  const runs: ShapeRun[] = [];
  for (const shape of shapes) {
    const last = runs[runs.length - 1];
    if (last && last.clip === shape.clip) last.shapes.push(shape);
    else runs.push({ clip: shape.clip, shapes: [shape] });
  }
  return runs;
}
