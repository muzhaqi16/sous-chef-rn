import { makeCache } from '#apollo/cache';
import {
  ErrorCode,
  type AddItemsToShoppingListInput,
} from '#graphql/generated/schemaTypes';
import { AddItemToShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { addItemToShoppingListWrite } from '#features/shoppingList/offline/localWrites';
import { errorService } from '#services/errorService';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { pendingWritesOf } from '#apollo/pendingWrites/pendingWrites';
import { createShoppingListRow } from '#entities/shoppingList/createShoppingListRow';
import {
  heldLine,
  heldLineIds,
  heldList,
  holdListsInReplica,
  landLists,
} from '#/test-utils/fixtures/shoppingListFixtures';
import { attachReplicaForSeeds } from '#/test-utils/listRowSeed';

jest.mock('#services/errorService');

holdListsInReplica();

/** A client whose writes show in the rows, over `list-1` holding two lines. */
function seededCache() {
  const cache = makeCache();
  attachReplicaForSeeds(cache);
  landLists([
    {
      __typename: 'ShoppingList',
      id: 'list-1',
      totalItems: 2,
      completedItems: 1,
      remainingItems: 1,
      completionRate: 50,
    },
  ]);
  return cache;
}

const listCounts = () => heldList('list-1');

const rowIds = () => heldLineIds('list-1', false);

// A typed name, under the item id its door minted.
const TYPED_MILK = { inline: { id: 'item-minted', name: 'Milk' } };

function create(
  cache: ReturnType<typeof makeCache>,
  answer: { data?: unknown; error?: unknown } | Error,
) {
  const send = jest.fn(() =>
    answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer),
  );
  const created = createShoppingListRow(cache, {
    listId: 'list-1',
    row: { itemName: 'Milk' },
    line: { item: TYPED_MILK },
    send,
    write: addItemToShoppingListWrite,
    fallback: 'Could not add it',
  });
  return { created, send };
}

describe('createShoppingListRow', () => {
  beforeEach(() => jest.clearAllMocks());

  it('sends the minted line local-first under the id it wrote', async () => {
    const cache = seededCache();
    const { created, send } = create(cache, {
      data: {},
    });

    await created;

    const [minted] = rowIds();
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        variables: {
          input: {
            shoppingListId: 'list-1',
            items: [{ item: TYPED_MILK, id: minted }],
          },
        },
        context: expect.objectContaining({ localFirst: true }),
      }),
    );
  });

  it('names the typed item on the row before the API answers', async () => {
    const cache = seededCache();

    const { created } = create(cache, {
      data: {},
    });
    const [minted] = rowIds();
    const named = heldLine(minted ?? '')?.item;
    await created;

    expect(named).toMatchObject({ id: 'item-minted' });
  });

  it('keeps a queued create and counts it', async () => {
    const cache = seededCache();

    const outcome = await create(cache, {
      data: {},
    }).created;

    expect(outcome).toMatchObject({ outcome: 'kept', failure: null });
    expect(rowIds()).toHaveLength(1);
    expect(listCounts()).toMatchObject({
      totalItems: 3,
      remainingItems: 2,
    });
  });

  it('names the minted row while the create is queued', async () => {
    const cache = seededCache();

    const outcome = await create(cache, {
      data: {},
    }).created;

    const [minted] = rowIds();
    expect(outcome.id).toBe(minted);
  });

  it('names the line the server folded the add into', async () => {
    const cache = seededCache();

    const outcome = await create(cache, {
      data: {
        addItemsToShoppingList: {
          __typename: 'AddItemsToShoppingListPayload',
          results: [{ item: { id: 'line-held' } }],
        },
      },
    }).created;

    expect(outcome).toMatchObject({ outcome: 'kept', id: 'line-held' });
  });

  it('names the minted row when the server kept it', async () => {
    const cache = seededCache();
    // The server answers with the id it was sent.
    const send = jest.fn(
      ({ variables }: { variables: { input: AddItemsToShoppingListInput } }) =>
        Promise.resolve({
          data: {
            addItemsToShoppingList: {
              __typename: 'AddItemsToShoppingListPayload',
              results: [
                {
                  item: { id: variables.input.items[0]?.id },
                },
              ],
            },
          },
        }),
    );

    const outcome = await createShoppingListRow<unknown>(cache, {
      listId: 'list-1',
      row: { itemName: 'Milk' },
      line: { item: TYPED_MILK },
      send,
      write: addItemToShoppingListWrite,
      fallback: 'Could not add it',
    });

    const sentId = send.mock.calls[0]?.[0].variables.input.items[0]?.id;
    expect(sentId).toEqual(expect.any(String));
    expect(outcome).toMatchObject({ outcome: 'kept', id: sentId });
  });

  it('withdraws a refused create, uncounts it, and returns the failure', async () => {
    const cache = seededCache();

    const outcome = await create(cache, {
      data: {
        addItemsToShoppingList: {
          __typename: 'ForbiddenError',
          code: ErrorCode.Forbidden,
        },
      },
    }).created;

    expect(outcome.outcome).toBe('reverted');
    expect(outcome.failure?.code).toBe(ErrorCode.Forbidden);
    expect(rowIds()).toEqual([]);
    expect(listCounts()).toMatchObject({
      totalItems: 2,
      remainingItems: 1,
    });
  });

  it('withdraws the line a batch applied while refusing it', async () => {
    const cache = seededCache();

    const outcome = await create(cache, {
      data: {
        addItemsToShoppingList: {
          __typename: 'AddItemsToShoppingListPayload',
          results: [{ item: null }],
        },
      },
    }).created;
    pendingWritesOf(cache).rebuild();

    expect(outcome).toMatchObject({
      outcome: 'reverted',
      failure: { body: 'Could not add it' },
    });
    expect(rowIds()).toEqual([]);
    expect(listCounts()?.totalItems).toBe(2);
  });

  it('reports a create that throws, and withdraws it', async () => {
    const cache = seededCache();

    const outcome = await create(cache, new Error('boom')).created;

    expect(outcome.outcome).toBe('reverted');
    expect(rowIds()).toEqual([]);
    expect(errorService.reportError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        operation: operationNameOf(AddItemToShoppingListDocument),
      }),
    );
  });
});
