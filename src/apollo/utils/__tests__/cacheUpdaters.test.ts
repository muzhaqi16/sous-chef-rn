import {
  gql,
  type InMemoryCache,
  type TypedDocumentNode,
} from '@apollo/client';
import { makeCache } from '#apollo/cache';
import {
  createAddToParentConnectionUpdater,
  createRemoveFromParentConnectionUpdater,
  safeEvict,
  safeEvictMany,
} from '../cacheUpdaters';
import { logger } from '#utils/environment';
import { seedFragment, seedQuery } from '#/test-utils/apolloMockProvider';

type PantryItemEdge = {
  __typename: 'PantryItemEdge';
  cursor: string;
  node: { __typename: 'PantryItem'; id: string };
};

interface PantryItems {
  __typename: 'Pantry';
  id: string;
  itemsConnection: {
    __typename: 'PantryItemConnection';
    totalCount: number | null;
    edges: PantryItemEdge[];
  };
}

const PANTRY_ITEMS: TypedDocumentNode<PantryItems> = gql`
  fragment CacheUpdatersProbe_pantryItems on Pantry {
    id
    itemsConnection {
      totalCount
      edges {
        cursor
        node {
          id
        }
      }
    }
  }
`;

/** The same field under a filter, which the cache stores as its own variant. */
const LOW_STOCK_ITEMS: TypedDocumentNode<PantryItems> = gql`
  fragment CacheUpdatersProbe_lowStockItems on Pantry {
    id
    itemsConnection(filters: { lowStock: true }) {
      totalCount
      edges {
        cursor
        node {
          id
        }
      }
    }
  }
`;

interface Row {
  __typename: 'PantryItem';
  id: string;
  quantity: number;
  item: { __typename: 'Item'; id: string; name: string };
}

const ROW: TypedDocumentNode<Row> = gql`
  fragment _AddedRowProbe on PantryItem {
    id
    quantity
    item {
      id
      name
    }
  }
`;

const edgeTo = (id: string): PantryItemEdge => ({
  __typename: 'PantryItemEdge',
  cursor: `cursor-${id}`,
  node: { __typename: 'PantryItem', id },
});

const pantryItem = (id: string) => ({ __typename: 'PantryItem', id });

/** `SyncScope` is `keyFields: false`: the cache cannot identify one. */
const unkeyable = { __typename: 'SyncScope', id: 'scope-1' };

function seedPantry(
  cache: InMemoryCache,
  id: string,
  itemIds: string[],
  {
    totalCount = itemIds.length,
    fragment = PANTRY_ITEMS,
  }: { totalCount?: number; fragment?: TypedDocumentNode<PantryItems> } = {},
): void {
  seedFragment(cache, {
    id: `Pantry:${id}`,
    fragment,
    data: {
      __typename: 'Pantry',
      id,
      itemsConnection: {
        __typename: 'PantryItemConnection',
        totalCount,
        edges: itemIds.map(edgeTo),
      },
    },
  });
}

const itemsOf = (
  cache: InMemoryCache,
  pantryId: string,
  fragment = PANTRY_ITEMS,
) =>
  cache.readFragment({ id: `Pantry:${pantryId}`, fragment })?.itemsConnection;

const idsOf = (
  cache: InMemoryCache,
  pantryId: string,
  fragment = PANTRY_ITEMS,
) => itemsOf(cache, pantryId, fragment)?.edges.map(edge => edge.node.id);

const addToPantryItems = createAddToParentConnectionUpdater(
  'Pantry',
  'itemsConnection',
  'PantryItem',
);

const removeFromPantryItems = createRemoveFromParentConnectionUpdater(
  'Pantry',
  'itemsConnection',
  'PantryItem',
);

beforeEach(() => {
  jest.clearAllMocks();
});

