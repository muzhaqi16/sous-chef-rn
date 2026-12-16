import { useState } from 'react';

/**
 * `current`, or while it is `undefined` the last value it held for the same
 * `key` (the subject it was read for), else `initial`. It keeps a failed
 * query's last answer (`errorPolicy: 'ignore'` reads a failure as
 * `undefined`), and a row its list still slides out once the write at the tap
 * has dropped it from the device (`useRowPresence`). `current` keeps its
 * identity while unchanged, as a query's data and a replica read do.
 */
export function usePreservedValue<T>(
  current: T | undefined,
  initial: T,
  key: string,
): T {
  const [last, setLast] = useState<{ key: string; value: T } | null>(() =>
    current === undefined ? null : { key, value: current },
  );

  if (
    current !== undefined &&
    (last === null || last.value !== current || last.key !== key)
  ) {
    setLast({ key, value: current });
  }

  if (current !== undefined) {
    return current;
  }

  return last !== null && last.key === key ? last.value : initial;
}
