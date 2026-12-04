import { useEffect, useRef } from 'react';
import { useApolloClient } from '@apollo/client/react';
import type { ApolloClient } from '@apollo/client';
import { scheduleIdle } from '#utils/scheduleIdle';
import { useAppStore, useIsPantryQueryComplete } from '#store/useAppStore';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { errorService } from '#services/errorService';

/**
 * Warms what the host's screens read online into the cache, so it is there
 * offline. Lists, pantries, homes and meal plans are the device's rows, which
 * the feed fills, so the core names nothing; each target is the host's.
 */

export interface WarmTarget {
  name: string;
  warm: (client: ApolloClient) => Promise<unknown>;
}

/** Whether the target landed. A failure never surfaces to the user. */
async function warmOne(
  client: ApolloClient,
  target: WarmTarget,
): Promise<boolean> {
  // Plain statements only inside the try: a value block (`?.`, `??`, ternary)
  // there bails the whole function out of the React Compiler.
  try {
    await target.warm(client);
    return true;
  } catch (error) {
    errorService.reportError(error, {
      operation: `Offline tab warm: ${target.name}`,
    });
    return false;
  }
}

async function warmTabQueries(
  client: ApolloClient,
  hostTargets: readonly WarmTarget[],
): Promise<boolean> {
  const landed = await Promise.all(
    hostTargets.map(target => warmOne(client, target)),
  );
  return landed.every(Boolean);
}

const NO_HOST_TARGETS: readonly WarmTarget[] = [];

export function useOfflineTabPreloading(
  hostTargets: readonly WarmTarget[] = NO_HOST_TARGETS,
): void {
  const client = useApolloClient();
  const isOffline = useIsApiUnavailable();
  const hasInitializedHomeData = useAppStore(
    state => state.hasInitializedHomeData,
  );
  const isPantryQueryComplete = useIsPantryQueryComplete();
  const isReady = hasInitializedHomeData || isPantryQueryComplete;

  // Once per session. True while a warm runs, and a failure leaves it false, so
  // the next time the API comes back retries what did not land.
  const warmedRef = useRef(false);

  useEffect(() => {
    if (isOffline || !isReady || warmedRef.current) return;

    return scheduleIdle(() => {
      warmedRef.current = true;
      void warmTabQueries(client, hostTargets).then(landed => {
        warmedRef.current = landed;
      });
    });
  }, [client, hostTargets, isOffline, isReady]);
}