describe('createAddToParentConnectionUpdater', () => {
  // `cache.modify` runs the modifier once per cached variant of a keyed field,
  // so an item lands in every filtered variant unless the caller opts it out.
  it('adds to every cached variant of the field', () => {
    const cache = makeCache();
    seedPantry(cache, 'p-1', []);
    seedPantry(cache, 'p-1', [], { fragment: LOW_STOCK_ITEMS });

    addToPantryItems(cache, 'p-1', pantryItem('pi-1'));

    expect(idsOf(cache, 'p-1')).toEqual(['pi-1']);
    expect(idsOf(cache, 'p-1', LOW_STOCK_ITEMS)).toEqual(['pi-1']);
  });

  it('skips variants the caller opts out of', () => {
    const cache = makeCache();
    seedPantry(cache, 'p-1', []);
    seedPantry(cache, 'p-1', [], { fragment: LOW_STOCK_ITEMS });

    addToPantryItems(cache, 'p-1', pantryItem('pi-1'), {
      skipStoreField: name => name.includes('lowStock'),
    });

    expect(idsOf(cache, 'p-1')).toEqual(['pi-1']);
    expect(idsOf(cache, 'p-1', LOW_STOCK_ITEMS)).toEqual([]);
  });

  it('changes only the parent it names', () => {
    const cache = makeCache();
    seedPantry(cache, 'p-1', []);
    seedPantry(cache, 'p-2', []);

    addToPantryItems(cache, 'p-1', pantryItem('pi-1'));

    expect(idsOf(cache, 'p-1')).toEqual(['pi-1']);
    expect(idsOf(cache, 'p-2')).toEqual([]);
  });

  it('adds a new edge at the start by default', () => {
    const cache = makeCache();
    seedPantry(cache, 'p-1', ['pi-old']);

    expect(addToPantryItems(cache, 'p-1', pantryItem('pi-new'))).toBe(true);

    const items = itemsOf(cache, 'p-1');
    expect(items?.edges.map(edge => edge.node.id)).toEqual([
      'pi-new',
      'pi-old',
    ]);
    expect(items?.edges[0]).toMatchObject({
      __typename: 'PantryItemEdge',
      cursor: '',
    });
    expect(items?.totalCount).toBe(2);
  });

  it('adds a new edge at the end when position is end', () => {
    const cache = makeCache();
    seedPantry(cache, 'p-1', ['pi-old']);

    addToPantryItems(cache, 'p-1', pantryItem('pi-new'), { position: 'end' });

    const items = itemsOf(cache, 'p-1');
    expect(items?.edges.map(edge => edge.node.id)).toEqual([
      'pi-old',
      'pi-new',
    ]);
    expect(items?.edges[1]).toMatchObject({ __typename: 'PantryItemEdge' });
    expect(items?.totalCount).toBe(2);
  });

  it('prevents duplicates', () => {
    const cache = makeCache();
    seedPantry(cache, 'p-1', ['pi-1']);

    expect(addToPantryItems(cache, 'p-1', pantryItem('pi-1'))).toBe(false);

    expect(itemsOf(cache, 'p-1')).toEqual({
      __typename: 'PantryItemConnection',
      totalCount: 1,
      edges: [edgeTo('pi-1')],
    });
  });

  it('changes nothing for a parent the cache does not hold', () => {
    const cache = makeCache();
    seedPantry(cache, 'p-1', ['pi-1']);
    const before = cache.extract();

    expect(addToPantryItems(cache, 'p-missing', pantryItem('pi-2'))).toBe(
      false,
    );

    expect(cache.extract()).toEqual(before);
  });

  it('warns and changes nothing for a parent the cache cannot identify', () => {
    const add = createAddToParentConnectionUpdater(
      unkeyable.__typename,
      'itemsConnection',
      'PantryItem',
    );
    const cache = makeCache();

    expect(add(cache, unkeyable.id, pantryItem('pi-1'))).toBe(false);

    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('Parent entity not found'),
    );
    expect(cache.extract()).not.toHaveProperty('PantryItem:pi-1');
  });

  it('leaves the connection as it was for an item the cache cannot identify', () => {
    const cache = makeCache();
    seedPantry(cache, 'p-1', ['pi-1']);

    expect(addToPantryItems(cache, 'p-1', unkeyable)).toBe(false);

    expect(idsOf(cache, 'p-1')).toEqual(['pi-1']);
  });
});

describe('adding an entity the cache already holds', () => {
  const addRow = createAddToParentConnectionUpdater<Row>(
    'Pantry',
    'itemsConnection',
    'PantryItem',
  );
  const created: Row = {
    __typename: 'PantryItem',
    id: 'pi-1',
    quantity: 2,
    item: { __typename: 'Item', id: 'item-milk', name: 'Milk' },
  };
  const RENAMED_ITEM: TypedDocumentNode<Row['item']> = gql`
    fragment _RenamedItemProbe on Item {
      id
      name
    }
  `;
  const cacheWithPantry = () => {
    const cache = makeCache();
    seedPantry(cache, 'p-1', []);
    return cache;
  };

  // A mutation's result is normalized before its update runs; merging the raw
  // response again stored the row's item inline, so an edit to the item no
  // longer reached the row.
  it('links the row it holds, leaving its nested entities as references', () => {
    const cache = cacheWithPantry();
    seedFragment(cache, {
      id: 'PantryItem:pi-1',
      fragment: ROW,
      data: created,
    });

    addRow(cache, 'p-1', created);

    const row = cache.extract()['PantryItem:pi-1'];
    expect(row?.item).toEqual({ __ref: 'Item:item-milk' });
    seedFragment(cache, {
      id: 'Item:item-milk',
      fragment: RENAMED_ITEM,
      data: { __typename: 'Item', id: 'item-milk', name: 'Whole milk' },
    });
    expect(
      cache.readFragment({ id: 'PantryItem:pi-1', fragment: ROW })?.item.name,
    ).toBe('Whole milk');
  });

  it('writes a row the cache lacks from the object', () => {
    const cache = cacheWithPantry();

    addRow(cache, 'p-1', created);

    expect(cache.extract()['PantryItem:pi-1']).toMatchObject({ quantity: 2 });
    expect(idsOf(cache, 'p-1')).toEqual(['pi-1']);
  });
});

