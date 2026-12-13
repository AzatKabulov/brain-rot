import { useEffect, useRef, useState } from 'react';

import { clamp, lerp } from './geometry';

export type TweenedLook = { face: number; body: number; condition: number };

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/**
 * Glides the shown look toward the target so the brain never jumps. Re-renders only while a transition runs;
 * with `ms` = 0 (reduced motion or a static brain) it returns the target untouched.
 */
export function useTweenedLook(target: TweenedLook, ms: number): TweenedLook {
  const [shown, setShown] = useState(target);
  const shownRef = useRef(target);
  const { face, body, condition } = target;

  useEffect(() => {
    if (ms <= 0) return;
    const from = shownRef.current;
    const start = Date.now();
    let frame = 0;
    const step = () => {
      const t = clamp((Date.now() - start) / ms);
      const e = easeInOut(t);
      const next = {
        face: lerp(from.face, face, e),
        body: lerp(from.body, body, e),
        condition: lerp(from.condition, condition, e),
      };
      shownRef.current = next;
      setShown(next);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [face, body, condition, ms]);

  return ms <= 0 ? target : shown;
}
