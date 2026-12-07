import { ApolloClient, ApolloLink, gql } from '@apollo/client';
import { makeCache } from '#apollo/cache';
import { APOLLO_DEFAULT_OPTIONS } from '#apollo/defaultOptions';
import {
  registerApolloClient,
  clearApolloClient,
} from '#apollo/clientRegistry';
import { refreshUnitVocabulary } from '#apollo/offlineQueue/refreshUnitVocabulary';
import { asAbbreviation } from '#/test-utils/fixtures/unitLabels';
import { seedQuery } from '#/test-utils/apolloMockProvider';

const mockSetCachedUnits = jest.fn();
const mockSetLastUnitsFetchedAt = jest.fn();
jest.mock('#store', () => ({
  useStore: {
    getState: () => ({
      setCachedUnits: mockSetCachedUnits,
      setLastUnitsFetchedAt: mockSetLastUnitsFetchedAt,
    }),
  },
}));

const UNIT_FRAGMENT = gql`
  fragment RetiredUnit on Unit {
    id
    symbol
    name
  }
`;

const UNITS_QUERY = gql`
  query CachedUnits {
    units {
      id
      symbol
      name
    }
  }
`;

/**
 * The repair that makes a stale unit reference resolvable must not destroy what
 * the retry reads. A retired unit reached only through an evicted root field is
 * the whole case: the queued write names its id, and the sync builder reads the
 * cached row for the symbol the server re-resolves from.
 */
describe('refreshUnitVocabulary keeps what the retry needs', () => {
  const seed = () => {
    const cache = makeCache();
    seedQuery(cache, {
      query: UNITS_QUERY,
      data: {
        units: [
          asAbbreviation({
            __typename: 'Unit',
            id: 'unit-retired',
            symbol: 'tbsp',
            name: 'Tablespoon',
          }),
        ],
      },
    });
    registerApolloClient(
      new ApolloClient({
        cache,
        link: ApolloLink.empty(),
        defaultOptions: APOLLO_DEFAULT_OPTIONS,
      }),
    );
    return cache;
  };

  afterEach(() => clearApolloClient());

  it('leaves the retired unit readable after the refresh', () => {
    const cache = seed();

    refreshUnitVocabulary();

    expect(
      cache.readFragment({
        id: 'Unit:unit-retired',
        fragment: UNIT_FRAGMENT,
        fragmentName: 'RetiredUnit',
      }),
    ).toMatchObject({ id: 'unit-retired', symbol: 'tbsp' });
  });

  it('still sends the next unit lookup to the network', () => {
    const cache = seed();

    refreshUnitVocabulary();

    expect(cache.readQuery({ query: UNITS_QUERY })).toBeNull();
    expect(mockSetCachedUnits).toHaveBeenCalledWith([]);
    expect(mockSetLastUnitsFetchedAt).toHaveBeenCalledWith(0);
  });
});
