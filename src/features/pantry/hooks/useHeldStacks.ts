import { UnitType } from '#graphql/generated/schemaTypes';
import { and, eq } from 'drizzle-orm';
import {
  PANTRY_ITEM_TABLE,
  pantryItemRows,
  type PantryItemRow,
} from '#entities/pantryItem/pantryRows.generated';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import { useTableRead } from '#replica/useLiveRows';
import { useRows } from '#replica/useRow';

const NO_IDS: string[] = [];

const byAge = (a: PantryItemRow, b: PantryItemRow) =>
  a.createdAt.localeCompare(b.createdAt);

/**
 * The pantry's stacks of `itemId`, live, and the two a scan's add names: the
 * one whose unit the amount starts in, and the one an add joins.
 */
export function useHeldStacks(
  pantryId: string | null | undefined,
  itemId: string,
) {
  const store = heldReplica();
  const ids = useTableRead(
    store && pantryId ? store : null,
    PANTRY_ITEM_TABLE.name,
    `held-stacks:${pantryId ?? ''}:${itemId}`,
    open =>
      rowDb(open)
        .select({ id: pantryItemRows.id })
        .from(pantryItemRows)
        .where(
          and(
            eq(pantryItemRows.pantryId, pantryId ?? ''),
            eq(pantryItemRows.itemId, itemId),
          ),
        )
        .all()
        .map(({ id }) => id),
    NO_IDS,
  );
  const stacks = useRows(PANTRY_ITEM_TABLE, ids).filter(
    (stack): stack is PantryItemRow => !!stack,
  );
  const oldestFirst = [...stacks].sort(byAge);
  // An item can be held both by the carton and in mL: the count leads.
  const seed =
    stacks.find(stack => stack.unit.type === UnitType.Count) ?? stacks[0];

  return {
    /** The unit the amount starts in; null while the pantry holds none known. */
    seedUnit: seed ? { id: seed.unit.id, type: seed.unit.type } : null,
    /**
     * The stack an add counted in `unitId` joins, as the API picks it: the
     * oldest in that unit, else the oldest held.
     */
    joinedIn: (unitId: string | null | undefined) =>
      oldestFirst.find(stack => stack.unit.id === unitId) ??
      oldestFirst[0] ??
      null,
  };
}
