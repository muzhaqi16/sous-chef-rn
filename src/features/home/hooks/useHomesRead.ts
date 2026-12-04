import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { useUserId } from '#store/useAppStore';
import { useRowHomes } from '../offline/useRowHomes';
import { useDefaultHomeId } from './useDefaultHomeId';

/**
 * The person's homes from the replica, which derives each home's default and
 * the viewer's membership. Every reader of the homes list reads through here.
 */
export function useHomesRead({ skip = false }: { skip?: boolean } = {}) {
  const userId = useUserId() ?? null;
  const defaultHomeId = useDefaultHomeId();
  const offline = useIsApiUnavailable();
  return useRowHomes({ active: !skip, userId, defaultHomeId, offline });
}
