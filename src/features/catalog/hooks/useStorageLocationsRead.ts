import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { useRowStorageLocations } from '../offline/useRowStorageLocations';

/**
 * A home's storage locations from the replica, which counts each location's
 * stacks.
 */
export function useStorageLocationsRead(homeId: string | undefined) {
  const offline = useIsApiUnavailable();
  return useRowStorageLocations(homeId ?? null, offline);
}
