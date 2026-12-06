import { asc, ne } from 'drizzle-orm';
import { homeRows } from '#entities/home/homeRows.generated';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import { useStore } from '#store/index';

/** The first held home other than `homeId`, as the homes list orders them. */
const nextHeldHome = (homeId: string): string | null => {
  const store = heldReplica();
  return store
    ? rowDb(store)
        .select({ id: homeRows.id })
        .from(homeRows)
        .where(ne(homeRows.id, homeId))
        .orderBy(asc(homeRows.createdAt), asc(homeRows.id))
        .limit(1)
        .get()?.id ?? null
    : null;
};

/**
 * Clears every pick that may name what a home that left the device held. Returns the home selected in its place, or null when the
 * selection stayed. The change feed calls it, so it announces nothing.
 */
export function dropHome(homeId: string): string | null {
  const store = useStore.getState();
  if (store.selectedHomeId !== homeId) return null;

  const nextHomeId = nextHeldHome(homeId);
  store.setSelectedHomeId(nextHomeId);
  store.setSelectedPantryId(null);
  store.setSelectedShoppingListId(null);
  store.setSelectedMealPlanId(null);
  return nextHomeId;
}
