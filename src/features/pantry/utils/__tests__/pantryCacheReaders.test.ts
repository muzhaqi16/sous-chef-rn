/**
 * The pantry answers "do I already stock this?" from its own cache.
 *
 * The server's duplicate key is `(pantryId, itemId)` among non-deleted rows, and
 * the list query already caches both halves — so the question does not need a
 * round trip. It must not need one: offline the server cannot answer, and on the
 * replay path its refusal arrives with the existing ids stripped in production.
 *
 * The seed query below declares the SAME key args as `GetPantry`. That is
 * load-bearing, not decoration: `itemsConnection` is keyed on `filters`/`orderBy`,
 * so the app stores it under `itemsConnection:{}` while an argument-free query
 * stores a bare `itemsConnection`. Seeding a shape the app never produces makes
 * every case below pass against a store that does not exist, and the reader then
 * matches nothing on a device — which is exactly what happened.
 */
import { gql, type NormalizedCacheObject } from '@apollo/client';
import { makeCache } from '#apollo/cache';
import { UnitType } from '#graphql/generated/schemaTypes';
import {
  findCachedPantryItemDuplicate,
  readHeldStackUnit,
  readStackUnit,
} from '../pantryCacheReaders';
import { seedFragment, seedQuery } from '#/test-utils/apolloMockProvider';

const PANTRY = gql`
  query SeedPantry(
    $id: ID!
    $itemsFirst: Int
    $itemsFilter: PantryItemFilters
    $itemsOrderBy: [PantryItemOrder!]
  ) {
    pantry(id: $id) {
      __typename
      id
      itemsConnection(
        first: $itemsFirst
        filters: $itemsFilter
        orderBy: $itemsOrderBy
      ) {
        __typename
        totalCount
        edges {
          __typename
          cursor
          node {
            __typename
            id
            itemName
            quantity
            item {
              __typename
              id
            }
            unit {
              __typename
              id
            }
          }
        }
      }
    }
  }
`;

/** What `usePantryQuery` sends in client mode: a page size, and no filters. */
const CLIENT_MODE_VARIABLES = {
  itemsFirst: 100,
  itemsFilter: undefined,
  itemsOrderBy: undefined,
};

const edge = (
  id: string,
  itemName: string,
  catalogItemId: string | null,
  quantity = 1,
  unitId = 'unit-piece',
) => ({
  __typename: 'PantryItemEdge',
  cursor: id,
  node: {
    __typename: 'PantryItem',
    id,
    itemName,
    quantity,
    item: catalogItemId ? { __typename: 'Item', id: catalogItemId } : null,
    unit: { __typename: 'Unit', id: unitId },
  },
});

function seedWith(edges: ReturnType<typeof edge>[], pantryId = 'p-1') {
  const cache = makeCache();
  seedQuery(cache, {
    query: PANTRY,
    variables: { ...CLIENT_MODE_VARIABLES, id: pantryId },
    data: {
      pantry: {
        __typename: 'Pantry',
        id: pantryId,
        itemsConnection: {
          __typename: 'PantryItemConnection',
          totalCount: edges.length,
          edges,
        },
      },
    },
  });
  return cache;
}

const seed = (pantryId = 'p-1') =>
  seedWith(
    [
      edge('pi-1', 'Chicken Broth', 'item-broth', 3),
      edge('pi-2', 'Tart Apples', 'item-apples', 1),
    ],
    pantryId,
  );

