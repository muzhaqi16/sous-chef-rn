import { asc, eq } from 'drizzle-orm';
import { feedEngine } from '#apollo/feed/feedEngine';
import { queueStore } from '#apollo/offlineQueue/queueStore';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { heldReplica } from '#replica/heldReplica';
import { holdsKind, REACH_TABLE, reachOf } from '#replica/localReplica';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import { useTableRead } from '#replica/useLiveRows';
import {
  mealPlanItemRows,
  type MealPlanItemRow,
} from './mealPlanRows.generated';
import { useFeedStalled } from '#hooks/data/feedState';

// A position's kind is the feed's string.
export const MEAL_PLAN_KIND: string = SyncScopeKind.MealPlan;
export const MEAL_TEMPLATE_KIND: string = SyncScopeKind.MealTemplate;

/** Asks the feed again for what it has not read, loading while it does. */
export const readAgain = async () => {
  feedEngine.retry();
};

/**
 * A read of a kind's root table, answered only once every scope of that kind
 * the person reaches is held: short of that, an absent one is not one gone, so
 * nothing is answered, loading while the server can be reached.
 */
export function useHeldRoots<T>(
  table: string,
  kind: string,
  read: (store: RowStore, previous: T | undefined) => T,
  { active, offline }: { active: boolean; offline: boolean },
) {
  const store = heldReplica();
  const stalled = useFeedStalled();
  const held = useTableRead(
    store,
    [table, REACH_TABLE],
    `${kind}-held`,
    open => holdsKind(open, kind),
    false,
  );
  const rows = useTableRead<T | undefined>(
    active && held ? store : null,
    table,
    `${kind}-all`,
    read,
    undefined,
  );
  return {
    rows: active ? rows : undefined,
    loading: active && !held && !offline && !stalled,
    refetch: readAgain,
  };
}

/**
 * Whether `id` is gone from the person's reach: not held, the reach is read and
 * leaves it out, and no create of it waits to be sent.
 */
export function useOutOfReach(
  kind: string,
  id: string | null,
  held: boolean,
): boolean {
  const reach = useTableRead(
    heldReplica(),
    REACH_TABLE,
    `${kind}-reach`,
    open => reachOf(open, kind),
    null,
  );
  return (
    !!id &&
    !held &&
    reach !== null &&
    !reach.has(id) &&
    !queueStore.holdsCreateFor(id)
  );
}

/** A plan's meals as rows, by day, then meal of the day. */
export const readPlanMeals = (
  store: RowStore,
  planId: string,
): MealPlanItemRow[] =>
  rowDb(store)
    .select()
    .from(mealPlanItemRows)
    .where(eq(mealPlanItemRows.mealPlanId, planId))
    .orderBy(
      asc(mealPlanItemRows.plannedOn),
      asc(mealPlanItemRows.mealType),
      asc(mealPlanItemRows.id),
    )
    .all();
