import { gql } from '@apollo/client';
import { makeCache } from '#apollo/cache';
import { scopeStorage } from '#apollo/offline/ApolloCachePersistence';
import { seedFragment } from '#/test-utils/apolloMockProvider';
import { CopySource_ShoppingListFragmentDoc } from '#features/shoppingList/cache/copySource.generated';
import { ListFeed_ShardFragmentDoc } from '#features/shoppingList/offline/listFeed.generated';
import { forgetShardMemory } from '#features/shoppingList/offline/listShards';
import { COPYABLE_ITEM_LIMIT, readCopyableList } from '../copySource';

const ID = 'template-1';

const LIST_ROW = gql`
  fragment CopySourceTestRow on ShoppingList {
    id
    version
    name
    description
    budgetAmount {
      amount
      currencyCode
    }
    tags
    homeId
  }
`;

const line = (id: string) => ({
  id,
  itemName: `Line ${id}`,
  sortOrder: id,
});

const lines = (ids: string[], hasNextPage = false) => ({
  edges: ids.map(id => ({ node: line(id) })),
  pageInfo: {
    hasNextPage,
    endCursor: ids.length > 0 ? `after-${ids.join('-')}` : null,
  },
});

const seedCopyable = (
  cache: ReturnType<typeof makeCache>,
  open: ReturnType<typeof lines>,
  bought: ReturnType<typeof lines>,
) =>
  seedFragment(cache, {
    fragment: CopySource_ShoppingListFragmentDoc,
    fragmentName: 'copySource_shoppingList',
    variables: { copyableItemLimit: COPYABLE_ITEM_LIMIT },
    data: {
      __typename: 'ShoppingList',
      id: ID,
      name: 'Weekly',
      unpurchasedLines: open,
      purchasedLines: bought,
    },
  });

const copiedIds = (source: ReturnType<typeof readCopyableList>) =>
  source.coverage === 'complete'
    ? source.list.lines.map(copied => copied.id)
    : [];

beforeEach(() => {
  forgetShardMemory();
});

afterEach(() => {
  scopeStorage.remove(ID);
});

describe('the list a copy starts from', () => {
  it('holds none of a list the device never read', () => {
    expect(readCopyableList(makeCache(), ID)).toEqual({ coverage: 'none' });
  });

  it('holds back a list the device holds only the start of', () => {
    const cache = makeCache();
    seedCopyable(cache, lines(['a', 'b'], true), lines([]));

    expect(readCopyableList(cache, ID)).toEqual({ coverage: 'partial' });
  });

  it('returns every line of a list the device holds whole', () => {
    const cache = makeCache();
    seedCopyable(cache, lines(['a']), lines(['b']));

    const source = readCopyableList(cache, ID);
    expect(source).toMatchObject({
      coverage: 'complete',
      list: { id: ID, name: 'Weekly' },
    });
    expect(copiedIds(source)).toEqual(['a', 'b']);
  });

  it('reads a list stored on the device but not in memory, whole', () => {
    const stored = makeCache();
    const wholeVariant = (ids: string[]) => ({
      totalCount: ids.length,
      edges: ids.map(id => ({ cursor: id, node: line(id) })),
      pageInfo: { hasNextPage: false, endCursor: ids.at(-1) ?? null },
    });
    seedFragment(stored, {
      fragment: ListFeed_ShardFragmentDoc,
      fragmentName: 'listFeed_shard',
      data: {
        __typename: 'ShoppingList',
        id: ID,
        open: wholeVariant(['a', 'b']),
        purchased: wholeVariant(['c']),
        collaboratorsConnection: {
          totalCount: 0,
          edges: [],
          pageInfo: { hasNextPage: false, endCursor: null },
        },
      },
    });
    scopeStorage.write(
      ID,
      JSON.stringify(
        stored.readFragment({
          id: `ShoppingList:${ID}`,
          fragment: ListFeed_ShardFragmentDoc,
          fragmentName: 'listFeed_shard',
        }),
      ),
    );
    // Launch restores every list's own row; its lines stay on disk.
    const cache = makeCache();
    seedFragment(cache, {
      fragment: LIST_ROW,
      fragmentName: 'CopySourceTestRow',
      data: { __typename: 'ShoppingList', id: ID, name: 'Weekly' },
    });

    const source = readCopyableList(cache, ID);
    expect(source.coverage).toBe('complete');
    expect(copiedIds(source)).toEqual(['a', 'b', 'c']);
  });
});
