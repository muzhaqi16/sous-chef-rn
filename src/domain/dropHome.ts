import type { ApolloCache } from '@apollo/client';
import { HOME_TABLE } from '#entities/home/homeRows.generated';
import { safeEvict } from '#apollo/utils/cacheUpdaters';
import { heldReplica } from '#replica/heldReplica';
import { useStore } from '#store/index';

/** The first held home other than `homeId`, as the homes list orders them. */
const nextHeldHome = (homeId: string): string | null => {
  const [next] =
    heldReplica()?.read(
      `SELECT id FROM ${HOME_TABLE.name} WHERE id <> ? ORDER BY createdAt, id LIMIT 1`,
      [homeId],
    ) ?? [];
  return next ? String(next.id) : null;
};

/**
 * Takes a home off the device: its cache entry and every pick that may name
 * what it holds. Returns the home selected in its place, or null when the
 * selection stayed. The change feed calls it, so it announces nothing.
 */
export function dropHome(cache: ApolloCache, homeId: string): string | null {
  safeEvict(cache, 'Home', homeId);

  const store = useStore.getState();
  if (store.selectedHomeId !== homeId) return null;

  const nextHomeId = nextHeldHome(homeId);
  store.setSelectedHomeId(nextHomeId);
  store.setSelectedPantryId(null);
  store.setSelectedShoppingListId(null);
  store.setSelectedMealPlanId(null);
  return nextHomeId;
}
