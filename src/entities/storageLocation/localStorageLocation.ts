import { STORAGE_LOCATION_TABLE } from '#entities/home/homeRows.generated';
import type { PantryItemFields } from '#entities/pantryItem/pantryRows.generated';
import { StorageType } from '#graphql/generated/schemaTypes';
import type { RowRead } from '#replica/rowWrites';
import { generateEntityId } from '#utils/generateEntityId';

/** The location a stack row names, as it shows on that row. */
type ShownStorageLocation = NonNullable<PantryItemFields['storageLocation']>;

/**
 * A picked location, else a typed name the server will find or create under
 * an id of its own. A picked one shows as its row holds it once the edit
 * applies (`heldStorageLocation`).
 */
export function localStorageLocation(
  picked: { id: string; name: string; type: StorageType } | null | undefined,
  name: string,
): ShownStorageLocation {
  return {
    __typename: 'StorageLocation',
    id: picked?.id ?? generateEntityId(),
    name: picked?.name ?? name,
    type: picked?.type ?? StorageType.Custom,
    version: 0,
  };
}

/** A location as its home row holds it, or null for one the replica lacks. */
export function heldStorageLocation(
  read: RowRead,
  id: string,
): ShownStorageLocation | null {
  const location = read.read(STORAGE_LOCATION_TABLE, id);
  return location
    ? {
        __typename: 'StorageLocation',
        id: location.id,
        name: location.name,
        type: location.type,
        version: location.version,
      }
    : null;
}
