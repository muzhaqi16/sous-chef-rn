import { feedEngine } from '#apollo/feed/feedEngine';
import { useIsApiUnavailable } from '#store/useAppStore';
import { useRowHome } from '../offline/useRowHome';
import { useFeedStalled } from '#hooks/data/feedState';

/**
 * A home's dietary needs, each sharing member's restrictions: the home row's
 * server-computed column, each joined to its member's row (`null` until that
 * row lands). `needs` is undefined until the home is held: offline, a home not
 * held never is.
 */
export function useHomeDietaryNeedsRead(homeId: string | null | undefined) {
  const offline = useIsApiUnavailable();
  const stalled = useFeedStalled();
  const { home, members, notFound } = useRowHome(homeId ?? null);
  const needs = home?.dietaryNeeds.map(({ membership, restrictions }) => ({
    membership: members.find(member => member.id === membership.id) ?? null,
    restrictions,
  }));
  return {
    needs: needs ?? (notFound ? [] : undefined),
    loading: !!homeId && !home && !notFound && !offline && !stalled,
    refetch: () => {
      feedEngine.retry();
    },
  };
}
