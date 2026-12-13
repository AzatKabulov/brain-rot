/**
 * Web preview (npm run web): CanvasKit loads asynchronously, and Skia must not be imported before it is ready,
 * so the real component is imported lazily through WithSkiaWeb. Native builds use Brain.tsx directly.
 */
import { WithSkiaWeb } from '@shopify/react-native-skia/lib/module/web';
import { View } from 'react-native';

import type { BrainProps } from './BrainSkia';

export type { BrainProps };

export function Brain(props: BrainProps) {
  const size = props.size ?? 240;
  return (
    <WithSkiaWeb
      getComponent={() => import('./BrainSkia')}
      componentProps={props}
      fallback={<View style={{ width: size, height: size }} />}
      opts={{ locateFile: (file: string) => `/${file}` }}
    />
  );
}
