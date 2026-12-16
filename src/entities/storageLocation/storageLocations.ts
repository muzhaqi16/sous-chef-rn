import {
  STORAGE_LOCATION_DEFAULTS,
  type StorageLocationFields,
} from '#entities/home/homeRows.generated';
import type { CreateStorageLocationInput } from '#graphql/generated/schemaTypes';
import type { StorageLocationChanges } from './domain/storageLocation';

/** A capacity as a write states it: the figure, with its unit as written. */
interface StatedCapacity {
  value: number;
  unitText: string | null;
}

/** What a create states about the location, under the id it minted. */
export type LocalStorageLocation = Omit<
  CreateStorageLocationInput,
  'homeId' | 'capacity'
> & {
  id: string;
  capacity?: StatedCapacity | null;
};

/** A location's changes under the API's names: a capacity travels with its unit. */
export function locationFieldsInput<T extends StorageLocationChanges>(
  changes: T,
): Omit<T, 'capacity' | 'capacityUnitText'> & {
  capacity?: StatedCapacity | null;
} {
  const { capacity, capacityUnitText, ...fields } = changes;
  if (capacity === undefined) return fields;
  return {
    ...fields,
    capacity:
      capacity === null
        ? null
        : { value: capacity, unitText: capacityUnitText ?? null },
  };
}

/** A stated capacity as the location's row holds it; null clears it with its unit. */
export const capacityRow = (
  stated: StatedCapacity | null | undefined,
): StorageLocationFields['capacity'] =>
  stated ? { ...STORAGE_LOCATION_DEFAULTS.records.capacity, ...stated } : null;
