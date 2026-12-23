import { and, asc, count, eq, inArray } from 'drizzle-orm';
import {
  storageLocationRows,
  type StorageLocationRow,
} from '#entities/home/homeRows.generated';
import { pantryItemRows } from '#entities/pantryItem/pantryRows.generated';
import { StorageType } from '#graphql/generated/schemaTypes';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import type { StorageLocation } from './domain/storageLocation';

/** A location's row as the app reads it, with what the rows derive. */
const toStorageLocation = (
  row: StorageLocationRow,
  itemCount: number,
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
  const counts = new Map(
    db
      .select({ id: pantryItemRows.storageLocationId, n: count() })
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
      .groupBy(pantryItemRows.storageLocationId)
      .all()
      .map(({ id, n }) => [id, n]),
  );
  return locations.map(location =>
    toStorageLocation(
      location,
      counts.get(location.id) ?? 0,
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
