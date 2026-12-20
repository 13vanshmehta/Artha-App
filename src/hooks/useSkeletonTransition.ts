import { useCallback, useEffect, useRef, useState } from 'react';

function isTestEnv(): boolean {
  return (
    (globalThis as { process?: { env?: { NODE_ENV?: string } } }).process?.env
      ?.NODE_ENV === 'test'
  );
}

export interface SkeletonTransitionOptions {
  /** Force the timer flash inside Jest unit tests (defaults to false for instant sync assertions). */
  forceInTests?: boolean;
}

/**
 * Fires a state update immediately while displaying a brief, cancellable
 * skeleton flash so filter/sort/mode switches feel responsive instead of static.
 */
export function useSkeletonTransition(
  durationMs = 170,
  options?: SkeletonTransitionOptions,
) {
  const [transitioning, setTransitioning] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const forceInTests = Boolean(options?.forceInTests);

  const cancelTransition = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setTransitioning(false);
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  const trigger = useCallback(
    (onChange: () => void) => {
      onChange();
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (durationMs <= 0 || (isTestEnv() && !forceInTests)) {
        return;
      }
      setTransitioning(true);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        setTransitioning(false);
      }, durationMs);
    },
    [durationMs, forceInTests],
  );

  return { transitioning, trigger, cancelTransition };
}
