import { asc } from 'drizzle-orm';
import { heldReplica } from '#replica/heldReplica';
import { mapRows, NO_MAPPED_ROWS, type MappedRows } from '#replica/mapRows';
import { rowDb } from '#replica/rowDb';
import { useTableRead } from '#replica/useLiveRows';
import type { DislikedFood } from './domain/dislikedFood';
import {
  DISLIKED_FOOD_TABLE,
  dislikedFoodRows,
  type DislikedFoodRow,
} from './dislikedFoodRows.generated';

const toDislikedFood = ({ food }: DislikedFoodRow): DislikedFood => ({
  id: food.id,
  name: food.name,
  displayNames: food.displayNames,
});

/** The foods the person doesn't like, oldest first, live. */
export function useDislikedFoods(): readonly DislikedFood[] {
  return useTableRead<MappedRows<DislikedFood>>(
    heldReplica(),
    DISLIKED_FOOD_TABLE.name,
    'disliked-foods',
    (store, previous) =>
      mapRows(
        rowDb(store)
          .select()
          .from(dislikedFoodRows)
          .orderBy(asc(dislikedFoodRows.createdAt), asc(dislikedFoodRows.id))
          .all(),
        previous,
        toDislikedFood,
      ),
    NO_MAPPED_ROWS,
  ).values;
}