describe('createRemoveFromParentConnectionUpdater', () => {
  it('removes the edge with the matching item id', () => {
    const cache = makeCache();
    seedPantry(cache, 'p-1', ['pi-1', 'pi-2']);

    removeFromPantryItems(cache, 'p-1', 'pi-1');

    const items = itemsOf(cache, 'p-1');
    expect(items?.edges.map(edge => edge.node.id)).toEqual(['pi-2']);
    expect(items?.totalCount).toBe(1);
  });

  it('changes only the parent it names', () => {
    const cache = makeCache();
    seedPantry(cache, 'p-1', ['pi-1']);
    seedPantry(cache, 'p-2', ['pi-1']);

    removeFromPantryItems(cache, 'p-2', 'pi-1');

    expect(idsOf(cache, 'p-1')).toEqual(['pi-1']);
    expect(idsOf(cache, 'p-2')).toEqual([]);
  });

  it('evicts the item and collects what only it held when evictItem is true', () => {
    const cache = makeCache();
    seedPantry(cache, 'p-1', ['pi-1']);
    seedFragment(cache, {
      id: 'PantryItem:pi-1',
      fragment: ROW,
      data: {
        __typename: 'PantryItem',
        id: 'pi-1',
        item: { __typename: 'Item', id: 'item-milk' },
      },
    });

    expect(
      removeFromPantryItems(cache, 'p-1', 'pi-1', { evictItem: true }),
    ).toBe(true);

    const extract = cache.extract();
    expect(extract).not.toHaveProperty('PantryItem:pi-1');
    // Only the evicted row referenced the item, so only a gc removes it.
    expect(extract).not.toHaveProperty('Item:item-milk');
    expect(idsOf(cache, 'p-1')).toEqual([]);
  });

  it('does not evict by default', () => {
    const cache = makeCache();
    seedPantry(cache, 'p-1', ['pi-1']);

    removeFromPantryItems(cache, 'p-1', 'pi-1');

    expect(cache.extract()).toHaveProperty('PantryItem:pi-1');
    expect(idsOf(cache, 'p-1')).toEqual([]);
  });

  it('clamps totalCount to 0', () => {
    const cache = makeCache();
    seedPantry(cache, 'p-1', ['pi-1'], { totalCount: 0 });

    removeFromPantryItems(cache, 'p-1', 'pi-1');

    expect(itemsOf(cache, 'p-1')?.totalCount).toBe(0);
  });

  it('changes nothing for a parent the cache does not hold', () => {
    const cache = makeCache();
    seedPantry(cache, 'p-1', ['pi-1']);
    const before = cache.extract();

    expect(removeFromPantryItems(cache, 'p-missing', 'pi-1')).toBe(false);

    expect(cache.extract()).toEqual(before);
  });

  it('warns and changes nothing for a parent the cache cannot identify', () => {
    const remove = createRemoveFromParentConnectionUpdater(
      unkeyable.__typename,
      'itemsConnection',
      'PantryItem',
    );
    const cache = makeCache();
    seedPantry(cache, 'p-1', ['pi-1']);
    const before = cache.extract();

    expect(remove(cache, unkeyable.id, 'pi-1')).toBe(false);

    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('Parent entity not found'),
    );
    expect(cache.extract()).toEqual(before);
  });

  it('reports whether an edge was removed', () => {
    const cache = makeCache();
    seedPantry(cache, 'p-1', ['pi-1']);

    expect(removeFromPantryItems(cache, 'p-1', 'pi-1')).toBe(true);
    expect(removeFromPantryItems(cache, 'p-1', 'pi-9')).toBe(false);
  });
});

