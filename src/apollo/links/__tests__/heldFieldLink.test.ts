import {
  ApolloClient,
  ApolloLink,
  gql,
  Observable,
  type TypedDocumentNode,
} from '@apollo/client';
import { CombinedGraphQLErrors } from '@apollo/client/errors';
import { MockLink } from '@apollo/client/testing';
import { GraphQLError, type DocumentNode } from 'graphql';
import { makeCache } from '#apollo/cache';
import { APOLLO_DEFAULT_OPTIONS } from '#apollo/defaultOptions';
import { seedQuery } from '#/test-utils/apolloMockProvider';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { isNetworkError } from '#utils/isNetworkError';
import { createHeldFieldLink } from '../heldFieldLink';

interface HeldRow {
  __typename: 'PantryItem';
  id: string;
  itemName: string;
  storageNotes: string | null;
  brand: { __typename: 'Brand'; id: string; name: string } | null;
  tags: string[];
}

const ROW: TypedDocumentNode<
  { pantryItem: HeldRow | null },
  { id: string }
> = gql`
  query HeldRow($id: ID!) {
    pantryItem(id: $id) {
      id
      itemName
      storageNotes
      brand {
        id
        name
      }
      tags
    }
  }
`;

interface HeldListEdge {
  __typename: 'ShoppingListEdge';
  cursor: string;
  node: {
    __typename: 'ShoppingList';
    id: string;
    name: string;
    description: string | null;
  };
}

type HeldList = {
  me: {
    __typename: 'User';
    id: string;
    shoppingListsConnection: {
      __typename: 'ShoppingListConnection';
      edges: HeldListEdge[];
    };
  } | null;
};

const LIST: TypedDocumentNode<HeldList> = gql`
  query HeldList {
    me {
      id
      shoppingListsConnection(first: 2) {
        edges {
          cursor
          node {
            id
            name
            description
          }
        }
      }
    }
  }
`;

const VARIABLES = { id: 'item-1' };

const HELD: HeldRow = {
  __typename: 'PantryItem',
  id: 'item-1',
  itemName: 'Milk',
  storageNotes: 'top shelf',
  brand: { __typename: 'Brand', id: 'brand-1', name: 'Good Farm' },
  tags: ['dairy'],
};

function clientAnswering(
  query: DocumentNode,
  variables: Record<string, unknown>,
  data: Record<string, unknown> | null,
  errors: GraphQLError[],
) {
  return new ApolloClient({
    cache: makeCache(),
    defaultOptions: APOLLO_DEFAULT_OPTIONS,
    link: ApolloLink.from([
      createHeldFieldLink(),
      new MockLink([
        { request: { query, variables }, result: { data, errors } },
      ]),
    ]),
  });
}

const failed = (path: (string | number)[]) =>
  new GraphQLError('Could not resolve', { path });

const shown = (client: ApolloClient) =>
  client.cache.readQuery({
    query: ROW,
    variables: VARIABLES,
    optimistic: false,
  })?.pantryItem;

const fetchRow = (client: ApolloClient) =>
  client.query({
    query: ROW,
    variables: VARIABLES,
    fetchPolicy: 'network-only',
  });

describe('a partial answer', () => {
  it('keeps a field that failed, lands the rest, and still reports the failure', async () => {
    const client = clientAnswering(
      ROW,
      VARIABLES,
      { pantryItem: { ...HELD, itemName: 'Oat milk', storageNotes: null } },
      [failed(['pantryItem', 'storageNotes'])],
    );
    seedQuery(client.cache, {
      query: ROW,
      variables: VARIABLES,
      data: { pantryItem: HELD },
    });

    const { error } = await fetchRow(client);

    expect(shown(client)).toMatchObject({
      itemName: 'Oat milk',
      storageNotes: 'top shelf',
    });
    expect(error).toBeDefined();
  });

  it('keeps a record a failure below it nulled', async () => {
    const client = clientAnswering(
      ROW,
      VARIABLES,
      { pantryItem: { ...HELD, itemName: 'Oat milk', brand: null } },
      [failed(['pantryItem', 'brand', 'name'])],
    );
    seedQuery(client.cache, {
      query: ROW,
      variables: VARIABLES,
      data: { pantryItem: HELD },
    });

    await fetchRow(client);

    expect(shown(client)).toMatchObject({
      itemName: 'Oat milk',
      brand: { id: 'brand-1', name: 'Good Farm' },
    });
  });

  it('matches a connection’s row by its node, wherever the answer put it', async () => {
    const edge = (
      id: string,
      description: string | null,
      name = id,
    ): HeldListEdge => ({
      __typename: 'ShoppingListEdge',
      cursor: id,
      node: { __typename: 'ShoppingList', id, name, description },
    });
    const connection = (...edges: HeldListEdge[]): HeldList => ({
      me: {
        __typename: 'User',
        id: 'user-1',
        shoppingListsConnection: {
          __typename: 'ShoppingListConnection',
          edges,
        },
      },
    });
    const client = clientAnswering(
      LIST,
      {},
      connection(edge('b', null, 'B moved'), edge('a', 'a')),
      [
        failed([
          'me',
          'shoppingListsConnection',
          'edges',
          0,
          'node',
          'description',
        ]),
      ],
    );
    seedQuery(client.cache, {
      query: LIST,
      data: connection(edge('a', 'a'), edge('b', 'held')),
    });

    await client.query({ query: LIST, fetchPolicy: 'network-only' });

    const answered = client.cache.readQuery({
      query: LIST,
      optimistic: false,
    });
    expect(
      answered?.me?.shoppingListsConnection.edges.find(
        ({ node }) => node.id === 'b',
      )?.node,
    ).toMatchObject({ name: 'B moved', description: 'held' });
  });

  it('lands as it came when the device holds no complete copy', async () => {
    const client = clientAnswering(
      ROW,
      VARIABLES,
      { pantryItem: { ...HELD, storageNotes: null } },
      [failed(['pantryItem', 'storageNotes'])],
    );

    await fetchRow(client);

    expect(shown(client)?.storageNotes).toBeNull();
  });

  it('leaves an answer with no failure alone', async () => {
    const client = clientAnswering(
      ROW,
      VARIABLES,
      { pantryItem: { ...HELD, storageNotes: null } },
      [],
    );
    seedQuery(client.cache, {
      query: ROW,
      variables: VARIABLES,
      data: { pantryItem: HELD },
    });

    await fetchRow(client);

    expect(shown(client)?.storageNotes).toBeNull();
  });
});

