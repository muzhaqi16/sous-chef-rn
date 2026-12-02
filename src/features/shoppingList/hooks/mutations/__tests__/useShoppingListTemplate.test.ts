import { gql } from '@apollo/client';
import {
  recordMock,
  renderHookWithApollo,
  seedCache,
  seedFragment,
} from '#/test-utils/apolloMockProvider';
import { makeCache } from '#apollo/cache';
import { scopeStorage } from '#apollo/offline/ApolloCachePersistence';
import { ListFeed_ShardFragmentDoc } from '#features/shoppingList/offline/listFeed.generated';
import { forgetShardMemory } from '#features/shoppingList/offline/listShards';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import {
  AddItemToShoppingListDocument,
  CreateShoppingListDocument,
  GetShoppingListDetailsDocument,
  GetShoppingListItemsFilteredDocument,
  MarkShoppingListAsTemplateDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import { CopySource_ShoppingListFragmentDoc } from '#features/shoppingList/cache/copySource.generated';
import { useShoppingListTemplate } from '../useShoppingListTemplate';
import { useStore } from '#store';
import { toastService } from '#services/toastService';
import { t } from '#i18n';
import { money } from '#/test-utils/fixtures/money';
import { ListStatus } from '#graphql/generated/schemaTypes';

const LIST_FRAGMENT = gql`
  fragment useShoppingListTemplate_list on ShoppingList {
    id
    status
    templateName
    version
    updatedAt
  }
`;

const LIST = {
  __typename: 'ShoppingList',
  id: 'list-1',
  status: ListStatus.Active,
  templateName: null,
  version: 1,
  updatedAt: '2026-01-01T00:00:00Z',
};

const readTemplate = (cache: ReturnType<typeof seedCache>) =>
  cache.readFragment<{ status: ListStatus; templateName: string | null }>({
    id: cache.identify({ __typename: 'ShoppingList', id: 'list-1' }),
    fragment: LIST_FRAGMENT,
    fragmentName: 'useShoppingListTemplate_list',
    optimistic: true,
  });

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useShoppingListTemplate', () => {
  it('markAsTemplate writes the TEMPLATE status optimistically; a queued (null) result keeps it and returns true', async () => {
    const cache = seedCache([LIST]);
    const { result } = renderHookWithApollo(() => useShoppingListTemplate(), {
      cache,
      operationMocks: [
        {
          request: {
            query: MarkShoppingListAsTemplateDocument,
            variables: () => true,
          },
          result: { data: { markShoppingListAsTemplate: null } },
        },
      ],
    });

    let resolved: boolean | undefined;
    await drained(async () => {
      const promise = result.current.markAsTemplate('list-1', 'Weekly Staples');
      expect(readTemplate(cache)?.status).toBe(ListStatus.Template);
      expect(readTemplate(cache)?.templateName).toBe('Weekly Staples');
      resolved = await promise;
    });

    expect(resolved).toBe(true);
    expect(readTemplate(cache)?.status).toBe(ListStatus.Template);
  });

  it('markAsTemplate reverts and returns false on a rejection', async () => {
    const cache = seedCache([LIST]);
    const { result } = renderHookWithApollo(() => useShoppingListTemplate(), {
      cache,
      operationMocks: [
        {
          request: {
            query: MarkShoppingListAsTemplateDocument,
            variables: () => true,
          },
          result: {
            data: {
              markShoppingListAsTemplate: {
                __typename: 'ValidationError',
                code: 'VALIDATION_FAILED',
                message: 'bad',
                issues: [{ path: 'templateName' }],
              },
            },
          },
        },
      ],
    });

    let resolved: boolean | undefined;
    resolved = await drained(() => result.current.markAsTemplate('list-1', ''));

    expect(resolved).toBe(false);
    await drainTimers();
    expect(readTemplate(cache)?.status).toBe(ListStatus.Active);
  });

  describe('createFromTemplate copies the template on the device', () => {
    const USER = {
      id: 'user-1',
      email: 'tani@example.com',
      emailVerified: true,
      onBoarded: true,
    };

    const TEMPLATE = {
      __typename: 'ShoppingList',
      id: 'template-1',
      version: 1,
      name: 'Weekly Staples',
      description: 'Every week',
      budgetAmount: money(40),
      tags: ['staples'],
      homeId: 'home-1',
      unpurchasedLines: {
        __typename: 'ShoppingListItemConnection',
        pageInfo: {
          __typename: 'PageInfo',
          hasNextPage: false,
          endCursor: null,
        },
        edges: [
          {
            __typename: 'ShoppingListItemEdge',
            node: {
              __typename: 'ShoppingListItem',
              id: 'src-1',
              version: 1,
              itemName: 'Tomatoes',
              quantity: 2,
              quantityInput: '2',
              category: 'Produce',
              notes: null,
              unitName: 'pc',
              sortOrder: 'a0',
              item: { __typename: 'Item', id: 'item-1', version: 1 },
              unit: { __typename: 'Unit', id: 'unit-1' },
            },
          },
        ],
      },
      purchasedLines: {
        __typename: 'ShoppingListItemConnection',
        pageInfo: {
          __typename: 'PageInfo',
          hasNextPage: false,
          endCursor: null,
        },
        edges: [
          {
            __typename: 'ShoppingListItemEdge',
            node: {
              __typename: 'ShoppingListItem',
              id: 'src-2',
              version: 1,
              itemName: 'Milk',
              quantity: 1,
              quantityInput: '1',
              category: 'Dairy',
              notes: null,
              unitName: 'l',
              sortOrder: 'a1',
              item: { __typename: 'Item', id: 'item-2', version: 1 },
              unit: { __typename: 'Unit', id: 'unit-2' },
            },
          },
        ],
      },
    };

    const seedTemplate = () =>
      seedCache([
        {
          data: TEMPLATE,
          fragment: CopySource_ShoppingListFragmentDoc,
          fragmentName: 'copySource_shoppingList',
        },
      ]);

    /** Queued: the offline queue answers a create with a null payload. */
    const queuedCreate = () =>
      recordMock(CreateShoppingListDocument, {
        data: { createShoppingList: null },
      });

    const queuedAdd = () =>
      recordMock(AddItemToShoppingListDocument, {
        data: { addItemsToShoppingList: null },
      });

    beforeEach(() => {
      useStore.setState({ user: USER, apiReachable: false, isOnline: false });
    });

    afterEach(() => {
      useStore.setState({ user: null, apiReachable: true, isOnline: true });
      jest.clearAllMocks();
    });

    it('creates the list and adds every line under client-minted ids, with the API unreachable', async () => {
      const create = queuedCreate();
      const add = queuedAdd();
      const cache = seedTemplate();
      const { result } = renderHookWithApollo(() => useShoppingListTemplate(), {
        cache,
        operationMocks: [create.mock, add.mock],
      });

      let newId: string | null = null;
      newId = await drained(() =>
        result.current.createFromTemplate('template-1', 'Groceries'),
      );

      expect(newId).toBeTruthy();
      expect(create.fired).toHaveLength(1);
      expect(create.fired[0]).toMatchObject({
        input: {
          id: newId,
          name: 'Groceries',
          description: 'Every week',
          budgetAmount: { amount: 40, currencyCode: 'USD' },
          homeId: 'home-1',
        },
      });

      // Both purchase states are copied, in the create, and the fresh rows
      // carry the ids the device minted — that is what makes the replay converge.
      expect(add.fired).toHaveLength(0);
      const fired = create.fired[0] as {
        input?: {
          items?: Array<{ id?: string; item: { itemId?: string } }>;
        };
      };
      expect(fired.input?.items?.map(i => i.item.itemId)).toEqual([
        'item-1',
        'item-2',
      ]);

      // The copy is in the cache, under the minted id, before any server answer.
      const copied = cache.readFragment<{ name: string }>({
        id: cache.identify({ __typename: 'ShoppingList', id: newId! }),
        fragment: LIST_FRAGMENT,
        fragmentName: 'useShoppingListTemplate_list',
        optimistic: true,
      });
      expect(copied).not.toBeNull();
      const lineIds = fired.input?.items?.map(i => i.id) ?? [];
      expect(lineIds).toHaveLength(2);
      for (const lineId of lineIds) {
        expect(cache.extract(true)[`ShoppingListItem:${lineId}`]).toBeDefined();
      }
    });

    // In the order the API lists them, so the list screen's first page lands
    // over rows in the same order rather than dropping some.
    it("lays the copy's lines out in the template's order", async () => {
      const cache = seedTemplate();
      const { result } = renderHookWithApollo(() => useShoppingListTemplate(), {
        cache,
        operationMocks: [queuedCreate().mock, queuedAdd().mock],
      });

      const newId = await drained(() =>
        result.current.createFromTemplate('template-1', 'Groceries'),
      );

      const store = cache.extract(true);
      const open = store[`ShoppingList:${newId ?? ''}`]?.[
        'itemsConnection:{"filters":{"isPurchased":false}}'
      ] as { edges: Array<{ node: { __ref: string } }> } | undefined;
      expect(open?.edges.map(edge => store[edge.node.__ref]?.itemName)).toEqual(
        ['Tomatoes', 'Milk'],
      );
    });

    it('overrides the template home with the one the caller picked', async () => {
      const create = queuedCreate();
      const add = queuedAdd();
      const { result } = renderHookWithApollo(() => useShoppingListTemplate(), {
        cache: seedTemplate(),
        operationMocks: [create.mock, add.mock],
      });

      await drained(() =>
        result.current.createFromTemplate('template-1', 'G', 'home-2'),
      );

      expect(create.fired[0]).toMatchObject({ input: { homeId: 'home-2' } });
    });

    it('refuses when the template is not cached, without firing anything', async () => {
      const create = queuedCreate();
      const add = queuedAdd();
      const { result } = renderHookWithApollo(() => useShoppingListTemplate(), {
        operationMocks: [create.mock, add.mock],
      });

      let newId: string | null = 'unset';
      newId = await drained(() =>
        result.current.createFromTemplate('template-1'),
      );

      expect(newId).toBeNull();
      expect(create.fired).toHaveLength(0);
      expect(add.fired).toHaveLength(0);
    });

    /** The template as held when only its first open line has arrived. */
    const seedPartTemplate = () =>
      seedCache([
        {
          data: {
            ...TEMPLATE,
            unpurchasedLines: {
              ...TEMPLATE.unpurchasedLines,
              pageInfo: {
                __typename: 'PageInfo',
                hasNextPage: true,
                endCursor: 'c-src-1',
              },
            },
          },
          fragment: CopySource_ShoppingListFragmentDoc,
          fragmentName: 'copySource_shoppingList',
        },
      ]);

    it('creates nothing offline from a template the device holds only part of', async () => {
      const create = queuedCreate();
      const add = queuedAdd();
      const cache = seedPartTemplate();
      const { result } = renderHookWithApollo(() => useShoppingListTemplate(), {
        cache,
        operationMocks: [create.mock, add.mock],
      });

      const newId = await drained(() =>
        result.current.createFromTemplate('template-1', 'Groceries'),
      );

      expect(newId).toBeNull();
      expect(create.fired).toHaveLength(0);
      expect(
        Object.keys(cache.extract(true)).filter(key =>
          key.startsWith('ShoppingList:'),
        ),
      ).toEqual(['ShoppingList:template-1']);
      expect(toastService.error).toHaveBeenCalledWith(
        t('shoppingListScreens.copySourceNotLoaded'),
      );
    });

    it('loads the rest of a template it holds part of while online, then copies every line', async () => {
      useStore.setState({ apiReachable: true, isOnline: true });
      const create = queuedCreate();
      const add = queuedAdd();
      const linesPage = (
        isPurchased: boolean,
        after: string | null,
        ids: string[],
        hasNextPage: boolean,
      ) => ({
        request: {
          query: GetShoppingListItemsFilteredDocument,
          // A first page is asked for with no cursor at all.
          variables: (variables: Record<string, unknown>) =>
            variables.isPurchased === isPurchased &&
            (variables.after ?? null) === after,
        },
        result: {
          data: {
            shoppingList: {
              __typename: 'ShoppingList',
              id: 'template-1',
              itemsConnection: {
                edges: ids.map(id => ({
                  cursor: `c-${id}`,
                  node: {
                    id,
                    itemName: id,
                    item: { id: `item-${id.slice(4)}` },
                    shoppingList: { id: 'template-1' },
                  },
                })),
                pageInfo: { hasNextPage, endCursor: `c-${ids.at(-1)}` },
                totalCount: ids.length,
              },
            },
          },
        },
      });
      const { result } = renderHookWithApollo(() => useShoppingListTemplate(), {
        cache: seedPartTemplate(),
        operationMocks: [
          create.mock,
          add.mock,
          linesPage(false, null, ['src-1', 'src-3'], true),
          linesPage(false, 'c-src-3', ['src-4'], false),
          linesPage(true, null, ['src-2'], false),
        ],
      });

      await drained(() =>
        result.current.createFromTemplate('template-1', 'Groceries'),
      );

      const fired = create.fired[0] as {
        input?: { items?: Array<{ item: { itemId?: string } }> };
      };
      expect(fired.input?.items?.map(i => i.item.itemId)).toEqual([
        'item-1',
        'item-3',
        'item-4',
        'item-2',
      ]);
    });

    // The picker lists a template by name only, so its own fields load too.
    it('loads the fields of a template the device never read while online, then copies it', async () => {
      useStore.setState({ apiReachable: true, isOnline: true });
      const create = queuedCreate();
      const details = recordMock(GetShoppingListDetailsDocument, {
        data: {
          shoppingList: {
            id: 'template-1',
            name: 'Weekly Staples',
            description: 'Every week',
            budgetAmount: money(40),
            tags: ['staples'],
            homeId: 'home-1',
          },
        },
      });
      const lines = (isPurchased: boolean, id: string) =>
        recordMock(GetShoppingListItemsFilteredDocument, {
          match: variables => variables.isPurchased === isPurchased,
          data: {
            shoppingList: {
              id: 'template-1',
              itemsConnection: {
                edges: [
                  {
                    cursor: `c-${id}`,
                    node: {
                      id,
                      itemName: id,
                      item: { id: `item-${id}` },
                      shoppingList: { id: 'template-1' },
                    },
                  },
                ],
                pageInfo: { hasNextPage: false, endCursor: `c-${id}` },
                totalCount: 1,
              },
            },
          },
        });
      const { result } = renderHookWithApollo(() => useShoppingListTemplate(), {
        operationMocks: [
          create.mock,
          queuedAdd().mock,
          details.mock,
          lines(false, 'open').mock,
          lines(true, 'bought').mock,
        ],
      });

      await drained(() =>
        result.current.createFromTemplate('template-1', 'Groceries'),
      );

      expect(details.fired).toHaveLength(1);
      expect(create.fired[0]).toMatchObject({
        input: {
          name: 'Groceries',
          description: 'Every week',
          budgetAmount: { amount: 40, currencyCode: 'USD' },
          homeId: 'home-1',
          items: [
            { item: { itemId: 'item-open' } },
            { item: { itemId: 'item-bought' } },
          ],
        },
      });
    });

    it('stops after ten pages of a list that never ends, and copies nothing', async () => {
      useStore.setState({ apiReachable: true, isOnline: true });
      const create = queuedCreate();
      const pageNumber = (after: unknown) =>
        typeof after === 'string' ? Number(after.slice(2)) + 1 : 0;
      const endless = recordMock(GetShoppingListItemsFilteredDocument, {
        match: variables => variables.isPurchased === false,
        maxUsageCount: 20,
        dataFor: variables => {
          const n = pageNumber(variables.after);
          return {
            shoppingList: {
              id: 'template-1',
              itemsConnection: {
                edges: [
                  {
                    cursor: `c-${n}`,
                    node: {
                      id: `line-${n}`,
                      shoppingList: { id: 'template-1' },
                    },
                  },
                ],
                pageInfo: { hasNextPage: true, endCursor: `c-${n}` },
                totalCount: 1000,
              },
            },
          };
        },
      });
      const bought = recordMock(GetShoppingListItemsFilteredDocument, {
        match: variables => variables.isPurchased === true,
        data: {
          shoppingList: {
            __typename: 'ShoppingList',
            id: 'template-1',
            itemsConnection: {
              edges: [],
              pageInfo: { hasNextPage: false, endCursor: null },
              totalCount: 0,
            },
          },
        },
      });
      const { result } = renderHookWithApollo(() => useShoppingListTemplate(), {
        cache: seedPartTemplate(),
        operationMocks: [create.mock, endless.mock, bought.mock],
      });

      const newId = await drained(() =>
        result.current.createFromTemplate('template-1', 'Groceries'),
      );

      expect(newId).toBeNull();
      expect(endless.fired).toHaveLength(10);
      expect(create.fired).toHaveLength(0);
    });

    // The picker carries no lines: offline, the list feed's stored copy is the source.
    it('copies a template stored on the device, not opened since launch, offline', async () => {
      const stored = makeCache();
      const variant = (lines: Array<{ id: string; itemId: string }>) => ({
        totalCount: lines.length,
        edges: lines.map(({ id, itemId }) => ({
          cursor: id,
          node: { id, itemName: id, item: { id: itemId } },
        })),
        pageInfo: { hasNextPage: false, endCursor: lines.at(-1)?.id ?? null },
      });
      seedFragment(stored, {
        fragment: ListFeed_ShardFragmentDoc,
        fragmentName: 'listFeed_shard',
        data: {
          __typename: 'ShoppingList',
          id: 'template-1',
          open: variant([
            { id: 'src-1', itemId: 'item-1' },
            { id: 'src-3', itemId: 'item-3' },
          ]),
          purchased: variant([{ id: 'src-2', itemId: 'item-2' }]),
          collaboratorsConnection: {
            totalCount: 0,
            edges: [],
            pageInfo: { hasNextPage: false, endCursor: null },
          },
        },
      });
      scopeStorage.write(
        'template-1',
        JSON.stringify(
          stored.readFragment({
            id: 'ShoppingList:template-1',
            fragment: ListFeed_ShardFragmentDoc,
            fragmentName: 'listFeed_shard',
          }),
        ),
      );
      forgetShardMemory();
      // Launch restores the template's own row; its lines stay on disk.
      const { unpurchasedLines, purchasedLines, ...row } = TEMPLATE;
      const create = queuedCreate();
      const { result } = renderHookWithApollo(() => useShoppingListTemplate(), {
        cache: seedCache([row]),
        operationMocks: [create.mock, queuedAdd().mock],
      });

      await drained(() =>
        result.current.createFromTemplate('template-1', 'Groceries'),
      );
      scopeStorage.remove('template-1');

      const fired = create.fired[0] as {
        input?: { items?: Array<{ item: { itemId?: string } }> };
      };
      expect(fired.input?.items?.map(i => i.item.itemId)).toEqual([
        'item-1',
        'item-3',
        'item-2',
      ]);
    });

    it('names the copy after the template when the caller gives no name', async () => {
      const create = queuedCreate();
      const add = queuedAdd();
      const { result } = renderHookWithApollo(() => useShoppingListTemplate(), {
        cache: seedTemplate(),
        operationMocks: [create.mock, add.mock],
      });

      await drained(() => result.current.createFromTemplate('template-1'));

      expect(create.fired[0]).toMatchObject({
        input: { name: 'Weekly Staples (Copy)' },
      });
    });
  });
});
