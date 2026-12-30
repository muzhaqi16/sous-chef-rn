import { useIsApiUnavailable } from '#store/useAppStore';
import { useRowPantryCounts } from '../offline/useRowPantry';

/**
 * A pantry's counts (every stack, expiring, expired, low on stock) from the
 * stacks the replica holds: what Today reads with the replica open. Pass null
 * with it closed.
 */
export function useHeldPantryCounts(pantryId: string | null, today: string) {
  const offline = useIsApiUnavailable();
  return useRowPantryCounts(pantryId, today, offline);
}
