/**
 * The optimistic line's lifecycle: what is built, what is reverted, and the
 * reconcile that adopts the server id.
 */

import { gql } from '@apollo/client';
import { makeCache } from '#apollo/cache';
import { StoreDepartment } from '#graphql/generated/schemaTypes';
import {
  addLocalShoppingListItem,
  createLocalShoppingListItem,
} from '#entities/shoppingList/items';
import { Items_RowFragmentDoc } from '#entities/shoppingList/items.generated';
import { asAbbreviation } from '#/test-utils/fixtures/unitLabels';
import { seedFragment, seedQuery } from '#/test-utils/apolloMockProvider';
import { GetShoppingListItemsFilteredDocument } from '#features/shoppingList/graphql/shoppingList.generated';

describe('addLocalShoppingListItem: the row', () => {
  const writeLine = (
    cache: ReturnType<typeof makeCache>,
    fields: Parameters<typeof createLocalShoppingListItem>[1],
  ) => {
    addLocalShoppingListItem(
      cache,
      fields.shoppingListId,
      createLocalShoppingListItem('c-1', fields),
      '2026-10-30T10:00:00.000Z',
    );
    return cache.readFragment({
      id: 'ShoppingListItem:c-1',
      fragment: Items_RowFragmentDoc,
      fragmentName: 'items_row',
    });
  };

  it('writes a complete row under the client id, with neutral defaults', () => {
    const line = writeLine(makeCache(), {
      shoppingListId: 'list-1',
      itemName: 'Bread',
    });

    expect(line).toMatchObject({
      __typename: 'ShoppingListItem',
      id: 'c-1',
      quantity: 1,
      quantityInput: null,
      unitName: null,
      category: null,
      item: null,
      unit: null,
    });
    expect(line?.purchaseInfo.isPurchased).toBe(false);
  });

  it('uses the fields the create states', () => {
    const line = writeLine(makeCache(), {
      shoppingListId: 'list-1',
      itemName: 'Milk',
      quantity: 2,
      quantityInput: '2',
      unitName: 'gallon',
      category: 'Dairy',
    });

    expect(line).toMatchObject({
      quantity: 2,
      quantityInput: '2',
      unitName: 'gallon',
      category: 'Dairy',
    });
  });

  it('keeps the unit and catalog item the cache holds', () => {
    const cache = makeCache();
    seedFragment(cache, {
      fragment: gql`
        fragment HeldUnit on Unit {
          id
          name
          symbol
        }
      `,
      data: asAbbreviation({
        __typename: 'Unit',
        id: 'unit-g',
        name: 'gram',
        symbol: 'g',
      }),
    });
    seedFragment(cache, {
      fragment: gql`
        fragment HeldItem on Item {
          id
          imageUrl
        }
      `,
      data: {
        __typename: 'Item',
        id: 'item-milk',
        imageUrl: 'https://cdn.example.com/milk.jpg',
      },
    });

    const line = writeLine(cache, {
      shoppingListId: 'list-1',
      itemName: 'Milk',
      itemId: 'item-milk',
      unitId: 'unit-g',
    });

    expect(line?.unit).toMatchObject({ id: 'unit-g', symbol: 'g' });
    expect(line?.item).toMatchObject({
      id: 'item-milk',
      imageUrl: 'https://cdn.example.com/milk.jpg',
    });
  });

  // The API's rule: a line made offline is shelved where its item is.
  it("starts in its item's aisle, else OTHER", () => {
    const cache = makeCache();
    seedFragment(cache, {
      fragment: gql`
        fragment HeldDepartment on Item {
          id
          storeDepartment
        }
      `,
      data: {
        __typename: 'Item',
        id: 'item-milk',
        storeDepartment: StoreDepartment.DairyEggs,
      },
    });

    expect(
      writeLine(cache, {
        shoppingListId: 'list-1',
        itemName: 'Milk',
        itemId: 'item-milk',
      }),
    ).toMatchObject({
      storeDepartment: StoreDepartment.DairyEggs,
      storeDepartmentOverride: null,
    });
    expect(
      writeLine(makeCache(), { shoppingListId: 'list-1', itemName: 'Twine' }),
    ).toMatchObject({ storeDepartment: StoreDepartment.Other });
  });
});

// The API lists open lines by `sortOrder`, ties by id, and puts a line that
// asks for no place on top. A first page merged over rows held in another
// order would drop them.
describe('addLocalShoppingListItem: where the row lands', () => {
  const LIST = 'list-1';
  const OPEN = { id: LIST, first: 25, isPurchased: false };

  const listWith = (rows: Array<[id: string, sortOrder: string]>) => {
    const cache = makeCache();
    seedQuery(cache, {
      query: GetShoppingListItemsFilteredDocument,
      variables: OPEN,
      data: {
        shoppingList: {
          __typename: 'ShoppingList',
          id: LIST,
          itemsConnection: {
            edges: rows.map(([id, sortOrder]) => ({
              cursor: id,
              node: { id, sortOrder, shoppingList: { id: LIST } },
            })),
            pageInfo: { hasNextPage: false, endCursor: null },
            totalCount: rows.length,
          },
        },
      },
    });
    return cache;
  };

  const add = (
    cache: ReturnType<typeof makeCache>,
    id: string,
    sortOrder?: string,
  ) =>
    addLocalShoppingListItem(
      cache,
      LIST,
      createLocalShoppingListItem(id, {
        shoppingListId: LIST,
        itemName: id,
        ...(sortOrder !== undefined && { sortOrder }),
      }),
      '2026-11-28T10:00:00.000Z',
    );

  const order = (cache: ReturnType<typeof makeCache>) =>
    cache
      .readQuery({
        query: GetShoppingListItemsFilteredDocument,
        variables: OPEN,
      })
      ?.shoppingList?.itemsConnection.edges.map(edge => edge.node.id);

  it('puts a row that asks for a place where the API lists it', () => {
    const cache = listWith([
      ['r-1', 'Zb'],
      ['r-2', 'Zd'],
      ['r-3', 'a0'],
    ]);

    add(cache, 'c-1', 'Zc');

    expect(order(cache)).toEqual(['r-1', 'c-1', 'r-2', 'r-3']);
  });

  it('breaks a tie in sortOrder by id, as the API does', () => {
    const cache = listWith([
      ['r-1', 'Zb'],
      ['r-3', 'a0'],
    ]);

    add(cache, 'c-1', 'a0');
    add(cache, 'z-1', 'a0');

    expect(order(cache)).toEqual(['r-1', 'c-1', 'r-3', 'z-1']);
  });

  it('puts a row that asks for no place on top', () => {
    const cache = listWith([
      ['r-1', 'Zb'],
      ['r-2', 'Zd'],
    ]);

    add(cache, 'c-1');

    expect(order(cache)).toEqual(['c-1', 'r-1', 'r-2']);
  });
});
