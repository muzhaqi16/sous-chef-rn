import type { ApolloCache } from '@apollo/client';
import {
  createAddToParentConnectionUpdater,
  createRemoveFromParentConnectionUpdater,
  safeEvict,
} from '#apollo/utils/cacheUpdaters';
import { writeLocalEntity } from '#apollo/utils/writeLocalEntity';
import type { CreateStorageLocationInput } from '#graphql/generated/schemaTypes';
import { StorageLocations_RowFragmentDoc } from './storageLocations.generated';
import {
  NEUTRAL_LOCAL_STORAGE_LOCATION,
  NEUTRAL_LOCAL_STORAGE_LOCATION_BY_TYPE,
} from './storageLocationRowNeutral.generated';

/** What a create states about the location, under the id it minted. */
export type LocalStorageLocation = Omit<
  CreateStorageLocationInput,
  'homeId'
> & {
  id: string;
};

/** The reference the connection writes identify a location by. */
type LocationRef = { __typename: 'StorageLocation'; id: string };

const addToHomeLocations = createAddToParentConnectionUpdater<LocationRef>(
  'Home',
  'storageLocationsConnection',
  'StorageLocation',
);
const removeFromHomeLocations = createRemoveFromParentConnectionUpdater(
  'Home',
  'storageLocationsConnection',
  'StorageLocation',
);

/**
 * Write the location a create makes, complete for every screen that reads one,
 * so it renders as a filter tab at once. A nested create names its parent, which
 * the cache completes from what it holds.
 */
export function writeLocalStorageLocation(
  cache: ApolloCache,
  input: LocalStorageLocation,
): void {
  writeLocalEntity(cache, {
    fragment: StorageLocations_RowFragmentDoc,
    fragmentName: 'storageLocations_row',
    neutral: NEUTRAL_LOCAL_STORAGE_LOCATION,
    neutralByType: NEUTRAL_LOCAL_STORAGE_LOCATION_BY_TYPE,
    known: {
      __typename: 'StorageLocation',
      id: input.id,
      name: input.name,
      type: input.type,
      color: input.color ?? null,
      temperature: input.temperature ?? null,
      description: input.description ?? null,
      isClimateControlled: input.isClimateControlled ?? false,
      capacity: input.capacity ?? null,
      capacityUnit: input.capacityUnit ?? null,
      sortOrder: input.sortOrder ?? 0,
      isDefault: input.isDefault ?? false,
      currentItemCount: 0,
      parentLocation: input.parentLocationId
        ? { __typename: 'StorageLocation', id: input.parentLocationId }
        : null,
    },
  });
}

/** Lists a location in its home's list, which every pantry of the home reads. */
export function listStorageLocation(
  cache: ApolloCache,
  id: string,
  homeId: string,
): void {
  addToHomeLocations(
    cache,
    homeId,
    { __typename: 'StorageLocation', id },
    { position: 'end' },
  );
}

/**
 * Takes a location out of its home's list; `evictItem` does nothing in a
 * layer. Without a home, only the eviction drops it.
 */
export function unlistStorageLocation(
  cache: ApolloCache,
  id: string,
  homeId: string | undefined,
  { evictItem }: { evictItem: boolean },
): void {
  if (homeId) removeFromHomeLocations(cache, homeId, id, { evictItem });
  else if (evictItem) safeEvict(cache, 'StorageLocation', id);
}
