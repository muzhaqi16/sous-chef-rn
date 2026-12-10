import { useEffect, useRef } from 'react';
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
  const getPropertiesRef = useRef(getProperties);
  useEffect(() => {
    getPropertiesRef.current = getProperties;
  });

  useEffect(() => {
    if (!isReady || firedRef.current) return;
    firedRef.current = true;

    const idleId = requestIdleCallback(() => {
      Telemetry.trackEvent('screen_ready', {
        ...getPropertiesRef.current(),
        screen_name: screenName,
      });
    });

    // Deps exclude getProperties deliberately: it is read from the ref.
    return () => cancelIdleCallback(idleId);
  }, [isReady, screenName]);
}
