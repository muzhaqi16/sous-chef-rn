import { asc } from 'drizzle-orm';
import { ACCOUNT_TABLE } from '#entities/account/accountRows.generated';
import { heldReplica } from '#replica/heldReplica';
import { heldIn } from '#replica/heldRows';
import { mapRows, NO_MAPPED_ROWS, type MappedRows } from '#replica/mapRows';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import { serverRowOf } from '#replica/serverState';
import { useTableRead } from '#replica/useLiveRows';
import { useServerChange } from '#replica/useServerChange';
import { useUserId } from '#store/useAppStore';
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

/** The rows held, oldest first. */
const readRows = (store: RowStore): DislikedFoodRow[] =>
  rowDb(store)
    .select()
    .from(dislikedFoodRows)
    .orderBy(asc(dislikedFoodRows.createdAt), asc(dislikedFoodRows.id))
    .all();

/** The foods the person doesn't like, oldest first, read once with no watcher. */
export function dislikedFoodsNow(): readonly DislikedFood[] {
  const store = heldReplica();
  return store ? readRows(store).map(toDislikedFood) : [];
}

/** The foods the person doesn't like, oldest first, live. */
export function useDislikedFoods(): readonly DislikedFood[] {
  return useTableRead<MappedRows<DislikedFood>>(
    heldReplica(),
    DISLIKED_FOOD_TABLE.name,
    'disliked-foods',
    (store, previous) => mapRows(readRows(store), previous, toDislikedFood),
    NO_MAPPED_ROWS,
  ).values;
}

/**
 * The foods the server holds as disliked, by id; null before the account is
 * held. Never the whole rows: the server stamps its own day on a dislike.
 */
function serverDislikesOf(
  store: RowStore,
  userId: string | null,
): string | null {
  if (!userId || !serverRowOf(store, ACCOUNT_TABLE, userId)) return null;
  const itemIds = heldIn(store, [DISLIKED_FOOD_TABLE]).flatMap(
    ({ id }) => serverRowOf(store, DISLIKED_FOOD_TABLE, id)?.itemId ?? [],
  );
  return JSON.stringify(itemIds.sort());
}

/**
 * Runs `onChange` once the server holds other disliked foods for the person,
 * by this device's write or another's.
 */
export function useServerDislikesChange(onChange: () => void): void {
  const userId = useUserId() ?? null;
  const dislikes = useTableRead(
    heldReplica(),
    [ACCOUNT_TABLE.name, DISLIKED_FOOD_TABLE.name],
    `server-dislikes:${userId ?? ''}`,
    open => serverDislikesOf(open, userId),
    null,
  );
  useServerChange(dislikes, onChange);
}
