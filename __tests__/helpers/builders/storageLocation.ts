/** A place a home keeps food in, in the app's terms; it lands with its home (`aHome`). */
import type { StorageState } from '#entities/pantryItem/domain/pantryItem';
import type { StorageType } from '#entities/storageLocation/domain/storageLocation';
import {
  STORAGE_LOCATION_DEFAULTS,
  STORAGE_LOCATION_TABLE,
} from '#entities/home/homeRows.generated';
import { capacityRow } from '#entities/storageLocation/storageLocations';
import type { StorageLocationReadersFragment } from '#graphql/readers/storageLocationReaders.generated';

export interface StorageLocationSeed {
  id: string;
  name?: string;
  /** A pantry shelf unless said. */
  type?: StorageType;
  /** The location it sits in, of the same home. */
  parentId?: string | null;
  /** Its home's default location; not unless said. */
  isDefault?: boolean;
  /** At no set temperature unless said. */
  storageState?: StorageState | null;
  /** Its capacity, with the unit it is written in; none unless said. */
  capacity?: { value: number; unitText: string | null } | null;
  description?: string | null;
  /** Where it sorts among its siblings; 0 unless said. */
  sortOrder?: number;
  /** The server's version, which an edit sends as its lock; 1 unless said. */
  version?: number;
}

export const aStorageLocation = (
  location: StorageLocationSeed,
): StorageLocationSeed => location;

/** `location` as the API states it in home `homeId`, every field the device holds. */
export const storageLocationOnServer = (
  homeId: string,
  location: StorageLocationSeed,
): StorageLocationReadersFragment => ({
  ...STORAGE_LOCATION_DEFAULTS.fields,
  __typename: 'StorageLocation',
  id: location.id,
  version: location.version ?? 1,
  homeId,
  name: location.name ?? `Location ${location.id}`,
  type: location.type ?? 'PANTRY_SHELF',
  storageState: location.storageState ?? null,
  capacity: capacityRow(location.capacity),
  isDefault: location.isDefault ?? false,
  description: location.description ?? null,
  sortOrder: location.sortOrder ?? 0,
  parentLocation: location.parentId
    ? {
        __typename: 'StorageLocation',
        id: location.parentId,
        version: 1,
      }
    : null,
});

/** The row the feed lands for `location` as home `homeId`'s. */
export const storageLocationRow = (
  homeId: string,
  location: StorageLocationSeed,
) => ({
  table: STORAGE_LOCATION_TABLE.name,
  row: storageLocationOnServer(homeId, location),
});
