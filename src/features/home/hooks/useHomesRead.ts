import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { useUserId } from '#store/useAppStore';
import { useRowHomes } from '../offline/useRowHomes';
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
  return useRowHomes({ active: !skip, userId, defaultHomeId, offline });
}