const NO_ANSWER = new NetworkRequestError('Network request failed');

type Outcome = ApolloLink.Result | Error;

const FAILURES: [string, Outcome][] = [
  ['gets no answer', NO_ANSWER],
  [
    'is answered with an error and no data',
    { data: null, errors: [{ message: 'Server fault' }] },
  ],
  ['is refused before it runs', { errors: [{ message: 'Server fault' }] }],
];

/** A client asking a server that gives `outcomes` in turn, each a moment later. */
function clientGetting(...outcomes: Outcome[]) {
  const left = [...outcomes];
  const server = new ApolloLink(
    () =>
      new Observable<ApolloLink.Result>(observer => {
        const outcome = left.shift();
        queueMicrotask(() => {
          if (outcome instanceof Error) return observer.error(outcome);
          if (outcome) observer.next(outcome);
          observer.complete();
        });
      }),
  );
  return new ApolloClient({
    cache: makeCache(),
    defaultOptions: APOLLO_DEFAULT_OPTIONS,
    link: ApolloLink.from([createHeldFieldLink(), server]),
  });
}

const holding = (client: ApolloClient) => {
  seedQuery(client.cache, {
    query: ROW,
    variables: VARIABLES,
    data: { pantryItem: HELD },
  });
  return client;
};

describe('a read that fails', () => {
  it.each(FAILURES)(
    'goes on showing what the device holds when it %s, until the server answers',
    async (_, failure) => {
      const client = holding(
        clientGetting(failure, {
          data: { pantryItem: { ...HELD, itemName: 'Oat milk' } },
        }),
      );
      const query = client.watchQuery({ query: ROW, variables: VARIABLES });
      const names: unknown[] = [];
      const watching = query.subscribe(({ data }) => {
        names.push(data?.pantryItem?.itemName);
      });

      const kept = await query.refetch();
      expect(kept).toMatchObject({
        data: { pantryItem: { itemName: 'Milk' } },
        error: expect.any(Error),
      });

      const answered = await query.refetch();
      watching.unsubscribe();
      expect(answered.error).toBeUndefined();
      expect(new Set(names)).toEqual(new Set(['Milk', 'Oat milk']));
    },
  );

  it('still says that no answer came', async () => {
    const { error } = await fetchRow(holding(clientGetting(NO_ANSWER)));

    expect(CombinedGraphQLErrors.is(error)).toBe(true);
    expect(isNetworkError(error)).toBe(true);
  });

  it.each(FAILURES)(
    'has no data when it %s and the device holds no complete copy',
    async (_, failure) => {
      const { data, error } = await fetchRow(clientGetting(failure));

      expect(data ?? null).toBeNull();
      expect(error).toBeDefined();
    },
  );

  it.each(FAILURES)(
    'is not answered with the list it continues when it is a page and %s',
    async (_, failure) => {
      const { data, error } = await holding(clientGetting(failure)).query({
        query: ROW,
        variables: VARIABLES,
        fetchPolicy: 'network-only',
        context: { page: true },
      });

      expect(data ?? null).toBeNull();
      expect(error).toBeDefined();
    },
  );

  it('stays cancelled when its reader left', async () => {
    const cancelled = Object.assign(new Error('Aborted'), {
      name: 'AbortError',
    });

    const { data, error } = await fetchRow(holding(clientGetting(cancelled)));

    expect(data ?? null).toBeNull();
    expect(error).toBe(cancelled);
  });
});
