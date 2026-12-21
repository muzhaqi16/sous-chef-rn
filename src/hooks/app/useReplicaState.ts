import { useSyncExternalStore } from 'react';
import {
  replicaUnavailable,
  resetReplicaStore,
  retryReplica,
  watchReplicaAvailability,
} from '#hooks/data/replicaState';
import { deletePhoneData } from '#services/auth/deviceProfile';
import { useUsesWithoutAccount } from '#store/useAppStore';

/**
 * Whether the device's store for lists, pantries and homes failed to open, so
 * their screens cannot show, and the two ways to open it again. Without an
 * account clearing it asks first and starts over, as no server could send the
 * rows again.
 */
export function useReplicaState() {
  const unavailable = useSyncExternalStore(
    watchReplicaAvailability,
    replicaUnavailable,
  );
  const withoutAccount = useUsesWithoutAccount();
  return {
    unavailable,
    retry: retryReplica,
    reset: withoutAccount ? deletePhoneData : resetReplicaStore,
  };
}