describe('findCachedPantryItemDuplicate', () => {
  it('reads the key a filtered-but-unfiltered connection actually stores', () => {
    // Pins the store key itself. A bare `itemsConnection` here would mean the
    // reader is resolving a key the app never writes.
    const pantry = seed().extract()['Pantry:p-1'];
    expect(Object.keys(pantry ?? {})).toContain('itemsConnection:{}');
  });

  it('finds the row stocking a catalog item', () => {
    expect(
      findCachedPantryItemDuplicate(seed(), 'p-1', { itemId: 'item-broth' }),
    ).toEqual({
      existingPantryItemId: 'pi-1',
      existingPantryItemIds: ['pi-1'],
      quantity: 3,
    });
  });

  it('returns null for a catalog item the pantry does not stock', () => {
    expect(
      findCachedPantryItemDuplicate(seed(), 'p-1', { itemId: 'item-milk' }),
    ).toBeNull();
  });

  it('falls back to the item name when the caller has no catalog id', () => {
    expect(
      findCachedPantryItemDuplicate(seed(), 'p-1', {
        itemName: '  tart APPLES ',
      }),
    ).toEqual({
      existingPantryItemId: 'pi-2',
      existingPantryItemIds: ['pi-2'],
      quantity: 1,
    });
  });

  it('prefers the catalog id over the name when both are given', () => {
    // The id is the server's actual key; a name that disagrees must not win.
    expect(
      findCachedPantryItemDuplicate(seed(), 'p-1', {
        itemId: 'item-broth',
        itemName: 'Tart Apples',
      }),
    ).toEqual({
      existingPantryItemId: 'pi-1',
      existingPantryItemIds: ['pi-1'],
      quantity: 3,
    });
  });

  describe('a unit narrows the match to the stack the server would refuse', () => {
    // One active stack per item per unit: the same item in another unit is a
    // separate stack the server accepts, so it is not a duplicate.
    const cartonAndMillilitre = () =>
      seedWith([
        edge('pi-carton', 'Oat Milk', 'item-oat', 2, 'unit-carton'),
        edge('pi-ml', 'Oat Milk', 'item-oat', 500, 'unit-ml'),
      ]);

    it('matches the stack held in that unit', () => {
      expect(
        findCachedPantryItemDuplicate(cartonAndMillilitre(), 'p-1', {
          itemName: 'oat milk',
          unitId: 'unit-ml',
        }),
      ).toEqual({
        existingPantryItemId: 'pi-ml',
        existingPantryItemIds: ['pi-ml'],
        quantity: 500,
      });
    });

    it('returns null when the item is held only in other units', () => {
      expect(
        findCachedPantryItemDuplicate(cartonAndMillilitre(), 'p-1', {
          itemId: 'item-oat',
          unitId: 'unit-gram',
        }),
      ).toBeNull();
    });

    it('matches any unit when none is given', () => {
      expect(
        findCachedPantryItemDuplicate(cartonAndMillilitre(), 'p-1', {
          itemId: 'item-oat',
        }),
      ).toEqual({
        existingPantryItemId: 'pi-carton',
        existingPantryItemIds: ['pi-carton'],
        quantity: 2,
      });
    });

    it('answers the same from the store scan in server mode', () => {
      const cache = makeCache();
      seedQuery(cache, {
        query: PANTRY,
        variables: {
          itemsFirst: 100,
          itemsFilter: { search: 'oat' },
          itemsOrderBy: [{ field: 'ITEM_NAME', direction: 'ASC' }],
          id: 'p-1',
        },
        data: {
          pantry: {
            __typename: 'Pantry',
            id: 'p-1',
            itemsConnection: {
              __typename: 'PantryItemConnection',
              totalCount: 2,
              edges: [
                edge('pi-carton', 'Oat Milk', 'item-oat', 2, 'unit-carton'),
                edge('pi-ml', 'Oat Milk', 'item-oat', 500, 'unit-ml'),
              ],
            },
          },
        },
      });

      expect(
        findCachedPantryItemDuplicate(cache, 'p-1', {
          itemId: 'item-oat',
          unitId: 'unit-ml',
        })?.existingPantryItemId,
      ).toBe('pi-ml');
      expect(
        findCachedPantryItemDuplicate(cache, 'p-1', {
          itemId: 'item-oat',
          unitId: 'unit-gram',
        }),
      ).toBeNull();
    });
  });

  it('does not match a row in a different pantry', () => {
    expect(
      findCachedPantryItemDuplicate(seed('p-1'), 'p-2', {
        itemId: 'item-broth',
      }),
    ).toBeNull();
  });

  it('returns null when the pantry has never been cached', () => {
    expect(
      findCachedPantryItemDuplicate(makeCache(), 'p-1', {
        itemId: 'item-broth',
      }),
    ).toBeNull();
  });

  it('returns null without a pantry id or anything to match on', () => {
    const cache = seed();
    expect(
      findCachedPantryItemDuplicate(cache, undefined, {
        itemId: 'item-broth',
      }),
    ).toBeNull();
    expect(
      findCachedPantryItemDuplicate(cache, 'p-1', { itemName: '   ' }),
    ).toBeNull();
  });

  it('ignores a row whose catalog item is not cached', () => {
    const cache = seedWith([edge('pi-9', 'Loose Item', null)]);

    expect(
      findCachedPantryItemDuplicate(cache, 'p-1', { itemId: 'item-broth' }),
    ).toBeNull();
    // The name still reaches it — that is the details form's only handle.
    expect(
      findCachedPantryItemDuplicate(cache, 'p-1', { itemName: 'loose item' }),
    ).toEqual({
      existingPantryItemId: 'pi-9',
      existingPantryItemIds: ['pi-9'],
      quantity: 1,
    });
  });
});

