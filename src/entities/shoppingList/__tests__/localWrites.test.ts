import { gql } from '@apollo/client';
import { makeCache } from '#apollo/cache';
import { PendingWrites } from '#apollo/pendingWrites/pendingWrites';
import { readFenceOf } from '#apollo/pendingWrites/readFence';
import type { PendingWrite } from '#apollo/pendingWrites/types';
import {
  completeSeed,
  seedFragment,
  seedQuery,
} from '#/test-utils/apolloMockProvider';
import { cacheShows } from '#/test-utils/cacheWaits';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { SHOPPING_ITEMS_PAGE_SIZE } from '#features/shoppingList/hooks/shoppingItemsPage';
import {
  AddItemToShoppingListDocument,
  CreateShoppingListDocument,
  DeleteShoppingListDocument,
  GetShoppingListItemsFilteredDocument,
  MoveShoppingItemToPantryDocument,
  RemoveItemFromShoppingListDocument,
  BulkRemoveItemsFromShoppingListDocument,
  UpdateShoppingListItemDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import { Items_RowFragmentDoc } from '#entities/shoppingList/items.generated';
import {
  addRows,
  createList,
  moveToPantry,
  removeList,
  removeRows,
  updateRow,
  type AddRowsInputs,
  type CreateListInputs,
  type MoveToPantryInputs,
  type RemoveRowsInputs,
  type UpdateRowInputs,
} from '#entities/shoppingList/localWrites';

const NOW = '2026-10-30T10:00:00.000Z';
const listVariables = { id: 'list-1', first: 20, isPurchased: false };

const LIST = gql`
  fragment LocalWritesList on ShoppingList {
    totalItems
    remainingItems
  }
`;

const ROW = gql`
  fragment LocalWritesRow on ShoppingListItem {
    version
  }
`;

function setup() {
  const cache = makeCache();
  seedQuery(cache, {
    query: GetShoppingListItemsFilteredDocument,
    variables: listVariables,
    data: {
      shoppingList: {
        __typename: 'ShoppingList',
        id: 'list-1',
        version: 1,
        itemsConnection: {
          totalCount: 1,
          edges: [
            {
              cursor: 'c-held',
              node: {
                __typename: 'ShoppingListItem',
                id: 'held',
                version: 5,
                sortOrder: 'a0',
                purchaseInfo: { isPurchased: false },
              },
            },
          ],
        },
      },
    },
  });
  seedFragment(cache, {
    fragment: LIST,
    data: {
      __typename: 'ShoppingList',
      id: 'list-1',
      totalItems: 1,
      remainingItems: 1,
    },
  });
  return {
    cache,
    writes: new PendingWrites(cache, {
      AddItemToShoppingList: addRows,
      UpdateShoppingListItem: updateRow,
      RemoveItemFromShoppingList: removeRows,
      BulkRemoveItemsFromShoppingList: removeRows,
    }),
  };
}

type Setup = ReturnType<typeof setup>;

const add = ({ writes }: Setup, rowId: string) => {
  const inputs: AddRowsInputs = {
    listId: 'list-1',
    rows: [{ id: rowId, shoppingListId: 'list-1', itemName: 'Milk' }],
    now: NOW,
  };
  return writes.begin(
    AddItemToShoppingListDocument,
    {
      input: { shoppingListId: 'list-1', items: [{ id: rowId }] },
    },
    inputs,
  );
};

const answer = (...items: ({ id: string } | null)[]) => ({
  addItemsToShoppingList: {
    __typename: 'AddItemsToShoppingListPayload',
    results: items.map(item => ({ success: item !== null, item })),
  },
});

/**
 * The server answers with a read still in flight: Apollo writes the answer to
 * the root, then the write waits. The result lets the read land.
 */
function answeredWithReadInFlight(
  { cache, writes }: { cache: Setup['cache']; writes: PendingWrites },
  { id, document, variables }: PendingWrite,
  data: Record<string, unknown>,
): () => void {
  const land = readFenceOf(cache).begin();
  const stated = completeSeed(document, variables, data);
  seedQuery(cache, {
    id: 'ROOT_MUTATION',
    query: document,
    variables,
    data: stated,
  });
  writes.confirm(id, stated);
  writes.rebuild();
  return land;
}

const shownIds = ({ cache }: Setup, optimistic = true) =>
  cache
    .readQuery({
      query: GetShoppingListItemsFilteredDocument,
      variables: listVariables,
      optimistic,
    })
    ?.shoppingList?.itemsConnection.edges.map(({ node }) => node.id);

const counts = ({ cache }: Setup) =>
  cache.readFragment({
    id: 'ShoppingList:list-1',
    fragment: LIST,
    optimistic: true,
  });

describe('adding a row', () => {
  it('shows it and counts it once, however often it is rebuilt', () => {
    const list = setup();

    add(list, 'minted');
    list.writes.rebuild();
    list.writes.rebuild();

    expect(shownIds(list)).toEqual(['minted', 'held']);
    expect(counts(list)).toMatchObject({ totalItems: 2, remainingItems: 2 });
  });

  it('leaves the server data as it was', () => {
    const list = setup();

    add(list, 'minted');

    expect(shownIds(list, false)).toEqual(['held']);
    expect(list.cache.extract()).not.toHaveProperty([
      'ShoppingListItem:minted',
    ]);
  });

  it('keeps the version and the count of a row the server already sent', () => {
    const list = setup();

    add(list, 'held');
    list.writes.rebuild();

    expect(shownIds(list)).toEqual(['held']);
    expect(counts(list)).toMatchObject({ totalItems: 1, remainingItems: 1 });
    expect(
      list.cache.readFragment({
        id: 'ShoppingListItem:held',
        fragment: ROW,
        optimistic: true,
      }),
    ).toMatchObject({ version: 5 });
  });

  it('goes without a trace when it is refused', () => {
    const list = setup();

    const { id } = add(list, 'minted');
    list.writes.drop(id);

    expect(shownIds(list)).toEqual(['held']);
    expect(counts(list)).toMatchObject({ totalItems: 1, remainingItems: 1 });
    expect(list.cache.extract(true)).not.toHaveProperty([
      'ShoppingListItem:minted',
    ]);
  });
});

describe('an answered add', () => {
  it('lists the row the server kept', () => {
    const list = setup();
    const { id } = add(list, 'minted');
    // Apollo writes the answer's row before the write commits, at the top
    // place the API gives a line that asked for none.
    seedFragment(list.cache, {
      fragment: Items_RowFragmentDoc,
      fragmentName: 'items_row',
      data: {
        __typename: 'ShoppingListItem',
        id: 'minted',
        version: 1,
        sortOrder: 'Zz',
      },
    });

    list.writes.confirm(id, answer({ id: 'minted' }));
    list.writes.rebuild();

    expect(shownIds(list, false)).toEqual(['minted', 'held']);
    expect(shownIds(list)).toEqual(['minted', 'held']);
  });

  it('leaves one line when the server folded it into a row it held', () => {
    const list = setup();
    const { id } = add(list, 'minted');

    list.writes.confirm(id, answer({ id: 'held' }));
    list.writes.rebuild();

    expect(shownIds(list)).toEqual(['held']);
    expect(list.cache.extract(true)).not.toHaveProperty([
      'ShoppingListItem:minted',
    ]);
  });

  it('leaves out a line the answer refused', () => {
    const list = setup();
    const { id } = add(list, 'minted');

    list.writes.confirm(id, answer(null));
    list.writes.rebuild();

    expect(shownIds(list)).toEqual(['held']);
  });

  it('shows only the row it folded into while a read holds the answer', () => {
    const list = setup();
    const write = add(list, 'minted');

    answeredWithReadInFlight(list, write, {
      addItemsToShoppingList: {
        __typename: 'AddItemsToShoppingListPayload',
        shoppingList: {
          __typename: 'ShoppingList',
          id: 'list-1',
          totalItems: 1,
          remainingItems: 1,
        },
        results: [{ success: true, item: { id: 'held', version: 6 } }],
      },
    });

    expect(shownIds(list)).toEqual(['held']);
    expect(counts(list)).toMatchObject({ totalItems: 1, remainingItems: 1 });
  });

  it('keeps a second add when the first is answered', () => {
    const list = setup();
    const first = add(list, 'first');
    add(list, 'second');

    list.writes.confirm(first.id, answer({ id: 'held' }));
    list.writes.rebuild();

    expect(shownIds(list)).toEqual(['second', 'held']);
  });
});

describe('an edit', () => {
  const QUANTITY = gql`
    fragment LocalWritesQuantity on ShoppingListItem {
      quantity
    }
  `;

  it('shows its fields on the row at once', () => {
    const list = setup();
    const inputs: UpdateRowInputs = { fields: { quantity: 3 } };

    list.writes.begin(
      UpdateShoppingListItemDocument,
      { input: { id: 'held', version: 5, quantity: '3' } },
      inputs,
    );

    expect(
      list.cache.readFragment<{ quantity: number }>({
        id: 'ShoppingListItem:held',
        fragment: QUANTITY,
        optimistic: true,
      })?.quantity,
    ).toBe(3);
  });
});

describe('with a list of both kinds of row', () => {
  const COUNTS = gql`
    fragment LocalWritesCounts on ShoppingList {
      totalItems
      completedItems
      remainingItems
    }
  `;
  const purchasedVariables = { ...listVariables, isPurchased: true };

  function bothKinds() {
    const list = setup();
    seedQuery(list.cache, {
      query: GetShoppingListItemsFilteredDocument,
      variables: purchasedVariables,
      data: {
        shoppingList: {
          __typename: 'ShoppingList',
          id: 'list-1',
          version: 1,
          itemsConnection: {
            totalCount: 1,
            edges: [
              {
                cursor: 'c-bought',
                node: {
                  __typename: 'ShoppingListItem',
                  id: 'bought',
                  version: 2,
                  purchaseInfo: { isPurchased: true },
                },
              },
            ],
          },
        },
      },
    });
    seedFragment(list.cache, {
      fragment: COUNTS,
      data: {
        __typename: 'ShoppingList',
        id: 'list-1',
        totalItems: 2,
        completedItems: 1,
        remainingItems: 1,
      },
    });
    return list;
  }

  const boughtIds = ({ cache }: Setup, optimistic = true) =>
    cache
      .readQuery({
        query: GetShoppingListItemsFilteredDocument,
        variables: purchasedVariables,
        optimistic,
      })
      ?.shoppingList?.itemsConnection.edges.map(({ node }) => node.id);

  /** Resolves once the server's data for a page satisfies `ok`. */
  const serverShows = (
    { cache }: Setup,
    variables: typeof listVariables,
    ok: (ids: string[]) => boolean,
  ) => {
    const read = () =>
      cache
        .readQuery({
          query: GetShoppingListItemsFilteredDocument,
          variables,
          optimistic: false,
        })
        ?.shoppingList?.itemsConnection.edges.map(({ node }) => node.id) ?? [];
    return cacheShows(
      cache,
      {
        query: GetShoppingListItemsFilteredDocument,
        variables,
        optimistic: false,
      },
      read,
      ok,
    );
  };

  const TICKED = gql`
    fragment LocalWritesTicked on ShoppingListItem {
      purchaseInfo {
        isPurchased
      }
    }
  `;
  const isTicked = ({ cache }: Setup, id: string) =>
    cache.readFragment<{ purchaseInfo: { isPurchased: boolean } }>({
      id: cache.identify({ __typename: 'ShoppingListItem', id }),
      fragment: TICKED,
      optimistic: true,
    })?.purchaseInfo.isPurchased;

  const allCounts = ({ cache }: Setup) =>
    cache.readFragment({
      id: 'ShoppingList:list-1',
      fragment: COUNTS,
      optimistic: true,
    });

  const seeded = { totalItems: 2, completedItems: 1, remainingItems: 1 };

  const tick = ({ writes }: Setup, id: string, isPurchased: boolean) => {
    const inputs: UpdateRowInputs = {
      purchase: { listId: 'list-1', isPurchased, now: NOW },
    };
    return writes.begin(
      UpdateShoppingListItemDocument,
      { input: { id, version: 1, purchaseTracking: { isPurchased } } },
      inputs,
    );
  };

  describe('a tick', () => {
    it('moves the row and its counts once, however often it is rebuilt', () => {
      const list = bothKinds();

      tick(list, 'held', true);
      list.writes.rebuild();
      list.writes.rebuild();

      expect(shownIds(list)).toEqual([]);
      expect(boughtIds(list)).toEqual(['held', 'bought']);
      expect(allCounts(list)).toMatchObject({
        completedItems: 2,
        remainingItems: 0,
      });
      expect(isTicked(list, 'held')).toBe(true);
      expect(boughtIds(list, false)).toEqual(['bought']);
    });

    // A page already places the row, which is all its answer would do.
    it('is settled by a read that brings its row', () => {
      expect(
        bothKinds().writes.settlesFromFeed(
          operationNameOf(UpdateShoppingListItemDocument),
        ),
      ).toBe(true);
    });

    it('moves nothing when the row is already in that state', () => {
      const list = bothKinds();

      tick(list, 'bought', true);

      expect(boughtIds(list)).toEqual(['bought']);
      expect(allCounts(list)).toMatchObject(seeded);
    });

    it('leaves the list as it was when refused', () => {
      const list = bothKinds();

      list.writes.drop(tick(list, 'held', true).id);

      expect(shownIds(list)).toEqual(['held']);
      expect(boughtIds(list)).toEqual(['bought']);
      expect(allCounts(list)).toMatchObject(seeded);
    });

    it('takes the counts from the answer, adding nothing to them', () => {
      const list = bothKinds();
      const { id } = tick(list, 'held', true);
      // Apollo writes the answer's row and totals before the write commits.
      seedFragment(list.cache, {
        fragment: COUNTS,
        data: {
          __typename: 'ShoppingList',
          id: 'list-1',
          totalItems: 2,
          completedItems: 2,
          remainingItems: 0,
        },
      });
      seedFragment(list.cache, {
        fragment: Items_RowFragmentDoc,
        fragmentName: 'items_row',
        data: {
          __typename: 'ShoppingListItem',
          id: 'held',
          version: 6,
          purchaseInfo: { isPurchased: true },
        },
      });

      list.writes.confirm(id, {});
      list.writes.rebuild();

      expect(boughtIds(list)).toEqual(['held', 'bought']);
      expect(boughtIds(list, false)).toEqual(['held', 'bought']);
      expect(allCounts(list)).toMatchObject({
        completedItems: 2,
        remainingItems: 0,
      });
    });

    it('files the row where the answer leaves it, when a resend finds it unticked since', () => {
      const list = bothKinds();
      const { id } = tick(list, 'held', true);

      list.writes.confirm(id, {
        updateShoppingListItem: {
          __typename: 'UpdateShoppingListItemPayload',
          converged: true,
          shoppingListItem: {
            __typename: 'ShoppingListItem',
            id: 'held',
            purchaseInfo: { isPurchased: false },
          },
        },
      });
      list.writes.rebuild();

      expect(shownIds(list)).toEqual(['held']);
      expect(boughtIds(list)).toEqual(['bought']);
    });

    describe('answered with a read in flight', () => {
      const ticked = {
        updateShoppingListItem: {
          __typename: 'UpdateShoppingListItemPayload',
          shoppingList: {
            __typename: 'ShoppingList',
            id: 'list-1',
            totalItems: 2,
            completedItems: 2,
            remainingItems: 0,
          },
          shoppingListItem: {
            __typename: 'ShoppingListItem',
            id: 'held',
            version: 6,
            purchaseInfo: { isPurchased: true },
          },
        },
      };
      const unticked = {
        updateShoppingListItem: {
          __typename: 'UpdateShoppingListItemPayload',
          shoppingList: {
            __typename: 'ShoppingList',
            id: 'list-1',
            totalItems: 2,
            completedItems: 0,
            remainingItems: 2,
          },
          shoppingListItem: {
            __typename: 'ShoppingListItem',
            id: 'bought',
            version: 3,
            purchaseInfo: { isPurchased: false },
          },
        },
      };
      const answered = { totalItems: 2, completedItems: 2, remainingItems: 0 };

      it('stays moved, and takes its counts from the answer', () => {
        const list = bothKinds();

        answeredWithReadInFlight(list, tick(list, 'held', true), ticked);

        expect(shownIds(list)).toEqual([]);
        expect(boughtIds(list)).toEqual(['held', 'bought']);
        expect(allCounts(list)).toMatchObject(answered);
      });

      it('stays moved over a read that lands with the row as it was', () => {
        const list = bothKinds();
        const write = tick(list, 'held', true);
        answeredWithReadInFlight(list, write, ticked);

        seedFragment(list.cache, {
          fragment: Items_RowFragmentDoc,
          fragmentName: 'items_row',
          data: {
            __typename: 'ShoppingListItem',
            id: 'held',
            version: 5,
            purchaseInfo: { isPurchased: false },
          },
        });
        list.writes.rebuild();

        expect(shownIds(list)).toEqual([]);
        expect(boughtIds(list)).toEqual(['held', 'bought']);
      });

      it('reaches the server’s data once the read lands', async () => {
        const list = bothKinds();
        const land = answeredWithReadInFlight(
          list,
          tick(list, 'held', true),
          ticked,
        );
        expect(boughtIds(list, false)).toEqual(['bought']);

        land();

        await expect(
          serverShows(list, purchasedVariables, ids => ids.includes('held')),
        ).resolves.toBeUndefined();
        expect(shownIds(list, false)).toEqual([]);
        expect(boughtIds(list, false)).toEqual(['held', 'bought']);
      });

      it('lets a later untick move it back', () => {
        const list = bothKinds();
        answeredWithReadInFlight(list, tick(list, 'held', true), ticked);

        tick(list, 'held', false);

        expect(shownIds(list)).toEqual(['held']);
        expect(boughtIds(list)).toEqual(['bought']);
        expect(allCounts(list)).toMatchObject(seeded);
      });

      it('commits nothing after the session ends', async () => {
        const list = bothKinds();
        const land = answeredWithReadInFlight(
          list,
          tick(list, 'held', true),
          ticked,
        );
        list.writes.clear();
        // The next session's write, held by the same read, commits after the
        // cleared one would have: its landing marks that moment.
        const landNext = answeredWithReadInFlight(
          list,
          tick(list, 'bought', false),
          unticked,
        );

        land();
        landNext();

        await expect(
          serverShows(list, listVariables, ids => ids.includes('bought')),
        ).resolves.toBeUndefined();
        // The cleared tick never moved `held` into the server's bought lines.
        expect(boughtIds(list, false)).toEqual([]);
      });
    });

    it('writes nothing for a row the cache does not hold', () => {
      const list = bothKinds();

      tick(list, 'gone', true);

      expect(list.cache.extract(true)).not.toHaveProperty([
        'ShoppingListItem:gone',
      ]);
      expect(allCounts(list)).toMatchObject(seeded);
    });

    it('follows the queue onto the row a create merged into', () => {
      const list = bothKinds();
      const write = tick(list, 'minted', true);
      list.writes.markQueued(write.id);

      list.writes.followQueue([
        {
          ...write,
          variables: {
            input: {
              id: 'held',
              version: 5,
              purchaseTracking: { isPurchased: true },
            },
          },
        },
      ]);

      expect(boughtIds(list)).toEqual(['held', 'bought']);
    });

    it('goes when the queue lets it go', () => {
      const list = bothKinds();
      const write = tick(list, 'held', true);
      list.writes.markQueued(write.id);

      list.writes.followQueue([]);

      expect(list.writes.get(write.id)).toBeUndefined();
      expect(shownIds(list)).toEqual(['held']);
    });

    it('stays when the queue does not carry it yet', () => {
      const list = bothKinds();
      const write = tick(list, 'held', true);

      list.writes.followQueue([]);

      expect(list.writes.get(write.id)).toBeDefined();
      expect(boughtIds(list)).toEqual(['held', 'bought']);
    });
  });

  describe('removing rows', () => {
    const remove = ({ writes }: Setup, id: string) => {
      const inputs: RemoveRowsInputs = { listId: 'list-1' };
      return writes.begin(
        RemoveItemFromShoppingListDocument,
        { input: { id } },
        inputs,
      );
    };

    it('hides a row and counts it out once, however often it is rebuilt', () => {
      const list = bothKinds();

      remove(list, 'bought');
      list.writes.rebuild();
      list.writes.rebuild();

      expect(boughtIds(list)).toEqual([]);
      expect(allCounts(list)).toMatchObject({
        totalItems: 1,
        completedItems: 0,
        remainingItems: 1,
      });
      expect(boughtIds(list, false)).toEqual(['bought']);
    });

    it('counts a row removed twice once', () => {
      const list = bothKinds();

      remove(list, 'held');
      remove(list, 'held');

      expect(allCounts(list)).toMatchObject({ totalItems: 1 });
    });

    it('brings the row back when refused', () => {
      const list = bothKinds();

      list.writes.drop(remove(list, 'held').id);

      expect(shownIds(list)).toEqual(['held']);
      expect(allCounts(list)).toMatchObject(seeded);
    });

    it('leaves no row behind the answer that names it', () => {
      const list = bothKinds();
      const { id } = remove(list, 'held');

      list.writes.confirm(id, {});
      list.writes.rebuild();

      expect(shownIds(list, false)).toEqual([]);
      expect(list.cache.extract(true)).not.toHaveProperty([
        'ShoppingListItem:held',
      ]);
      // An answer that found the row gone states no totals, so it counts out here.
      expect(allCounts(list)).toMatchObject({
        totalItems: 1,
        remainingItems: 0,
      });
    });

    it('counts a row out once while a read holds the answer', () => {
      const list = bothKinds();

      answeredWithReadInFlight(list, remove(list, 'held'), {
        removeItemFromShoppingList: {
          __typename: 'RemoveItemFromShoppingListPayload',
          shoppingListItem: { __typename: 'ShoppingListItem', id: 'held' },
          shoppingList: {
            __typename: 'ShoppingList',
            id: 'list-1',
            totalItems: 1,
            completedItems: 1,
            remainingItems: 0,
          },
        },
      });

      expect(shownIds(list)).toEqual([]);
      expect(allCounts(list)).toMatchObject({
        totalItems: 1,
        completedItems: 1,
        remainingItems: 0,
      });
    });

    it('clears a batch, each row counted by its own state', () => {
      const list = bothKinds();
      const inputs: RemoveRowsInputs = { listId: 'list-1' };

      list.writes.begin(
        BulkRemoveItemsFromShoppingListDocument,
        { input: { shoppingListId: 'list-1', ids: ['held', 'bought'] } },
        inputs,
      );

      expect(shownIds(list)).toEqual([]);
      expect(boughtIds(list)).toEqual([]);
      expect(allCounts(list)).toMatchObject({
        totalItems: 0,
        completedItems: 0,
        remainingItems: 0,
      });
    });
  });
});

describe('moving a line to the pantry', () => {
  const STACKS = gql`
    query LocalWritesStacks {
      pantry(id: "pantry-1") {
        id
        stats {
          totalItems
        }
        itemsConnection(filters: {}, orderBy: {}) {
          totalCount
          edges {
            node {
              id
            }
          }
        }
      }
    }
  `;
  const PURCHASE = gql`
    fragment LocalWritesPurchase on ShoppingListItem {
      purchaseInfo {
        isPurchased
        movedToPantryAt
      }
    }
  `;

  function withPantry() {
    const list = setup();
    seedQuery(list.cache, {
      query: STACKS,
      data: {
        pantry: {
          __typename: 'Pantry',
          id: 'pantry-1',
          stats: { __typename: 'PantryStats', totalItems: 1 },
          itemsConnection: {
            __typename: 'PantryItemConnection',
            totalCount: 1,
            edges: [
              {
                __typename: 'PantryItemEdge',
                node: { __typename: 'PantryItem', id: 'stack' },
              },
            ],
          },
        },
      },
    });
    return {
      cache: list.cache,
      writes: new PendingWrites(list.cache, {
        MoveShoppingItemToPantry: moveToPantry,
      }),
    };
  }

  type Moved = ReturnType<typeof withPantry>;

  const move = ({ writes }: Moved, removeFromList: boolean) => {
    const inputs: MoveToPantryInputs = {
      row: { pantryId: 'pantry-1', itemName: 'Milk', quantity: 1 },
      listId: 'list-1',
      now: NOW,
    };
    return writes.begin(
      MoveShoppingItemToPantryDocument,
      {
        input: {
          pantryId: 'pantry-1',
          pantryItemId: 'minted',
          shoppingListItemId: 'held',
          removeFromList,
        },
      },
      inputs,
    );
  };

  const stacks = ({ cache }: Moved, optimistic = true) => {
    const { pantry } =
      cache.readQuery<{
        pantry: {
          stats: { totalItems: number };
          itemsConnection: { edges: { node: { id: string } }[] };
        };
      }>({ query: STACKS, optimistic }) ?? {};
    return {
      ids: pantry?.itemsConnection.edges.map(({ node }) => node.id),
      total: pantry?.stats.totalItems,
    };
  };

  const purchase = ({ cache }: Moved) =>
    cache.readFragment<{
      purchaseInfo: { isPurchased: boolean; movedToPantryAt: string | null };
    }>({
      id: 'ShoppingListItem:held',
      fragment: PURCHASE,
      optimistic: true,
    })?.purchaseInfo;

  it('shows the stack and takes the line off the list, however often it is rebuilt', () => {
    const moved = withPantry();

    move(moved, true);
    moved.writes.rebuild();

    expect(stacks(moved)).toEqual({ ids: ['minted', 'stack'], total: 2 });
    expect(shownIds(moved)).toEqual([]);
    // Off the list, not kept on it bought.
    expect(counts(moved)).toMatchObject({ totalItems: 0 });
    expect(stacks(moved, false)).toEqual({ ids: ['stack'], total: 1 });
    expect(shownIds(moved, false)).toEqual(['held']);
  });

  it('leaves both sides as they were when refused', () => {
    const moved = withPantry();

    moved.writes.drop(move(moved, true).id);

    expect(stacks(moved)).toEqual({ ids: ['stack'], total: 1 });
    expect(shownIds(moved)).toEqual(['held']);
  });

  it('keeps a line on the list as bought and stamped', () => {
    const moved = withPantry();

    move(moved, false);

    expect(shownIds(moved)).toEqual([]);
    expect(purchase(moved)).toMatchObject({
      isPurchased: true,
      movedToPantryAt: NOW,
    });
  });

  it('keeps a line kept on the list bought once answered', () => {
    const moved = withPantry();
    const { id } = move(moved, false);

    moved.writes.confirm(id, {
      moveShoppingItemToPantry: {
        __typename: 'MoveShoppingItemToPantryPayload',
        pantryItem: { __typename: 'PantryItem', id: 'minted' },
      },
    });
    moved.writes.rebuild();

    expect(shownIds(moved, false)).toEqual([]);
  });

  it('leaves the held stack alone when the server restocked it', () => {
    const moved = withPantry();
    const { id } = move(moved, true);

    moved.writes.confirm(id, {
      moveShoppingItemToPantry: {
        __typename: 'MoveShoppingItemToPantryPayload',
        pantryItem: { __typename: 'PantryItem', id: 'stack' },
      },
    });
    moved.writes.rebuild();

    expect(stacks(moved).ids).toEqual(['stack']);
    expect(moved.cache.extract(true)).not.toHaveProperty(['PantryItem:minted']);
  });

  it('stays moved while a read holds the answer', () => {
    const moved = withPantry();
    answeredWithReadInFlight(moved, move(moved, true), {
      moveShoppingItemToPantry: {
        __typename: 'MoveShoppingItemToPantryPayload',
        pantryItem: { __typename: 'PantryItem', id: 'minted' },
        pantry: { id: 'pantry-1', stats: { totalItems: 2 } },
        shoppingList: {
          __typename: 'ShoppingList',
          id: 'list-1',
          totalItems: 0,
          remainingItems: 0,
        },
        shoppingListItem: null,
      },
    });

    expect(stacks(moved)).toEqual({ ids: ['minted', 'stack'], total: 2 });
    expect(shownIds(moved)).toEqual([]);
    expect(counts(moved)).toMatchObject({ totalItems: 0, remainingItems: 0 });
  });
});

describe('a list', () => {
  const OVERVIEW = gql`
    query LocalWritesOverview($homeId: ID) {
      shoppingLists(first: 20, homeId: $homeId) {
        totalCount
        edges {
          node {
            id
          }
        }
      }
    }
  `;

  const overview = () => {
    const cache = makeCache();
    seedQuery(cache, {
      query: OVERVIEW,
      variables: { homeId: 'home-a' },
      data: {
        shoppingLists: {
          __typename: 'ShoppingListConnection',
          totalCount: 1,
          edges: [
            {
              __typename: 'ShoppingListEdge',
              node: { __typename: 'ShoppingList', id: 'held-list' },
            },
          ],
        },
      },
    });
    return {
      cache,
      writes: new PendingWrites(cache, {
        CreateShoppingList: createList,
        DeleteShoppingList: removeList,
      }),
    };
  };

  type Overview = ReturnType<typeof overview>;

  const listIds = ({ cache }: Overview, optimistic = true, homeId = 'home-a') =>
    cache
      .readQuery<{ shoppingLists: { edges: { node: { id: string } }[] } }>({
        query: OVERVIEW,
        variables: { homeId },
        optimistic,
      })
      ?.shoppingLists.edges.map(({ node }) => node.id);

  const create = ({ writes }: Overview, homeId: string | null = 'home-a') => {
    const inputs: CreateListInputs = {
      list: { id: 'minted-list', name: 'Dinner', homeId },
      owner: { id: 'user-1' },
      rows: [{ id: 'line-1', shoppingListId: 'minted-list', itemName: 'Milk' }],
      now: NOW,
    };
    return writes.begin(
      CreateShoppingListDocument,
      { input: { id: 'minted-list', name: 'Dinner' } },
      inputs,
    );
  };

  it('shows a new list with its lines, however often it is rebuilt', () => {
    const list = overview();

    create(list);
    list.writes.rebuild();

    expect(listIds(list)).toEqual(['minted-list', 'held-list']);
    expect(listIds(list, false)).toEqual(['held-list']);
    expect(list.cache.extract(true)).toHaveProperty([
      'ShoppingListItem:line-1',
    ]);
  });

  it('waits for its answer when no one is signed in to own it', () => {
    const list = overview();
    const inputs: CreateListInputs = {
      list: { id: 'minted-list', name: 'Dinner', homeId: 'home-a' },
      owner: null,
      rows: [],
      now: NOW,
    };

    list.writes.begin(
      CreateShoppingListDocument,
      { input: { id: 'minted-list', name: 'Dinner' } },
      inputs,
    );

    expect(listIds(list)).toEqual(['held-list']);
  });

  it('keeps the lines its answer kept', () => {
    const list = overview();
    const { id } = create(list);
    const linesVariables = {
      id: 'minted-list',
      first: SHOPPING_ITEMS_PAGE_SIZE,
      isPurchased: false,
    };
    seedQuery(list.cache, {
      query: GetShoppingListItemsFilteredDocument,
      variables: linesVariables,
      data: {
        shoppingList: {
          __typename: 'ShoppingList',
          id: 'minted-list',
          version: 1,
          itemsConnection: { totalCount: 0, edges: [] },
        },
      },
    });
    // The row is held; only the answer puts it on the list's page.
    seedFragment(list.cache, {
      fragment: Items_RowFragmentDoc,
      fragmentName: 'items_row',
      data: {
        __typename: 'ShoppingListItem',
        id: 'line-1',
        version: 1,
        purchaseInfo: { isPurchased: false },
      },
    });

    list.writes.confirm(id, {
      createShoppingList: {
        __typename: 'CreateShoppingListPayload',
        shoppingList: { id: 'minted-list', homeId: 'home-a' },
        itemResults: [
          {
            success: true,
            item: { __typename: 'ShoppingListItem', id: 'line-1' },
          },
        ],
      },
    });
    list.writes.rebuild();

    expect(
      list.cache
        .readQuery({
          query: GetShoppingListItemsFilteredDocument,
          variables: linesVariables,
          optimistic: false,
        })
        ?.shoppingList?.itemsConnection.edges.map(({ node }) => node.id),
    ).toEqual(['line-1']);
  });

  it('leaves nothing of a refused list', () => {
    const list = overview();

    list.writes.drop(create(list).id);

    expect(listIds(list)).toEqual(['held-list']);
    expect(
      list.cache.extract(true)['ShoppingList:minted-list'],
    ).toBeUndefined();
  });

  it('files an answered list under the home the server chose', () => {
    const list = overview();
    seedQuery(list.cache, {
      query: OVERVIEW,
      variables: { homeId: 'home-b' },
      data: {
        shoppingLists: {
          __typename: 'ShoppingListConnection',
          totalCount: 0,
          edges: [],
        },
      },
    });
    const { id } = create(list, null);

    list.writes.confirm(id, {
      createShoppingList: {
        __typename: 'CreateShoppingListPayload',
        shoppingList: { id: 'minted-list', homeId: 'home-b' },
      },
    });
    list.writes.rebuild();

    expect(listIds(list)).toEqual(['held-list']);
    expect(listIds(list, false, 'home-b')).toEqual(['minted-list']);
  });

  it('stays listed while a read holds the answer', () => {
    const list = overview();

    answeredWithReadInFlight(list, create(list), {
      createShoppingList: {
        __typename: 'CreateShoppingListPayload',
        shoppingList: {
          __typename: 'ShoppingList',
          id: 'minted-list',
          homeId: 'home-a',
        },
      },
    });

    expect(listIds(list)).toEqual(['minted-list', 'held-list']);
  });

  it('keeps a variant of its lines a read brought before the answer', () => {
    const list = overview();
    const { id } = create(list);
    seedQuery(list.cache, {
      query: GetShoppingListItemsFilteredDocument,
      variables: { id: 'minted-list', first: 20, isPurchased: false },
      data: {
        shoppingList: {
          __typename: 'ShoppingList',
          id: 'minted-list',
          version: 1,
          itemsConnection: {
            totalCount: 1,
            edges: [
              {
                cursor: 'c-line',
                node: {
                  __typename: 'ShoppingListItem',
                  id: 'line-1',
                  version: 1,
                  purchaseInfo: { isPurchased: false },
                },
              },
            ],
          },
        },
      },
    });

    list.writes.confirm(id, {
      createShoppingList: {
        __typename: 'CreateShoppingListPayload',
        shoppingList: { id: 'minted-list', homeId: 'home-a' },
      },
    });
    list.writes.rebuild();

    expect(
      list.cache
        .readQuery({
          query: GetShoppingListItemsFilteredDocument,
          variables: { id: 'minted-list', first: 20, isPurchased: false },
        })
        ?.shoppingList?.itemsConnection.edges.map(({ node }) => node.id),
    ).toEqual(['line-1']);
  });

  const remove = ({ writes }: Overview) =>
    writes.begin(DeleteShoppingListDocument, { input: { id: 'held-list' } });

  it('hides a deleted list, however often it is rebuilt', () => {
    const list = overview();

    remove(list);
    list.writes.rebuild();

    expect(listIds(list)).toEqual([]);
    expect(listIds(list, false)).toEqual(['held-list']);
  });

  it('brings a list back whole when its delete is refused', () => {
    const list = overview();

    list.writes.drop(remove(list).id);

    expect(listIds(list)).toEqual(['held-list']);
  });

  it('stays hidden while a read holds the delete’s answer', () => {
    const list = overview();

    answeredWithReadInFlight(list, remove(list), {
      deleteShoppingList: {
        __typename: 'DeleteShoppingListPayload',
        shoppingList: { __typename: 'ShoppingList', id: 'held-list' },
      },
    });

    expect(listIds(list)).toEqual([]);
  });

  it('leaves nothing of a list its delete answered for', () => {
    const list = overview();

    list.writes.confirm(remove(list).id, {});
    list.writes.rebuild();

    expect(listIds(list)).toEqual([]);
    expect(list.cache.extract()).not.toHaveProperty(['ShoppingList:held-list']);
  });
});
