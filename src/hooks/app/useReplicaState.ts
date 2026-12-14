import { useSyncExternalStore } from 'react';
import {
  replicaUnavailable,
  resetReplicaStore,
  retryReplica,
  watchReplicaAvailability,
} from '#hooks/data/replicaState';

/**
 * Whether the device's store for lists, pantries and homes failed to open, so
 * their screens cannot show, and the two ways to open it again.
 */
export function useReplicaState() {
  const unavailable = useSyncExternalStore(
    watchReplicaAvailability,
    replicaUnavailable,
  );
  return { unavailable, retry: retryReplica, reset: resetReplicaStore };
}
