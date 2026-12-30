import { and, asc, eq, inArray } from 'drizzle-orm';
import {
  storageLocationRows,
  type StorageLocationRow,
} from '#entities/home/homeRows.generated';
import { hasRunOut } from '#entities/pantryItem/domain/stockDisplay';
import { pantryItemRows } from '#entities/pantryItem/pantryRows.generated';
import { StorageType } from '#graphql/generated/schemaTypes';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import type { StorageLocation } from './domain/storageLocation';

type StackCounts = Pick<StorageLocation, 'itemCount' | 'runOutCount'>;

const NO_STACKS: StackCounts = { itemCount: 0, runOutCount: 0 };

/** A location's row as the app reads it, with what the rows derive. */
const toStorageLocation = (
  row: StorageLocationRow,
  { itemCount, runOutCount }: StackCounts,
  parentName: string | null,
): StorageLocation => ({
  id: row.id,
  homeId: row.homeId,
  name: row.name,
  type: row.type,
  isDefault: row.isDefault,
  storageState: row.storageState,
  description: row.description,
  color: row.color,
  capacity: row.capacity?.value ?? null,
  capacityUnitText: row.capacity?.unitText ?? null,
  isClimateControlled: row.isClimateControlled,
  sortOrder: row.sortOrder,
  parentLocation: row.parentLocation && { id: row.parentLocation.id },
  parentName,
  itemCount,
  runOutCount,
});

/** A home's locations in their order, each counting the stacks held in it. */
export function readHeldLocations(
  store: RowStore,
  homeId: string,
): StorageLocation[] {
  const db = rowDb(store);
  const ofHome = eq(storageLocationRows.homeId, homeId);
  const locations = db
    .select()
    .from(storageLocationRows)
    .where(ofHome)
    .orderBy(
      asc(storageLocationRows.sortOrder),
      asc(storageLocationRows.name),
      asc(storageLocationRows.id),
    )
    .all();
  const names = new Map(locations.map(({ id, name }) => [id, name]));
  const counts = new Map<string | null, StackCounts>();
  const kept = db
    .select({
      locationId: pantryItemRows.storageLocationId,
      held: pantryItemRows.heldQuantity,
    })
    .from(pantryItemRows)
    .where(
      inArray(
        pantryItemRows.storageLocationId,
        db
          .select({ id: storageLocationRows.id })
          .from(storageLocationRows)
          .where(ofHome),
      ),
    )
    .all();
  for (const { locationId, held } of kept) {
    const { itemCount, runOutCount } = counts.get(locationId) ?? NO_STACKS;
    const isOut = hasRunOut({ heldQuantity: held.value });
    counts.set(locationId, {
      itemCount: itemCount + (isOut ? 0 : 1),
      runOutCount: runOutCount + (isOut ? 1 : 0),
    });
  }
  return locations.map(location =>
    toStorageLocation(
      location,
      counts.get(location.id) ?? NO_STACKS,
      location.parentLocation
        ? names.get(location.parentLocation.id) ?? null
        : null,
    ),
  );
}

/** The home's freezer, when it has exactly one. */
export function onlyFreezerOf(
  store: RowStore,
  homeId: string,
): Pick<StorageLocation, 'id' | 'name'> | null {
  const [freezer, another] = rowDb(store)
    .select({ id: storageLocationRows.id, name: storageLocationRows.name })
    .from(storageLocationRows)
    .where(
      and(
        eq(storageLocationRows.homeId, homeId),
        eq(storageLocationRows.type, StorageType.Freezer),
      ),
    )
    .limit(2)
    .all();
  return freezer && !another ? freezer : null;
}
