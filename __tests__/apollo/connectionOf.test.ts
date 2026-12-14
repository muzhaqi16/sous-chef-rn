import { gql } from '@apollo/client';
import {
  connectionOf,
  typedConnectionOf,
} from '#/test-utils/fixtures/connectionOf';
import { seedQuery } from '#/test-utils/apolloMockProvider';
import { makeCache } from '#apollo/cache';

const LISTS = gql`
  query Lists {
    me {
      id
      shoppingListsConnection {
        totalCount
        pageInfo {
          hasNextPage
          endCursor
        }
        edges {
          node {
            id
            name
          }
        }
      }
    }
  }
`;

const weekly = { __typename: 'ShoppingList', id: 'sl-1', name: 'Weekly' };

describe('connectionOf', () => {
  it('builds one page of edges, counting the nodes unless told the total', () => {
    expect(
      connectionOf([weekly], { totalCount: 3, hasNextPage: true }),
    ).toEqual({
      totalCount: 3,
      pageInfo: { hasNextPage: true, endCursor: null },
      edges: [{ node: weekly }],
    });
    expect(connectionOf([]).totalCount).toBe(0);
  });

  it('round-trips through the cache when typed', () => {
    const cache = makeCache();
    const shoppingLists = typedConnectionOf('ShoppingList', [weekly], {
      endCursor: 'c1',
    });

    seedQuery(cache, {
      query: LISTS,
      data: {
        me: {
          __typename: 'User',
          id: 'user-1',
          shoppingListsConnection: shoppingLists,
        },
      },
    });

    expect(cache.readQuery({ query: LISTS })).toEqual({
      me: {
        __typename: 'User',
        id: 'user-1',
        shoppingListsConnection: {
          __typename: 'ShoppingListConnection',
          totalCount: 1,
          pageInfo: {
            __typename: 'PageInfo',
            hasNextPage: false,
            endCursor: 'c1',
          },
          edges: [{ __typename: 'ShoppingListEdge', node: weekly }],
        },
      },
    });
  });
});
