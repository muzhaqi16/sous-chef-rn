import { feedEngine } from '#apollo/feed/feedEngine';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { useRowHome } from '../offline/useRowHome';

/**
 * A home's dietary needs, each sharing member's restrictions: the home row's
 * server-computed column. `needs` is undefined until the home is held:
 * offline, a home not held never is.
 */
export function useHomeDietaryNeedsRead(homeId: string | null | undefined) {
  const offline = useIsApiUnavailable();
  const { home, notFound } = useRowHome(homeId ?? null);
  return {
    needs: home?.dietaryNeeds ?? (notFound ? [] : undefined),
    loading: !!homeId && !home && !notFound && !offline,
    refetch: () => {
      feedEngine.catchUp();
    },
  };
}
