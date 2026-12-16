/**
 * Fires `onChange` when a value's reference identity changes (never on mount),
 * in DEV and production alike — `useFlashListPerformance` reports data churn
 * from it. Console logging stays DEV-only.
 */
import { useEffect, useEffectEvent, useRef } from 'react';

export function useDataReferenceTracker<T>(
  value: T,
  label: string,
  onChange?: () => void,
): void {
  const seen = useRef(value);
  const reportChange = useEffectEvent(() => {
    if (__DEV__) {
      console.debug(`📊 [${label}] data reference changed`);
    }
    onChange?.();
  });

  useEffect(() => {
    if (seen.current === value) return;
    seen.current = value;
    reportChange();
  }, [value]);
}
