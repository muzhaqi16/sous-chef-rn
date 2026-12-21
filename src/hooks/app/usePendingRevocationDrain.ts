import { useEffect } from 'react';
import { useIsApiOutOfReach } from '#store/useAppStore';
import { drainPendingRevocations } from '#services/auth/refreshTokenRevocation';

/**
 * Revokes the sessions that ended while the API was out of reach, on launch
 * and whenever it becomes reachable again.
 */
export function usePendingRevocationDrain(): void {
  const isOutOfReach = useIsApiOutOfReach();

  // Called even while out of reach (it no-ops then): under `inlineRequires` this
  // first call is what loads the module that registers the session-end revoke.
  useEffect(() => {
    void drainPendingRevocations();
  }, [isOutOfReach]);
}
