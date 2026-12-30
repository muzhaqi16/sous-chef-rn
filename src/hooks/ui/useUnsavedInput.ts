import {
  useEffect,
  useId,
  useInsertionEffect,
  useSyncExternalStore,
} from 'react';

// The forms holding typed input that closing them would ask about first.
const holders = new Set<string>();
const listeners = new Set<() => void>();
const notify = () => {
  for (const listener of [...listeners]) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/**
 * A form reports input that leaving would drop. Held in an insertion effect,
 * which a screen paused under others keeps (as `usePreventRemove` holds its
 * own); one may set no state, so listeners hear of it from the effect after.
 */
export function useUnsavedInput(unsaved: boolean): void {
  const id = useId();
  useInsertionEffect(() => {
    if (!unsaved) return;
    holders.add(id);
    return () => {
      holders.delete(id);
    };
  }, [id, unsaved]);
  useEffect(() => {
    if (!unsaved) return;
    notify();
    return notify;
  }, [unsaved]);
}

/** Whether any form holds input not yet saved. */
export const useHoldsUnsavedInput = (): boolean =>
  useSyncExternalStore(subscribe, () => holders.size > 0);
