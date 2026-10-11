import { Canvas, Group, LinearGradient, Path, RoundedRect, Skia, vec } from '@shopify/react-native-skia';

import type { BrainScene, Shape } from './scene';

type Props = {
  scene: BrainScene;
  size: number;
  /** Draw the rounded state-colored backdrop tile. */
  backdrop?: boolean;
};

/** Draws a brain scene (200 × 200 units) with Skia at the requested size. */
export function BrainCanvas({ scene, size, backdrop = true }: Props) {
  return (
    <Canvas style={{ width: size, height: size }}>
      <Group transform={[{ scale: size / 200 }]}>
        {backdrop && <RoundedRect x={0} y={0} width={200} height={200} r={28} color={scene.background} />}
        {scene.shapes.map((shape, i) => (
          <ShapeView key={i} shape={shape} />
        ))}
      </Group>
    </Canvas>
  );
}

function ShapeView({ shape }: { shape: Shape }) {
  if (shape.opacity !== undefined && shape.opacity <= 0.001) return null;
  const clip = shape.clip ? (Skia.Path.MakeFromSVGString(shape.clip) ?? undefined) : undefined;
  const fill = shape.fill;
  return (
    <Group opacity={shape.opacity ?? 1} clip={clip}>
      {typeof fill === 'string' && <Path path={shape.d} color={fill} />}
      {fill && typeof fill !== 'string' && (
        <Path path={shape.d}>
          <LinearGradient
            start={vec(fill.x1, fill.y1)}
            end={vec(fill.x2, fill.y2)}
            colors={fill.stops.map(([, color]) => color)}
            positions={fill.stops.map(([offset]) => offset)}
          />
        </Path>
      )}
      {shape.stroke && (
        <Path
          path={shape.d}
          color={shape.stroke}
          style="stroke"
          strokeWidth={shape.strokeWidth ?? 1}
          strokeCap="round"
          strokeJoin="round"
        />
      )}
    </Group>
  );
}
