import {
  Blur,
  Canvas,
  drawAsImage,
  FilterMode,
  Group,
  Image as SkiaImage,
  LinearGradient,
  Path,
  RadialGradient,
  RoundedRect,
  Skia,
  vec,
  type SkImage,
  type Transforms3d,
} from '@shopify/react-native-skia';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { PixelRatio, View } from 'react-native';
import {
  Easing,
  useDerivedValue,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { stateFor } from '../../domain/condition/curve';
import { characterKey, isSettled, planRuns, roomKey } from './cache';
import { describeBrain } from './describe';
import { groupByClip, sparklePath } from './geometry';
import { layerFrame, motionFor, restFrame, rootFrame, type Frame, type Motion } from './motion';
import { brainScene } from './scene';
import {
  BACKDROP_GLOW,
  BOX,
  TILE_RADIUS,
  type BrainLook,
  type BrainMode,
  type Cosmetics,
  type Layer,
  type Shape,
} from './types';
import { useTweenedLook } from './useTweenedLook';

export type BrainProps = {
  look: BrainLook;
  /** 0–100; tints the backdrop and chooses the spoken state. */
  condition: number;
  mode?: BrainMode;
  size?: number;
  /** Idle motion. Always off when the system asks for reduced motion. */
  animated?: boolean;
  /** Increase this number to play the recovery moment (a hop and a burst of sparkles). */
  celebrate?: number;
  /** Draw the rounded state-colored backdrop tile. */
  backdrop?: boolean;
  /** How long a change of look takes to settle. */
  transitionMs?: number;
  /** What the brain wears and the room it stands in. */
  cosmetics?: Cosmetics;
};

/** Runs on the UI thread inside derived values, and on the JS thread for still poses. */
const toTransform = (f: Frame): Transforms3d => {
  'worklet';
  return [{ translateX: f.tx }, { translateY: f.ty }, { rotate: f.rotate }, { scaleX: f.sx }, { scaleY: f.sy }];
};

export function Brain({
  look,
  condition,
  mode = 'live',
  size = 240,
  animated = true,
  celebrate = 0,
  backdrop = true,
  transitionMs = 700,
  cosmetics,
}: BrainProps) {
  const reduced = useReducedMotion();
  const live = animated && !reduced;
  const shown = useTweenedLook({ face: look.face, body: look.body, condition }, live ? transitionMs : 0);
  const hat = cosmetics?.hat ?? null;
  const tint = cosmetics?.tint ?? null;
  const room = cosmetics?.room ?? null;
  const scene = useMemo(
    () => brainScene({ face: shown.face, body: shown.body }, shown.condition, mode, { hat, tint, room }),
    [shown.face, shown.body, shown.condition, mode, hat, tint, room],
  );
  const motion = useMemo(() => motionFor(look.face, look.body), [look.face, look.body]);

  const clock = useSharedValue(0);
  const jump = useSharedValue(0);
  const burst = useSharedValue(0);
  const frames = useFrameCallback((info) => {
    clock.value = info.timeSinceFirstFrame;
  }, false);

  useEffect(() => {
    frames.setActive(live);
    if (!live) clock.set(0);
  }, [live, frames, clock]);

  useEffect(() => {
    if (!live || celebrate <= 0) return;
    jump.set(
      withSequence(
        withTiming(1, { duration: 170, easing: Easing.out(Easing.quad) }),
        withTiming(0, { duration: 520, easing: Easing.bounce }),
      ),
    );
    burst.set(0);
    burst.set(withTiming(1, { duration: 900, easing: Easing.out(Easing.cubic) }));
  }, [celebrate, live, jump, burst]);

  const rootTransform = useDerivedValue(() => toTransform(rootFrame(clock.value, jump.value, motion)));

  // The body, face, shadow, feet, and room never move on their own, but Skia would redraw their dozens of blurred shapes
  // every frame. Once the look has settled they are drawn to bitmaps once, and only the arms, eyes, hat, and weather
  // stay live. Until a bitmap exists (and whenever the look is changing) the vector drawing is used, so nothing ever
  // waits on the cache.
  const ratio = PixelRatio.get();
  const plan = useMemo(() => planRuns(scene.layers), [scene]);
  const characterGroups = useMemo(
    () => Object.fromEntries(plan.flatMap((run) => (run.kind === 'static' ? [[run.id, run.layers] as const] : []))),
    [plan],
  );
  const roomLayer = scene.room.find((layer) => layer.id === 'room');
  const roomGroups = useMemo(() => {
    const groups: Record<string, Layer[]> = {};
    if (roomLayer) groups.room = [roomLayer];
    return groups;
  }, [roomLayer]);
  const settled = isSettled(shown, look);
  const characterImages = useRasterized(
    live && settled,
    characterKey({ face: shown.face, body: shown.body, mode, tint, size, ratio }),
    characterGroups,
    size,
    ratio,
  );
  const roomImages = useRasterized(live && roomLayer !== undefined, roomKey({ room, size, ratio }), roomGroups, size, ratio);

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={describeBrain(stateFor(condition), mode, { hat, tint, room })}
      style={{ width: size, height: size }}>
      <Canvas style={{ width: size, height: size }}>
        <Group transform={[{ scale: size / BOX }]}>
          {backdrop && (
            <>
              <RoundedRect x={0} y={0} width={BOX} height={BOX} r={TILE_RADIUS} color={scene.background} />
              <RoundedRect x={0} y={0} width={BOX} height={BOX} r={TILE_RADIUS}>
                <RadialGradient
                  c={vec(BACKDROP_GLOW.cx, BACKDROP_GLOW.cy)}
                  r={BACKDROP_GLOW.r}
                  colors={[`#FFFFFF${Math.round(BACKDROP_GLOW.opacity * 255).toString(16)}`, '#FFFFFF00']}
                />
              </RoundedRect>
            </>
          )}
          {scene.room.map((layer) =>
            layer.id === 'room' && roomImages?.room ? (
              <CachedImage key="room-cached" image={roomImages.room} />
            ) : (
              <StaticLayer key={layer.id} layer={layer} motion={motion} />
            ),
          )}
          <Group transform={rootTransform} origin={vec(BOX / 2, 198)}>
            {plan.map((run) => (
              <Fragment key={run.id}>
                {run.kind === 'static' ? (
                  characterImages?.[run.id] ? (
                    <CachedImage image={characterImages[run.id]} />
                  ) : (
                    run.layers.map((layer) => <StaticLayer key={layer.id} layer={layer} motion={motion} />)
                  )
                ) : live ? (
                  <AnimatedLayer layer={run.layer} clock={clock} motion={motion} />
                ) : (
                  <StaticLayer layer={run.layer} motion={motion} />
                )}
              </Fragment>
            ))}
          </Group>
          {live && <Burst progress={burst} />}
        </Group>
      </Canvas>
    </View>
  );
}

