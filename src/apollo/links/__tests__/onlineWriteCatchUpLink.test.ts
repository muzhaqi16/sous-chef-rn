const mockCatchUp = jest.fn();
jest.mock('#apollo/feed/feedEngine', () => ({
  feedEngine: { catchUp: () => mockCatchUp() },
}));

import {
  ApolloClient,
  ApolloLink,
  InMemoryCache,
  gql,
  type DocumentNode,
} from '@apollo/client';
import { Observable } from 'rxjs';
import { APOLLO_DEFAULT_OPTIONS } from '#apollo/defaultOptions';
import { createOnlineWriteCatchUpLink } from '../onlineWriteCatchUpLink';

// ApolloLink.execute needs a client on its context; the canned link below
// terminates the chain, so this one never reaches the network.
const client = new ApolloClient({
  cache: new InMemoryCache(),
  link: ApolloLink.empty(),
  defaultOptions: APOLLO_DEFAULT_OPTIONS,
});

/** Drives `query` through the link with `data` as the server's answer. */
const run = (
  query: DocumentNode,
  data: Record<string, unknown> | null,
): Promise<void> =>
  new Promise((resolve, reject) => {
    const downstream = new ApolloLink(
      () =>
        new Observable(observer => {
          observer.next({ data });
          observer.complete();
        }),
    );
    ApolloLink.execute(
      ApolloLink.from([createOnlineWriteCatchUpLink(), downstream]),
      { query, variables: {} },
      { client },
    ).subscribe({ error: reject, complete: () => resolve() });
  });

const stack = { __typename: 'PantryItem', id: 'stack-1', version: 2 };

beforeEach(() => mockCatchUp.mockClear());

it('catches the feed up after an online write that names a held row', async () => {
  await run(
    gql`
      mutation ChangePantryItemUnit {
        changePantryItemUnit {
          __typename
        }
      }
    `,
    {
      changePantryItemUnit: {
        __typename: 'ChangePantryItemUnitPayload',
        pantryItem: stack,
      },
    },
  );

  expect(mockCatchUp).toHaveBeenCalledTimes(1);
});

it('asks nothing after a row write, which lands its own answer', async () => {
  await run(
    gql`
      mutation UpdatePantryItemQuantity {
        updatePantryItemQuantity {
          __typename
        }
      }
    `,
    {
      updatePantryItemQuantity: {
        __typename: 'UpdatePantryItemQuantityPayload',
        pantryItem: stack,
      },
    },
  );

  expect(mockCatchUp).not.toHaveBeenCalled();
});

it('asks nothing after a write that names no held row, or a refusal', async () => {
  const write = gql`
    mutation ChangePantryItemUnit {
      changePantryItemUnit {
        __typename
      }
    }
  `;
  await run(write, {
    changePantryItemUnit: { __typename: 'ConflictError', code: 'CONFLICT' },
  });
  await run(write, null);

  expect(mockCatchUp).not.toHaveBeenCalled();
});

it('asks nothing after a read', async () => {
  await run(
    gql`
      query GetPantryItem {
        pantryItem {
          id
        }
      }
    `,
    { pantryItem: stack },
  );

  expect(mockCatchUp).not.toHaveBeenCalled();
});
