import {
  HOME_TABLE,
  STORAGE_LOCATION_TABLE,
} from '#entities/home/homeRows.generated';
import { PANTRY_ITEM_TABLE } from '#entities/pantryItem/pantryRows.generated';
import { readHeldLocations } from '#entities/storageLocation/heldLocations';
import type { StorageLocation } from '#entities/storageLocation/domain/storageLocation';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { holdsKind } from '#replica/localReplica';
import { REACH_TABLE } from '#replica/rowStore';
import { heldReplica } from '#replica/heldReplica';
import { useTableRead } from '#replica/useLiveRows';
import {
  heldReadLoading,
  readFeedAgain,
  useFeedStalled,
} from '#hooks/data/feedState';

// A position's kind is the feed's string.
const HOME_KIND: string = SyncScopeKind.Home;

/**
 * A home's storage locations from the replica, once every home reached is
 * held; loading before that while the server can be reached. A home not held
 * then is gone, and has none.
 */
export function useRowStorageLocations(
  homeId: string | null,
  offline: boolean,
) {
  const store = heldReplica();
  const stalled = useFeedStalled();
  const held = useTableRead(
    store,
    [HOME_TABLE.name, REACH_TABLE],
    'locations-held',
    open =>
      holdsKind(open, HOME_KIND, [
        HOME_TABLE.name,
        STORAGE_LOCATION_TABLE.name,
      ]),
    false,
  );
  const locations = useTableRead<StorageLocation[] | undefined>(
    homeId && held ? store : null,
    [STORAGE_LOCATION_TABLE.name, PANTRY_ITEM_TABLE.name],
    `locations:${homeId ?? ''}`,
    open => (homeId ? readHeldLocations(open, homeId) : undefined),
    undefined,
  );
  return {
    locations,
    loading: !!homeId && heldReadLoading({ held, offline, stalled }),
    refetch: readFeedAgain,
  };
}