describe('direct cache helpers', () => {
  const STORAGE_LOCATION = gql`
    fragment ProbeStorageLocation on StorageLocation {
      id
      name
    }
  `;

  const seedLocation = (
    cache: InMemoryCache,
    id: string,
    name = 'Freezer',
  ): void => {
    seedFragment(cache, {
      id: `StorageLocation:${id}`,
      fragment: STORAGE_LOCATION,
      fragmentName: 'ProbeStorageLocation',
      data: {
        __typename: 'StorageLocation',
        id,
        name,
      },
    });
  };

  describe('safeEvict', () => {
    it('removes the entity from the extract', () => {
      const cache = makeCache();
      seedLocation(cache, 'loc-1');
      expect(cache.extract()).toHaveProperty('StorageLocation:loc-1');

      safeEvict(cache, 'StorageLocation', 'loc-1');

      expect(cache.extract()).not.toHaveProperty('StorageLocation:loc-1');
    });

    it('leaves the cache as it was for an id it does not hold', () => {
      const cache = makeCache();
      seedLocation(cache, 'loc-1');
      const before = cache.extract();

      safeEvict(cache, 'StorageLocation', 'loc-missing');

      expect(cache.extract()).toEqual(before);
    });
  });

  describe('safeEvictMany', () => {
    it('removes every named entity in one pass', () => {
      const cache = makeCache();
      seedLocation(cache, 'loc-1');
      seedLocation(cache, 'loc-2');
      seedLocation(cache, 'loc-3');

      safeEvictMany(cache, [
        { typename: 'StorageLocation', id: 'loc-1' },
        { typename: 'StorageLocation', id: 'loc-3' },
      ]);

      const extract = cache.extract();
      expect(extract).not.toHaveProperty('StorageLocation:loc-1');
      expect(extract).toHaveProperty('StorageLocation:loc-2');
      expect(extract).not.toHaveProperty('StorageLocation:loc-3');
    });

    // An explicit write retains its entity; one left retained is a root `gc()`
    // skips and `extract()` pins under `__META.extraRootIds` for the next launch.
    it('releases what it evicts, so nothing is pinned as a retained root', () => {
      const cache = makeCache();
      seedLocation(cache, 'loc-1');
      seedLocation(cache, 'loc-1', 'Pantry');

      safeEvictMany(cache, [{ typename: 'StorageLocation', id: 'loc-1' }]);

      const extract = cache.extract();
      expect(extract).not.toHaveProperty('StorageLocation:loc-1');
      expect(extract.__META?.extraRootIds ?? []).not.toContain(
        'StorageLocation:loc-1',
      );
    });

    it('removes the ids it holds and passes over the rest', () => {
      const cache = makeCache();
      seedLocation(cache, 'loc-1');
      seedLocation(cache, 'loc-2');

      safeEvictMany(cache, [
        { typename: 'StorageLocation', id: 'loc-missing' },
        { typename: 'StorageLocation', id: 'loc-1' },
      ]);

      const extract = cache.extract();
      expect(extract).not.toHaveProperty('StorageLocation:loc-1');
      expect(extract).toHaveProperty('StorageLocation:loc-2');
    });
  });
});

interface Homes {
  me: {
    __typename: 'User';
    id: string;
    homesConnection: {
      __typename: 'HomeConnection';
      totalCount: number;
      edges: Array<{
        __typename: 'HomeEdge';
        node: { __typename: 'Home'; id: string; name: string };
      }>;
    };
  };
}

/**
 * A delete's response writes the deleted row back as an `{ id }` stub. An edge
 * left pointing at it would then resolve to a row missing every other field,
 * and the whole list would read incomplete.
 */
describe('an evicting removal', () => {
  const HOMES: TypedDocumentNode<Homes> = gql`
    query EvictingRemovalProbe {
      me {
        id
        homesConnection {
          totalCount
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
  const STUB = gql`
    fragment EvictingRemovalStub on Home {
      id
    }
  `;
  const edge = (
    id: string,
  ): Homes['me']['homesConnection']['edges'][number] => ({
    __typename: 'HomeEdge',
    node: { __typename: 'Home', id, name: id },
  });

  it('drops the edge too, so the response stub cannot bring the row back', () => {
    const cache = makeCache();
    seedQuery(cache, {
      query: HOMES,
      data: {
        me: {
          __typename: 'User',
          id: 'user-1',
          homesConnection: {
            __typename: 'HomeConnection',
            totalCount: 2,
            edges: [edge('home-1'), edge('home-2')],
          },
        },
      },
    });

    createRemoveFromParentConnectionUpdater('User', 'homesConnection', 'Home')(
      cache,
      'user-1',
      'home-2',
      { evictItem: true },
    );
    seedFragment(cache, {
      fragment: STUB,
      data: { __typename: 'Home', id: 'home-2' },
    });

    const read = cache.diff({
      query: HOMES,
      returnPartialData: false,
      optimistic: false,
    });
    expect(read.complete).toBe(true);
    expect(read.result).toMatchObject({
      me: {
        homesConnection: {
          totalCount: 1,
          edges: [{ node: { id: 'home-1' } }],
        },
      },
    });
  });
});
