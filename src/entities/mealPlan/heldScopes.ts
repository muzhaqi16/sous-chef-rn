import { feedEngine } from '#apollo/feed/feedEngine';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { heldReplica } from '#replica/heldReplica';
import { holdsKind, REACH_TABLE } from '#replica/localReplica';
import type { RowStore } from '#replica/rowStore';
import { useTableRead } from '#replica/useLiveRows';

// A position's kind is the feed's string.
export const MEAL_PLAN_KIND: string = SyncScopeKind.MealPlan;
export const MEAL_TEMPLATE_KIND: string = SyncScopeKind.MealTemplate;

/** Asks the feed for what changed since it last read. */
export const catchUp = async () => {
  feedEngine.catchUp();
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
    loading: active && !held && !offline,
    refetch: catchUp,
  };
}
