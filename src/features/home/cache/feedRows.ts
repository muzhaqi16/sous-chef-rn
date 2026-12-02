import type { ApolloCache } from '@apollo/client';
import {
  createRemoveFromParentConnectionUpdater,
  safeEvictMany,
  type ConnectionData,
} from '#apollo/utils/cacheUpdaters';
import {
  listStorageLocation,
  unlistStorageLocation,
} from '#entities/storageLocation/storageLocations';
import type { HomeFeedSnapshotQuery } from '../offline/homeFeed.generated';

type RowTypename =
  HomeFeedSnapshotQuery['syncSnapshot']['rows'][number]['__typename'];
const MEMBER: Extract<RowTypename, 'Membership'> = 'Membership';
const INVITE: Extract<RowTypename, 'HomeInvite'> = 'HomeInvite';
const LOCATION: Extract<RowTypename, 'StorageLocation'> = 'StorageLocation';

const removeMember = createRemoveFromParentConnectionUpdater(
  'Home',
  'membersConnection',
  MEMBER,
);
const removeInvite = createRemoveFromParentConnectionUpdater(
  'Home',
  'invitesConnection',
  INVITE,
);

/** The ids a home's lists of one kind hold, whichever variant lists them. */
function idsListed(
  cache: ApolloCache,
  id: string | undefined,
  field: string,
): string[] {
  const ids = new Set<string>();
  if (!id) return [];
  cache.modify({
    id,
    fields: {
      [field](existing: ConnectionData | undefined, { readField }) {
        for (const edge of existing?.edges ?? []) {
          const nodeId = readField<string>('id', edge.node);
          if (nodeId) ids.add(nodeId);
        }
        return existing;
      },
    },
  });
  return [...ids];
}

const homeRef = (cache: ApolloCache, homeId: string) =>
  cache.identify({ __typename: 'Home', id: homeId });

/** The members, invites and locations the device lists for a home. */
export interface HomeRows {
  members: string[];
  invites: string[];
  locations: string[];
}

export function homeRowsHeld(cache: ApolloCache, homeId: string): HomeRows {
  const home = homeRef(cache, homeId);
  return {
    members: idsListed(cache, home, 'membersConnection'),
    invites: idsListed(cache, home, 'invitesConnection'),
    locations: idsListed(cache, home, 'storageLocationsConnection'),
  };
}

/** Locations a page brought, into the home's list where the device holds it. */
export function listInHome(
  cache: ApolloCache,
  homeId: string,
  locationIds: readonly string[],
): void {
  for (const id of locationIds) listStorageLocation(cache, id, homeId);
}

const asRows = (typename: string, ids: readonly string[]) =>
  ids.map(id => ({ typename, id }));

/**
 * Members who left, invites that stopped pending and deleted locations: out of
 * every list of the home that names them, then the cache in one sweep.
 */
export function dropHomeRows(
  cache: ApolloCache,
  homeId: string,
  { members, invites, locations }: HomeRows,
): void {
  for (const id of members) removeMember(cache, homeId, id);
  for (const id of invites) removeInvite(cache, homeId, id);
  for (const id of locations) {
    unlistStorageLocation(cache, id, homeId, { evictItem: false });
  }
  const rows = [
    ...asRows(MEMBER, members),
    ...asRows(INVITE, invites),
    ...asRows(LOCATION, locations),
  ];
  if (rows.length > 0) safeEvictMany(cache, rows);
}

export const homeRowIds = ({ members, invites, locations }: HomeRows) => [
  ...members,
  ...invites,
  ...locations,
];

/**
 * Makes a home's rows the server's after a full read. What neither the read
 * nor the summary after it names leaves; a row only the summary names came
 * after the read, and the next pull brings it. `before` is what the lists
 * named before the summary rewrote them.
 */
export function replaceHomeRows(
  cache: ApolloCache,
  homeId: string,
  {
    read,
    listed,
    before,
  }: { read: HomeRows; listed: HomeRows; before: HomeRows },
): void {
  const now = homeRowsHeld(cache, homeId);
  const kept = new Set([...homeRowIds(read), ...homeRowIds(listed)]);
  const gone = (...lists: (readonly string[])[]) =>
    [...new Set(lists.flat())].filter(id => !kept.has(id));
  dropHomeRows(cache, homeId, {
    members: gone(before.members, now.members),
    invites: gone(before.invites, now.invites),
    locations: gone(before.locations, now.locations),
  });
}

/** Every row of a home the person has lost; its lists go with the home. */
export function evictHomeRows(cache: ApolloCache, homeId: string): void {
  dropHomeRows(cache, homeId, homeRowsHeld(cache, homeId));
}
