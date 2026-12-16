import { useEffect, useEffectEvent, useRef } from 'react';

/**
 * Runs `changed` each time `state`, a key of the server's copy of some rows
 * (`serverStateOf`), moves from one value to another: a feed page or a
 * write's answer landed, never a local edit. Not from none held, nor to none.
 */
export function useServerChange(
  state: string | null,
  changed: () => void,
): void {
  const last = useRef(state);
  const onChange = useEffectEvent(changed);
  useEffect(() => {
    const previous = last.current;
    last.current = state;
    if (previous !== null && state !== null && state !== previous) onChange();
  }, [state]);
}
