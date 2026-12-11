/**
 * The cache a test gets by default is the cache the app ships.
 *
 * **The migration is done.** Every user of the helper now gets the production
 * cache, and `no-restricted-syntax`'s `bareInMemoryCache` (a ban on `new InMemoryCache()`
 * in tests) keeps it that way. The history below is why the guard
 * exists, not work outstanding.
 *
 * A bare `InMemoryCache` is not a substitute for it. Production
 * builds `makeCache()` — 1014 lines: 16 `typePolicies` carrying 15 merge
 * functions, 6 read functions, 9 `merge: true` / `merge: false` directives, and
 * the generated `possibleTypes`. None of that loads in a bare instance, and a
 * rule that is not loaded cannot be tested — so 143 of the 154 files using the
 * helper ran an engine the app does not ship. The suite stayed green through
 * defects the policies would have caught, and through one case where it learned
 * the WRONG behaviour from the substitute.
 *
 * That case is the second test below. Without `possibleTypes`, an
 * `... on Error { code }` inline fragment does not match, Apollo drops `code`,
 * and the app falls back to generic copy — so a screen test asserted a generic
 * error message that a real user would never see, and asserted it successfully
 * for years. `SearchResults.test.tsx` now asserts the localized field copy that
 * refusal actually produces.
 *
 * **Only BEHAVIOURAL assertions live here**: they check what the cache DOES, so
 * they survive a refactor of how `makeCache` is composed. The structural half —
 * who may build a bare cache — is the lint rule, which runs on every staged
 * test rather than only under a full `npm test`.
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
    // The defect this file exists for. `possibleTypes` is what lets
    // `... on Error` match a `ForbiddenError`; without it Apollo cannot tell,
    // drops `code`, and every screen reading an error code sees nothing.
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
