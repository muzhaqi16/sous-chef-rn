import { useEffect, useEffectEvent, useRef } from 'react';
import { Telemetry } from '#services/telemetry';

/**
 * Records what a screen showed once it is ready: one `screen_ready` event per
 * component lifecycle, deferred until `isReady`. The view itself is the
 * navigator's `trackScreen`, so this never counts one. `getProperties` is called
 * lazily at fire time, so it can read refs.
 */
export function useScreenTelemetry(
  screenName: string,
  getProperties: () => Record<string, unknown>,
  isReady: boolean = true,
) {
  const firedRef = useRef(false);
  const recordReady = useEffectEvent(() => {
    firedRef.current = true;
    Telemetry.trackEvent('screen_ready', {
      ...getProperties(),
      screen_name: screenName,
    });
  });

  useEffect(() => {
    if (!isReady || firedRef.current) return;
    const idleId = requestIdleCallback(() => recordReady());
    return () => cancelIdleCallback(idleId);
  }, [isReady]);
}
