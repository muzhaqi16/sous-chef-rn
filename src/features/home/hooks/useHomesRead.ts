import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { useUserId } from '#store/useAppStore';
import { useHomeListings } from '#entities/home/homeData';
import { useDefaultHomeId } from './useDefaultHomeId';

/**
 * The person's homes from the replica, with each home's default, the viewer's
 * membership and the pantries held. Every reader of the homes list reads
 * through here.
 */
export function useHomesRead({ skip = false }: { skip?: boolean } = {}) {
  const userId = useUserId() ?? null;
  const defaultHomeId = useDefaultHomeId();
  const offline = useIsApiUnavailable();
  return useHomeListings({ active: !skip, userId, defaultHomeId, offline });
}