/**
 * Draws groups of static layers to bitmaps, once, when `enabled` and the `key` changes. Returns the bitmaps for the
 * current key, or null while they are being made (or if making them fails: the caller keeps drawing vectors).
 */
function useRasterized(
  enabled: boolean,
  key: string,
  groups: Record<string, Layer[]>,
  size: number,
  ratio: number,
): Record<string, SkImage> | null {
  const [done, setDone] = useState<{ key: string; images: Record<string, SkImage> } | null>(null);
  const doneKey = done?.key;
  const pixels = Math.round(size * ratio);

  useEffect(() => {
    if (!enabled || doneKey === key || Object.keys(groups).length === 0) return;
    let cancelled = false;
    void (async () => {
      try {
        const entries = await Promise.all(
          Object.entries(groups).map(async ([id, layers]) => {
            const picture = (
              <Group transform={[{ scale: pixels / BOX }]}>
                {layers.map((layer) => (
                  <ShapeRuns key={layer.id} shapes={layer.shapes} />
                ))}
              </Group>
            );
            return [id, await drawAsImage(picture, { width: pixels, height: pixels })] as const;
          }),
        );
        if (cancelled || entries.some(([, image]) => !image)) return;
        setDone({ key, images: Object.fromEntries(entries) as Record<string, SkImage> });
      } catch {
        // No offscreen drawing here (or it failed): the vector drawing carries on.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [enabled, key, groups, pixels, doneKey]);

  return done && done.key === key ? done.images : null;
}

/** A bitmap of drawn layers, laid over the same 240 × 240 box they were drawn in. */
function CachedImage({ image }: { image: SkImage }) {
  return <SkiaImage image={image} x={0} y={0} width={BOX} height={BOX} fit="fill" sampling={{ filter: FilterMode.Linear }} />;
}

function AnimatedLayer({ layer, clock, motion }: { layer: Layer; clock: SharedValue<number>; motion: Motion }) {
  // Worklets capture what they reference; take the two primitives so the layer's path strings stay on the JS thread.
  const { role, phase } = layer;
  const frame = useDerivedValue(() => layerFrame(role, phase, clock.value, motion));
  const transform = useDerivedValue(() => toTransform(frame.value));
  const opacity = useDerivedValue(() => frame.value.opacity);
  if (role === 'static') return <ShapeRuns shapes={layer.shapes} />;
  return (
    <Group transform={transform} opacity={opacity} origin={vec(layer.pivot[0], layer.pivot[1])}>
      <ShapeRuns shapes={layer.shapes} />
    </Group>
  );
}

function StaticLayer({ layer, motion }: { layer: Layer; motion: Motion }) {
  if (layer.role === 'static') return <ShapeRuns shapes={layer.shapes} />;
  const frame = restFrame(layer.role, layer.phase, motion);
  return (
    <Group transform={toTransform(frame)} origin={vec(layer.pivot[0], layer.pivot[1])}>
      <ShapeRuns shapes={layer.shapes} />
    </Group>
  );
}

function ShapeRuns({ shapes }: { shapes: Shape[] }) {
  const runs = useMemo(() => groupByClip(shapes), [shapes]);
  return (
    <>
      {runs.map((run, i) => (
        <ClipRun key={i} clip={run.clip} shapes={run.shapes} />
      ))}
    </>
  );
}

function ClipRun({ clip, shapes }: { clip?: string; shapes: Shape[] }) {
  const path = useMemo(() => (clip ? (Skia.Path.MakeFromSVGString(clip) ?? undefined) : undefined), [clip]);
  const body = shapes.map((shape, i) => <ShapeView key={i} shape={shape} />);
  return path ? <Group clip={path}>{body}</Group> : <>{body}</>;
}

function ShapeView({ shape }: { shape: Shape }) {
  if (shape.opacity !== undefined && shape.opacity <= 0.001) return null;
  const { fill, blur } = shape;
  return (
    <Group opacity={shape.opacity ?? 1}>
      {typeof fill === 'string' && (
        <Path path={shape.d} color={fill}>
          {blur ? <Blur blur={blur} /> : null}
        </Path>
      )}
      {fill && typeof fill !== 'string' && (
        <Path path={shape.d}>
          {fill.type === 'linear' ? (
            <LinearGradient
              start={vec(fill.x1, fill.y1)}
              end={vec(fill.x2, fill.y2)}
              colors={fill.stops.map(([, color]) => color)}
              positions={fill.stops.map(([offset]) => offset)}
            />
          ) : (
            <RadialGradient
              c={vec(fill.cx, fill.cy)}
              r={fill.r}
              colors={fill.stops.map(([, color]) => color)}
              positions={fill.stops.map(([offset]) => offset)}
            />
          )}
          {blur ? <Blur blur={blur} /> : null}
        </Path>
      )}
      {shape.stroke && (
        <Path
          path={shape.d}
          color={shape.stroke}
          style="stroke"
          strokeWidth={shape.strokeWidth ?? 1}
          strokeCap="round"
          strokeJoin="round">
          {blur ? <Blur blur={blur} /> : null}
        </Path>
      )}
    </Group>
  );
}

const BURST_COUNT = 9;

/** The recovery moment: sparkles fly outward from the head and fade. */
function Burst({ progress }: { progress: SharedValue<number> }) {
  return (
    <>
      {Array.from({ length: BURST_COUNT }, (_, i) => (
        <BurstSpark key={i} index={i} progress={progress} />
      ))}
    </>
  );
}

function BurstSpark({ index, progress }: { index: number; progress: SharedValue<number> }) {
  const angle = (index / BURST_COUNT) * Math.PI * 2 - Math.PI / 2;
  const reach = 70 + (index % 3) * 14;
  const transform = useDerivedValue<Transforms3d>(() => {
    const e = progress.value;
    return [
      { translateX: Math.cos(angle) * reach * e },
      { translateY: Math.sin(angle) * reach * e },
      { scale: Math.sin(Math.PI * Math.min(1, e)) },
    ];
  });
  const opacity = useDerivedValue(() => (progress.value <= 0 || progress.value >= 1 ? 0 : 1 - progress.value * 0.6));
  return (
    <Group transform={transform} opacity={opacity} origin={vec(120, 110)}>
      <Path path={sparklePath(120, 110, 8 + (index % 2) * 3)} color={index % 2 ? '#FFD560' : '#74DDB2'} />
    </Group>
  );
}

export default Brain;
