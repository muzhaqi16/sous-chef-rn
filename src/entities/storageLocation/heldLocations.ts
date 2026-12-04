import {
  STORAGE_LOCATION_TABLE,
  type StorageLocationRow,
} from '#entities/home/homeRows.generated';
import { PANTRY_ITEM_TABLE } from '#entities/pantryItem/pantryRows.generated';
import type { RowStore } from '#replica/rowStore';
import { decodeRow } from '#replica/rowTables';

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
  const locations = store
    .read(
      `SELECT * FROM ${STORAGE_LOCATION_TABLE.name} WHERE homeId = ? ORDER BY sortOrder, name, id`,
      [homeId],
    )
    .map(row => decodeRow(STORAGE_LOCATION_TABLE, row));
  const names = new Map(locations.map(({ id, name }) => [id, name]));
  const counts = new Map(
    store
      .read(
        `SELECT storageLocationId AS id, COUNT(*) AS n FROM ${PANTRY_ITEM_TABLE.name} WHERE storageLocationId IN (SELECT id FROM ${STORAGE_LOCATION_TABLE.name} WHERE homeId = ?) GROUP BY storageLocationId`,
        [homeId],
      )
      .map(({ id, n }) => [String(id), Number(n)]),
  );
  return locations.map(location => ({
    ...location,
    itemCount: counts.get(location.id) ?? 0,
    parentName: location.parentLocation
      ? names.get(location.parentLocation.id) ?? null
      : null,
  }));
}
