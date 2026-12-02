import { gql, type ApolloCache } from '@apollo/client';
import { makeCache } from '#apollo/cache';
import { seedFragment, seedQuery } from '#/test-utils/apolloMockProvider';
import { GetStorageLocationsDocument } from '#features/catalog/graphql/storageLocation.generated';
import {
  dropHomeRows,
  evictHomeRows,
  homeRowsHeld,
  listInHome,
  replaceHomeRows,
  type HomeRows,
} from '../feedRows';

const HOME = 'home-1';
const OTHER_HOME = 'home-2';

const MEMBERS = gql`
  fragment TestHomeMembers on Home {
    id
    membersConnection(first: 20) {
      totalCount
      edges {
        node {
          id
        }
      }
    }
  }
`;

const INVITES = gql`
  fragment TestHomeInvites on Home {
    id
    invitesConnection(first: 20) {
      totalCount
      edges {
        node {
          id
        }
      }
    }
  }
`;

const HOME_LOCATIONS = gql`
  fragment TestHomeLocations on Home {
    id
    storageLocationsConnection(first: 20) {
      edges {
        node {
          id
        }
      }
    }
  }
`;

const nodes = <Typename extends string>(
  ids: readonly string[],
  typename: Typename,
) => ids.map(id => ({ node: { __typename: typename, id } }));

function seedHome(
  cache: ApolloCache,
  {
    members = [],
    invites = [],
  }: { members?: string[]; invites?: string[] } = {},
): void {
  seedFragment(cache, {
    id: `Home:${HOME}`,
    fragment: MEMBERS,
    data: {
      __typename: 'Home',
      id: HOME,
      membersConnection: {
        totalCount: members.length,
        edges: nodes(members, 'Membership'),
      },
    },
  });
  seedFragment(cache, {
    id: `Home:${HOME}`,
    fragment: INVITES,
    data: {
      __typename: 'Home',
      id: HOME,
      invitesConnection: {
        totalCount: invites.length,
        edges: nodes(invites, 'HomeInvite'),
      },
    },
  });
}

function seedLocations(
  cache: ApolloCache,
  homeId: string,
  ids: readonly string[],
): void {
  seedQuery(cache, {
    query: GetStorageLocationsDocument,
    variables: { homeId },
    data: {
      home: {
        id: homeId,
        storageLocationsConnection: {
          totalCount: ids.length,
          edges: nodes(ids, 'StorageLocation'),
        },
      },
    },
  });
}

const idsIn = (connection: { edges: { node: { id: string } }[] } | undefined) =>
  connection?.edges.map(edge => edge.node.id);

const membersOf = (cache: ApolloCache) =>
  cache.readFragment<{
    membersConnection: {
      totalCount: number;
      edges: { node: { id: string } }[];
    };
  }>({ id: `Home:${HOME}`, fragment: MEMBERS })?.membersConnection;

const invitesOf = (cache: ApolloCache) =>
  idsIn(
    cache.readFragment<{
      invitesConnection: { edges: { node: { id: string } }[] };
    }>({ id: `Home:${HOME}`, fragment: INVITES })?.invitesConnection,
  );

const locationsOf = (cache: ApolloCache, homeId = HOME) =>
  cache.readQuery({ query: GetStorageLocationsDocument, variables: { homeId } })
    ?.home?.storageLocationsConnection;

/** The ids a home lists, whether or not the device holds each row whole. */
const locationIdsOf = (cache: ApolloCache, homeId = HOME) =>
  idsIn(
    cache.readFragment<{
      storageLocationsConnection: { edges: { node: { id: string } }[] };
    }>({ id: `Home:${homeId}`, fragment: HOME_LOCATIONS })
      ?.storageLocationsConnection,
  );

const placed = (cache: ApolloCache, write: (cache: ApolloCache) => void) =>
  cache.batch({ optimistic: false, update: write });

const rows = (named: Partial<HomeRows> = {}): HomeRows => ({
  members: [],
  invites: [],
  locations: [],
  ...named,
});

describe('the rows a home lists', () => {
  it('names its members, invites and locations, and no other home’s', () => {
    const cache = makeCache();
    seedHome(cache, { members: ['member-1'], invites: ['invite-1'] });
    seedLocations(cache, HOME, ['loc-1']);
    seedLocations(cache, OTHER_HOME, ['loc-9']);

    expect(homeRowsHeld(cache, HOME)).toEqual({
      members: ['member-1'],
      invites: ['invite-1'],
      locations: ['loc-1'],
    });
  });
});

describe('a member another device added', () => {
  it('leaves the list and the cache when it left', () => {
    const cache = makeCache();
    seedHome(cache, { members: ['member-1', 'member-2'] });

    placed(cache, c => dropHomeRows(c, HOME, rows({ members: ['member-2'] })));

    expect(idsIn(membersOf(cache))).toEqual(['member-1']);
    expect(membersOf(cache)?.totalCount).toBe(1);
    expect(cache.extract()).not.toHaveProperty('Membership:member-2');
  });
});

