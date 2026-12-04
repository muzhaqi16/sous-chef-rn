import { asc, count, eq, inArray } from 'drizzle-orm';
import {
  storageLocationRows,
  type StorageLocationRow,
} from '#entities/home/homeRows.generated';
import { pantryItemRows } from '#entities/pantryItem/pantryRows.generated';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';

/** A home's location as the device holds it, with what the rows derive. */
export type HeldLocation = StorageLocationRow & {
  /** The stacks held in it, in any of the home's pantries. */
  itemCount: number;
  /** Its parent's name, as the parent's row holds it. */
  parentName: string | null;
};

/** A home's locations in their order, each counting the stacks held in it. */
export function readHeldLocations(
  store: RowStore,
  homeId: string,
): HeldLocation[] {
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
  return locations.map(location => ({
    ...location,
    itemCount: counts.get(location.id) ?? 0,
    parentName: location.parentLocation
      ? names.get(location.parentLocation.id) ?? null
      : null,
  }));
}