describe('server mode, where the field is keyed on the live filter and sort', () => {
  /**
   * Above `PAGE_SIZE.MAX` while online the pantry queries the server with the
   * user's filter and sort, so the rows cache under `itemsConnection({filters:
   * …, orderBy: …})`. The client-mode key the fast path reads does not exist
   * there, and a miss treated as "no duplicate" makes the same add behave one
   * way on a small pantry and another on a large one.
   */
  const SERVER_MODE_VARIABLES = {
    itemsFirst: 100,
    itemsFilter: { search: 'app' },
    itemsOrderBy: [{ field: 'ITEM_NAME', direction: 'ASC' }],
  };

  const seedServerMode = (pantryId = 'p-1') => {
    const cache = makeCache();
    seedQuery(cache, {
      query: PANTRY,
      variables: { ...SERVER_MODE_VARIABLES, id: pantryId },
      data: {
        pantry: {
          __typename: 'Pantry',
          id: pantryId,
          itemsConnection: {
            __typename: 'PantryItemConnection',
            totalCount: 2,
            edges: [
              edge('pi-1', 'Chicken Broth', 'item-broth', 3),
              edge('pi-2', 'Tart Apples', 'item-apples', 1),
            ],
          },
        },
      },
    });
    return cache;
  };

  it('finds a duplicate by catalog id', () => {
    expect(
      findCachedPantryItemDuplicate(seedServerMode(), 'p-1', {
        itemId: 'item-apples',
      }),
    ).toEqual({
      existingPantryItemId: 'pi-2',
      existingPantryItemIds: ['pi-2'],
      quantity: 1,
    });
  });

  it('finds a duplicate by name', () => {
    expect(
      findCachedPantryItemDuplicate(seedServerMode(), 'p-1', {
        itemName: '  chicken broth ',
      }),
    ).toEqual({
      existingPantryItemId: 'pi-1',
      existingPantryItemIds: ['pi-1'],
      quantity: 3,
    });
  });

  it('still reports no duplicate for an item the pantry does not stock', () => {
    expect(
      findCachedPantryItemDuplicate(seedServerMode(), 'p-1', {
        itemId: 'item-flour',
      }),
    ).toBeNull();
  });

  // `toReference(item, true)` normalizes a re-merged PantryItem but leaves its
  // nested objects EMBEDDED. The
  // store scan reads raw records, so it has to recognise both shapes.
  const embedNested = (cache: ReturnType<typeof seedServerMode>) => {
    const store: NormalizedCacheObject = cache.extract();
    const row = store['PantryItem:pi-2'];
    store['PantryItem:pi-2'] = {
      ...row,
      item: { __typename: 'Item', id: 'item-apples' },
      unit: { __typename: 'Unit', id: 'unit-piece' },
    };
    cache.restore(store);
    return cache;
  };

  it('finds a row whose catalog item is embedded, not referenced', () => {
    expect(
      findCachedPantryItemDuplicate(embedNested(seedServerMode()), 'p-1', {
        itemId: 'item-apples',
      }),
    ).toEqual({
      existingPantryItemId: 'pi-2',
      existingPantryItemIds: ['pi-2'],
      quantity: 1,
    });
  });

  it('matches the unit of a row whose unit is embedded', () => {
    expect(
      findCachedPantryItemDuplicate(embedNested(seedServerMode()), 'p-1', {
        itemName: 'tart apples',
        unitId: 'unit-piece',
      }),
    ).toEqual({
      existingPantryItemId: 'pi-2',
      existingPantryItemIds: ['pi-2'],
      quantity: 1,
    });
  });

  it('answers the same either side of the client/server-mode threshold', () => {
    const match = { itemId: 'item-apples' };

    expect(
      findCachedPantryItemDuplicate(seedServerMode(), 'p-1', match),
    ).toEqual(findCachedPantryItemDuplicate(seed(), 'p-1', match));
  });
});

describe('the unit a stack is held in', () => {
  const typed = (
    cache: ReturnType<typeof makeCache>,
    units: Record<string, UnitType>,
  ) => {
    for (const [id, type] of Object.entries(units)) {
      seedFragment(cache, {
        id: cache.identify({ __typename: 'Unit', id }),
        fragment: gql`
          fragment SeedUnitType on Unit {
            id
            type
          }
        `,
        data: { __typename: 'Unit', id, type },
      });
    }
    return cache;
  };

  const oatMilk = () =>
    typed(
      seedWith([
        edge('pi-ml', 'Oat Milk', 'item-oat', 500, 'unit-ml'),
        edge('pi-carton', 'Oat Milk', 'item-oat', 2, 'unit-carton'),
        edge('pi-rice', 'Rice', 'item-rice', 900, 'unit-g'),
      ]),
      {
        'unit-ml': UnitType.Volume,
        'unit-carton': UnitType.Count,
        'unit-g': UnitType.Weight,
      },
    );

  it('reads a cached stack its unit and kind', () => {
    expect(readStackUnit(oatMilk(), 'pi-rice')).toEqual({
      __typename: 'Unit',
      id: 'unit-g',
      type: UnitType.Weight,
    });
    expect(readStackUnit(oatMilk(), 'pi-missing')).toBeNull();
  });

  it('prefers a counted stack when the item is held in several units', () => {
    expect(readHeldStackUnit(oatMilk(), 'p-1', 'item-oat')).toMatchObject({
      id: 'unit-carton',
      type: UnitType.Count,
    });
  });

  it('falls back to the one stack held, whatever its kind', () => {
    expect(readHeldStackUnit(oatMilk(), 'p-1', 'item-rice')).toMatchObject({
      id: 'unit-g',
      type: UnitType.Weight,
    });
  });

  it('is null for an item the pantry does not hold, or no pantry', () => {
    expect(readHeldStackUnit(oatMilk(), 'p-1', 'item-eggs')).toBeNull();
    expect(readHeldStackUnit(oatMilk(), undefined, 'item-oat')).toBeNull();
  });
});
