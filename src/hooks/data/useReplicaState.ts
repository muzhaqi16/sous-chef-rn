import { useSyncExternalStore } from 'react';
import { feedEngine } from '#apollo/feed/feedEngine';
import { reopenReplica, resetReplica } from '#replica/localReplica';
import { replicaStatus, watchReplicaStatus } from '#replica/replicaStatus';

// A store opened late holds nothing the feed read meanwhile, so it reads now.
function retry(): void {
  if (reopenReplica()) feedEngine.catchUp();
}

function reset(): void {
  if (resetReplica()) feedEngine.catchUp();
}

/**
 * Whether the device's store for lists, pantries and homes failed to open, so
 * their screens cannot show, and the two ways to open it again.
 */
export function useReplicaState() {
  const status = useSyncExternalStore(watchReplicaStatus, replicaStatus);
  return { unavailable: status === 'failed', retry, reset };
}