describe('an invite another device made', () => {
  it('leaves the invites and the cache once it stops pending', () => {
    const cache = makeCache();
    seedHome(cache, { invites: ['invite-1'] });

    placed(cache, c => dropHomeRows(c, HOME, rows({ invites: ['invite-1'] })));

    expect(invitesOf(cache)).toEqual([]);
    expect(cache.extract()).not.toHaveProperty('HomeInvite:invite-1');
  });
});

describe('a location another device made', () => {
  it("joins its home's list, once", () => {
    const cache = makeCache();
    seedLocations(cache, HOME, ['loc-1']);

    placed(cache, c => listInHome(c, HOME, ['loc-2', 'loc-2']));

    expect(locationIdsOf(cache)).toEqual(['loc-1', 'loc-2']);
  });

  it("joins no other home's list", () => {
    const cache = makeCache();
    seedLocations(cache, HOME, ['loc-1']);
    seedLocations(cache, OTHER_HOME, ['loc-9']);

    placed(cache, c => listInHome(c, OTHER_HOME, ['loc-8']));

    expect(locationIdsOf(cache)).toEqual(['loc-1']);
  });

  it('leaves the list and the cache when it was deleted', () => {
    const cache = makeCache();
    seedLocations(cache, HOME, ['loc-1', 'loc-2']);

    placed(cache, c => dropHomeRows(c, HOME, rows({ locations: ['loc-2'] })));

    expect(idsIn(locationsOf(cache))).toEqual(['loc-1']);
    expect(locationsOf(cache)?.totalCount).toBe(1);
    expect(cache.extract()).not.toHaveProperty('StorageLocation:loc-2');
  });
});

describe('a home read in full', () => {
  it('keeps only the rows the read holds', () => {
    const cache = makeCache();
    seedHome(cache, {
      members: ['member-1', 'member-2'],
      invites: ['invite-1'],
    });
    seedLocations(cache, HOME, ['loc-1', 'loc-2']);

    const before = homeRowsHeld(cache, HOME);

    placed(cache, c =>
      replaceHomeRows(c, HOME, {
        read: rows({ members: ['member-1'], locations: ['loc-2'] }),
        listed: rows(),
        before,
      }),
    );

    expect(idsIn(membersOf(cache))).toEqual(['member-1']);
    expect(invitesOf(cache)).toEqual([]);
    expect(idsIn(locationsOf(cache))).toEqual(['loc-2']);
    expect(cache.extract()).not.toHaveProperty('Membership:member-2');
  });

  // It came after the read, and the next pull brings it.
  it('keeps a row only the summary after it names', () => {
    const cache = makeCache();
    seedHome(cache, { members: ['member-1', 'member-2'] });

    const before = homeRowsHeld(cache, HOME);

    placed(cache, c =>
      replaceHomeRows(c, HOME, {
        read: rows({ members: ['member-1'] }),
        listed: rows({ members: ['member-1', 'member-2'] }),
        before,
      }),
    );

    expect(idsIn(membersOf(cache))).toEqual(['member-1', 'member-2']);
  });

  it('takes a location only the list before the summary named off the device', () => {
    const cache = makeCache();
    seedLocations(cache, HOME, ['loc-1', 'loc-2']);
    const before = homeRowsHeld(cache, HOME);
    // The summary's answer is the home's list.
    seedLocations(cache, HOME, ['loc-1']);

    placed(cache, c =>
      replaceHomeRows(c, HOME, {
        read: rows({ locations: ['loc-1'] }),
        listed: rows({ locations: ['loc-1'] }),
        before,
      }),
    );

    expect(idsIn(locationsOf(cache))).toEqual(['loc-1']);
    expect(cache.extract()).not.toHaveProperty('StorageLocation:loc-2');
  });

  it('keeps the list the summary answered', () => {
    const cache = makeCache();
    const before = homeRowsHeld(cache, HOME);
    seedLocations(cache, HOME, ['loc-1', 'loc-2']);

    placed(cache, c =>
      replaceHomeRows(c, HOME, {
        read: rows({ locations: ['loc-1', 'loc-2', 'loc-3'] }),
        listed: rows({ locations: ['loc-1', 'loc-2'] }),
        before,
      }),
    );

    expect(idsIn(locationsOf(cache))).toEqual(['loc-1', 'loc-2']);
  });
});

describe('a home the person has lost', () => {
  it('takes its members, invites and locations off the device', () => {
    const cache = makeCache();
    seedHome(cache, { members: ['member-1'], invites: ['invite-1'] });
    seedLocations(cache, HOME, ['loc-1']);
    seedLocations(cache, OTHER_HOME, ['loc-9']);

    placed(cache, c => evictHomeRows(c, HOME));

    const stored = cache.extract();
    expect(stored).not.toHaveProperty('Membership:member-1');
    expect(stored).not.toHaveProperty('HomeInvite:invite-1');
    expect(stored).not.toHaveProperty('StorageLocation:loc-1');
    expect(idsIn(locationsOf(cache))).toEqual([]);
    expect(idsIn(locationsOf(cache, OTHER_HOME))).toEqual(['loc-9']);
  });
});
