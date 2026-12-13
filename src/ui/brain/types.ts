/** Shared types for the brain drawing. Coordinates live in a BOX × BOX design space. */

export const BOX = 240;

/** Soft white light behind the character, shared by every renderer. */
export const BACKDROP_GLOW = { cx: 120, cy: 124, r: 150, opacity: 0.6 } as const;
export const TILE_RADIUS = 30;

/** What the brain is wearing and where it stands: the equipped cosmetic ids by slot. */
export type Cosmetics = { hat?: string | null; tint?: string | null; room?: string | null };

export type Point = readonly [number, number];
export type Stop = readonly [number, string];

export type LinearGradient = { type: 'linear'; x1: number; y1: number; x2: number; y2: number; stops: readonly Stop[] };
export type RadialGradient = { type: 'radial'; cx: number; cy: number; r: number; stops: readonly Stop[] };
export type Paint = string | LinearGradient | RadialGradient;

export type Shape = {
  d: string;
  fill?: Paint;
  stroke?: string;
  strokeWidth?: number;
  opacity?: number;
  /** Gaussian blur sigma. */
  blur?: number;
  /** Draw only inside this path. */
  clip?: string;
};

/** What an animated renderer does with a layer; static renderers ignore it. */
export type LayerRole =
  | 'static'
  | 'eye'
  | 'armL'
  | 'armR'
  | 'cloud'
  | 'rain'
  | 'sweat'
  | 'sparkle'
  | 'zzz'
  | 'badge'
  | 'hat';

export type Layer = {
  id: string;
  role: LayerRole;
  /** Point the layer's animation rotates and scales around. */
  pivot: Point;
  /** 0–1 offset so repeated layers do not move in lockstep. */
  phase: number;
  shapes: Shape[];
};

export type BrainScene = {
  size: number;
  background: string;
  /** The room behind the character (a cosmetic). Drawn first and never animated with the character. */
  room: Layer[];
  layers: Layer[];
};

/** 0 = fresh, 1 = as rough as it gets. Fog drives the face; build-up drives the body. */
export type BrainLook = { face: number; body: number };

/** `live` follows the look; the others are the special states from PRODUCT_SPEC §5.4. */
export type BrainMode = 'live' | 'paused' | 'stale' | 'gathering';
