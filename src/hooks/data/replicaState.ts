import { feedEngine } from '#apollo/feed/feedEngine';
import { reopenReplica, resetReplica } from '#replica/localReplica';
import { replicaStatus, watchReplicaStatus } from '#replica/replicaStatus';

/**
 * Whether the device's store for lists, pantries and homes failed to open, so
 * their screens cannot show.
 */
export const replicaUnavailable = (): boolean => replicaStatus() === 'failed';

/** Calls `onChange` whenever the store opens or fails to; returns the stop. */
export function watchReplicaAvailability(onChange: () => void): () => void {
  return watchReplicaStatus(onChange);
}

// A store opened late holds nothing the feed read meanwhile, so it reads now.
export function retryReplica(): void {
  if (reopenReplica()) feedEngine.catchUp();
}

/** Removes the store's file and opens it again, reading every scope anew. */
export function resetReplicaStore(): void {
  if (resetReplica()) feedEngine.catchUp();
}
