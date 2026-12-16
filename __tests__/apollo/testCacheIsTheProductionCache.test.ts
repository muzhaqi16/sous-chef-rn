/**
 * The cache a test gets by default is `makeCache()`: the app's type policies
 * and the generated `possibleTypes`, which a bare `InMemoryCache` lacks
 * (`no-restricted-syntax`'s `bareInMemoryCache` keeps suites off one). Each
 * case is a behaviour only the production cache has, however it is composed.
 */
import { gql, type TypedDocumentNode } from '@apollo/client';
import { PriceBasis } from '#graphql/generated/schemaTypes';
import {
  seedCache,
  seedFragment,
  seedQuery,
} from '#/test-utils/apolloMockProvider';

const USUAL: TypedDocumentNode<{
  __typename: 'Item';
  version: number;
  id: string;
  householdPriceSummary: {
    __typename: 'HouseholdPriceSummary';
    usual: {
      __typename: 'HouseholdUsualPrice';
      basis: PriceBasis;
      medianPrice: {
        __typename: 'CurrencyAmount';
        amount: number;
        currencyCode: string;
      };
    } | null;
  };
}> = gql`
  fragment UsualProbe on Item {
    __typename
    version
    id
    householdPriceSummary(homeId: "home-1") {
      __typename
      usual {
        __typename
        basis
        medianPrice {
          __typename
          amount
          currencyCode
        }
      }
    }
  }
`;

const ERROR_RESULT: TypedDocumentNode<{
  probe: { __typename: string; code?: string; message?: string } | null;
}> = gql`
  query ErrorProbe {
    probe {
      __typename
      ... on Error {
        code
        message
      }
    }
  }
`;

describe('the default test cache is the production cache', () => {
  it('runs a type policy the bare cache does not have', () => {
    // `HouseholdPriceSummary` and `HouseholdUsualPrice` merge: a read of the
    // usual in a second shape joins the one stored. A bare cache has no such
    // policy, so the second write replaces the object and the first's fields
    // are gone.
    const cache = seedCache([]);
    const id = cache.identify({ __typename: 'Item', version: 1, id: 'probe' });
    seedFragment(cache, {
      id,
      fragment: USUAL,
      data: {
        __typename: 'Item',
        version: 1,
        id: 'probe',
        householdPriceSummary: {
          __typename: 'HouseholdPriceSummary',
          usual: {
            __typename: 'HouseholdUsualPrice',
            basis: PriceBasis.PerKg,
            medianPrice: {
              __typename: 'CurrencyAmount',
              amount: 7.69,
              currencyCode: 'USD',
            },
          },
        },
      },
    });

    seedFragment(cache, {
      id,
      fragment: gql`
        fragment UsualBasisOnly on Item {
          __typename
          version
          id
          householdPriceSummary(homeId: "home-1") {
            __typename
            usual {
              __typename
              basis
            }
          }
        }
      `,
      data: {
        __typename: 'Item',
        version: 1,
        id: 'probe',
        householdPriceSummary: {
          __typename: 'HouseholdPriceSummary',
          usual: { __typename: 'HouseholdUsualPrice', basis: PriceBasis.PerKg },
        },
      },
    });

    const stored = cache.readFragment({ id, fragment: USUAL });
    // Key PRESENCE: a bare cache's replace leaves no `medianPrice` at all,
    // and the read then comes back incomplete rather than null.
    expect(stored?.householdPriceSummary.usual).toMatchObject({
      medianPrice: { amount: 7.69, currencyCode: 'USD' },
    });
  });

  it('matches an interface fragment, so a refusal keeps its code', () => {
    // `possibleTypes` lets `... on Error` match a `ForbiddenError`; without it
    // Apollo drops `code`, and a screen reading an error code sees nothing.
    const cache = seedCache([]);
    seedQuery(cache, {
      query: ERROR_RESULT,
      data: {
        probe: {
          __typename: 'ForbiddenError',
          code: 'FORBIDDEN',
          message: 'nope',
        },
      },
    });

    const read = cache.readQuery({ query: ERROR_RESULT });

    expect(read?.probe?.code).toBe('FORBIDDEN');
  });
});
