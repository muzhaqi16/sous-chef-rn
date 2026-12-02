import { gql } from '@apollo/client';
import { makeCache } from '#apollo/cache';
import { applyDefaultHome } from '../defaultHomeCacheWrites';
import { seedFragment, seedQuery } from '#/test-utils/apolloMockProvider';

const HOMES = gql`
  query TestHomes {
    me {
      __typename
      id
      homesConnection {
        __typename
        edges {
          __typename
          node {
            __typename
            id
            isDefault
          }
        }
      }
    }
  }
`;

const HOME_FIELDS = gql`
  fragment TestHomeFields on Home {
    id
    isDefault
  }
`;

interface HomesResult {
  me: {
    homesConnection: {
      edges: Array<{ node: { id: string; isDefault: boolean } }>;
    };
  } | null;
}

const seed = (homes: Array<{ id: string; isDefault: boolean }>) => {
  const cache = makeCache();
  seedQuery(cache, {
    query: HOMES,
    data: {
      me: {
        __typename: 'User',
        id: 'user-1',
        homesConnection: {
          __typename: 'HomeConnection',
          edges: homes.map(home => ({
            __typename: 'HomeEdge',
            node: { __typename: 'Home', ...home },
          })),
        },
      },
    },
  });
  return cache;
};

const holders = (cache: ReturnType<typeof makeCache>) =>
  (
    cache.readQuery<HomesResult>({ query: HOMES })?.me?.homesConnection.edges ??
    []
  )
    .filter(edge => edge.node.isDefault)
    .map(edge => edge.node.id);

describe('applyDefaultHome', () => {
  it('moves the flag to the target', () => {
    const cache = seed([
      { id: 'home-A', isDefault: true },
      { id: 'home-B', isDefault: false },
    ]);

    applyDefaultHome(cache, 'home-B');

    expect(holders(cache)).toEqual(['home-B']);
  });

  it('writes nothing when the target is not cached, rather than clearing every holder', () => {
    const cache = seed([
      { id: 'home-A', isDefault: true },
      { id: 'home-B', isDefault: false },
    ]);

    applyDefaultHome(cache, 'home-C');

    // The account keeps the default it had; no-holder is a state the server
    // never has.
    expect(holders(cache)).toEqual(['home-A']);
  });

  it('reaches a home cached outside the connection', () => {
    const cache = seed([{ id: 'home-A', isDefault: true }]);
    seedFragment(cache, {
      id: 'Home:home-new',
      fragment: HOME_FIELDS,
      data: { __typename: 'Home', id: 'home-new', isDefault: false },
    });

    applyDefaultHome(cache, 'home-new');

    expect(holders(cache)).toEqual([]);
    expect(
      cache.readFragment<{ isDefault: boolean }>({
        id: 'Home:home-new',
        fragment: HOME_FIELDS,
      })?.isDefault,
    ).toBe(true);
  });
});

describe('applyDefaultHome retried once the target lands', () => {
  it('puts the flag on a target that arrives after the first attempt', () => {
    const cache = seed([{ id: 'home-A', isDefault: true }]);

    // First attempt: the target is not in the store at all.
    applyDefaultHome(cache, 'home-new');
    expect(holders(cache)).toEqual(['home-A']);

    // It arrives — a create's `update`, or a join's refetch.
    seedFragment(cache, {
      id: 'Home:home-new',
      fragment: HOME_FIELDS,
      data: { __typename: 'Home', id: 'home-new', isDefault: false },
    });

    applyDefaultHome(cache, 'home-new');

    expect(
      cache.readFragment<{ isDefault: boolean }>({
        id: 'Home:home-new',
        fragment: HOME_FIELDS,
      })?.isDefault,
    ).toBe(true);
    expect(holders(cache)).toEqual([]);
  });
});
