/**
 * Writes still queued behind a replay are moved onto what the server answered:
 * the version an edit returned, and the row a merged create survives as. Both
 * are written to the queue itself, so a restart mid-drain keeps them.
 */
import { makeCache } from '#apollo/cache';
import { storage } from '#store/deviceStorage';
import { useStore } from '#store';
import {
  makeQueuedMutation,
  queuedMutationFor,
} from '#/test-utils/queuedMutation';
import {
  AdjustPantryItemQuantityDocument,
  BulkCreatePantryItemsDocument,
  CreatePantryItemDocument,
  CreatePantryItemUsageDocument,
  DeletePantryItemDocument,
  RestockPantryItemDocument,
  UpdatePantryItemDocument,
  UpdatePantryItemQuantityDocument,
} from '#features/pantry/graphql/pantry.generated';
import {
  AddItemToShoppingListDocument,
  BulkRemoveItemsFromShoppingListDocument,
  UpdateShoppingListItemDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import {
  CreateMealPlanItemDocument,
  DeleteMealPlanItemDocument,
  UpdateMealPlanItemDocument,
} from '#features/mealPlan/graphql/mealPlan.generated';
import { RecordPantryStockCheckDocument } from '#features/pantry/hooks/useStockCheck.generated';
import {
  AddDietaryRestrictionDocument,
  RemoveDietaryRestrictionDocument,
  UpdateDietaryRestrictionDocument,
} from '#operations/user/user.generated';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { toastService } from '#services/toastService';
import { t } from '#i18n';
import { handleQueueFailure } from '../queueFailureHandler';
import { pendingWritesOf } from '#apollo/pendingWrites/pendingWrites';
import { QueueManager } from '../queueManager';
import { QUEUE_STORAGE_KEY, queueStore } from '../queueStore';
import { QueueStatus } from '../types';

jest.mock('#store', () => ({
  useStore: {
    getState: jest.fn(),
    setState: jest.fn(),
    subscribe: jest.fn(),
  },
}));

const mockClient = {
  mutate: jest.fn(),
  query: jest.fn(),
  refetchQueries: jest.fn(() => Promise.resolve([])),
  cache: makeCache(),
};
jest.mock('#apollo/clientRegistry', () => ({
  getApolloClient: () => mockClient,
  requireApolloClient: () => mockClient,
  registerApolloClient: jest.fn(),
  clearApolloClient: jest.fn(),
}));

// Within the queue's 90-day horizon, in the order the writes were made.
const NOW = Date.now();

const pantryItemPayload = (id: string, version: number) => ({
  __typename: 'UpdatePantryItemPayload',
  pantryItem: { __typename: 'PantryItem', id, version },
});

const stackAt = (version: number) => ({
  __typename: 'PantryItem',
  id: 'row-1',
  version,
});

/** The server holds `row-1` at `serverVersion` and refuses a set at any other. */
const quantitySetAgainst =
  (serverVersion: number) =>
  ({ variables }: { variables: { input: { version?: number } } }) =>
    Promise.resolve({
      data: {
        updatePantryItemQuantity:
          variables.input.version === serverVersion
            ? {
                __typename: 'UpdatePantryItemQuantityPayload',
                pantryItem: stackAt(serverVersion + 1),
              }
            : {
                __typename: 'ConflictError',
                code: ErrorCode.VersionConflict,
                message: 'The pantry item changed',
              },
      },
    });

const queueQuantitySetAtV5 = () =>
  queueStore.addMutation(
    makeQueuedMutation({
      id: 'set',
      ...queuedMutationFor(UpdatePantryItemQuantityDocument),
      variables: {
        input: { id: 'row-1', quantity: '4', version: 5 },
      },
      createdAt: NOW + 1,
    }),
  );

const queueAdjustAtV5 = () =>
  queueStore.addMutation(
    makeQueuedMutation({
      id: 'adjust',
      ...queuedMutationFor(AdjustPantryItemQuantityDocument),
      variables: {
        input: {
          id: 'row-1',
          newQuantity: 3,
          reason: 'recount',
          version: 5,
        },
      },
      createdAt: NOW,
    }),
  );

/** A replay of a write the server already applied: the row as it stands. */
const convergedAdjustAt = (version: number) => ({
  data: {
    adjustPantryItemQuantity: {
      __typename: 'AdjustPantryItemQuantityPayload',
      converged: true,
      pantryItem: stackAt(version),
    },
  },
});

const sentInputs = () =>
  mockClient.mutate.mock.calls.map(
    ([options]: [{ variables: { input: unknown } }]) => options.variables.input,
  );

beforeEach(() => {
  jest.clearAllMocks();
  storage.clearAll();
  queueStore.invalidateCache();
  queueStore.setCurrentUserId('user-1');
  mockClient.cache = makeCache();
  (useStore.getState as jest.Mock).mockReturnValue({
    user: { id: 'user-1' },
    isOnline: true,
    apiReachable: true,
    accessToken: 'token',
  });
});

/** A stock check of `row-1` and `row-2`, each at the version the device held. */
const queueCheckAt = (
  versions: { 'row-1': number; 'row-2': number },
  createdAt: number,
) =>
  queueStore.addMutation(
    makeQueuedMutation({
      id: 'check',
      ...queuedMutationFor(RecordPantryStockCheckDocument),
      variables: {
        today: '2026-12-13',
        input: {
          pantryId: 'pantry-1',
          entries: Object.entries(versions).map(([pantryItemId, version]) => ({
            pantryItemId,
            answer: 'ALL_GONE',
            version,
          })),
        },
      },
      createdAt,
    }),
  );

const checkedAt = (versions: { 'row-1': number; 'row-2': number }) => ({
  data: {
    recordPantryStockCheck: {
      __typename: 'RecordPantryStockCheckPayload',
      converged: false,
      results: Object.entries(versions).map(([id, version]) => ({
        pantryItemId: id,
        didSucceed: true,
        failure: null,
        pantryItem: { __typename: 'PantryItem', id, version },
      })),
    },
  },
});

describe('writes queued behind a replay', () => {
  it("are a stock check sent at the version the replay returned for its stack, the others' kept", async () => {
    queueStore.addMutation(
      makeQueuedMutation({
        id: 'rename',
        ...queuedMutationFor(UpdatePantryItemDocument),
        variables: { input: { id: 'row-1', itemName: 'Oat milk', version: 2 } },
        createdAt: NOW,
      }),
    );
    queueCheckAt({ 'row-1': 2, 'row-2': 7 }, NOW + 1);
    mockClient.mutate
      .mockResolvedValueOnce({
        data: { updatePantryItem: pantryItemPayload('row-1', 3) },
      })
      .mockResolvedValueOnce(checkedAt({ 'row-1': 4, 'row-2': 8 }));

    await new QueueManager().processQueue();

    expect(sentInputs()[1]).toMatchObject({
      entries: [
        expect.objectContaining({ pantryItemId: 'row-1', version: 3 }),
        expect.objectContaining({ pantryItemId: 'row-2', version: 7 }),
      ],
    });
  });

  it('are sent at the version a stock check of several stacks returned for theirs', async () => {
    queueCheckAt({ 'row-1': 2, 'row-2': 7 }, NOW);
    queueStore.addMutation(
      makeQueuedMutation({
        id: 'rename',
        ...queuedMutationFor(UpdatePantryItemDocument),
        variables: { input: { id: 'row-2', itemName: 'Rye', version: 7 } },
        createdAt: NOW + 1,
      }),
    );
    mockClient.mutate
      .mockResolvedValueOnce(checkedAt({ 'row-1': 3, 'row-2': 8 }))
      .mockResolvedValueOnce({
        data: { updatePantryItem: pantryItemPayload('row-2', 9) },
      });

    await new QueueManager().processQueue();

    expect(sentInputs()[1]).toMatchObject({ id: 'row-2', version: 8 });
  });

  it('are sent at the version the replay returned, and keep it in the queue', async () => {
    queueStore.addMutation(
      makeQueuedMutation({
        id: 'rename',
        ...queuedMutationFor(UpdatePantryItemDocument),
        variables: { input: { id: 'row-1', itemName: 'Oat milk', version: 2 } },
        createdAt: NOW,
      }),
    );
    queueStore.addMutation(
      makeQueuedMutation({
        id: 'note',
        ...queuedMutationFor(UpdatePantryItemDocument),
        variables: { input: { id: 'row-1', storageNotes: 'Top', version: 2 } },
        createdAt: NOW + 1,
      }),
    );
    mockClient.mutate
      .mockResolvedValueOnce({
        data: { updatePantryItem: pantryItemPayload('row-1', 3) },
      })
      .mockImplementationOnce(() => {
        // Read back as a restart would: the move is in the queue itself.
        queueStore.invalidateCache();
        expect(queueStore.getMutation('note')?.variables.input).toMatchObject({
          version: 3,
        });
        return Promise.resolve({
          data: { updatePantryItem: pantryItemPayload('row-1', 4) },
        });
      });

    await new QueueManager().processQueue();

    expect(sentInputs()).toEqual([
      expect.objectContaining({ itemName: 'Oat milk', version: 2 }),
      expect.objectContaining({ storageNotes: 'Top', version: 3 }),
    ]);
  });

  it('are sent past a converged replay that moved the row one step', async () => {
    queueAdjustAtV5();
    queueQuantitySetAtV5();
    mockClient.mutate
      .mockResolvedValueOnce(convergedAdjustAt(6))
      .mockImplementationOnce(quantitySetAgainst(6));

    await new QueueManager().processQueue();

    expect(sentInputs()[1]).toMatchObject({ quantity: '4', version: 6 });
  });

  it('meet another device’s change behind a converged replay', async () => {
    queueAdjustAtV5();
    queueQuantitySetAtV5();
    mockClient.mutate
      .mockResolvedValueOnce(convergedAdjustAt(7))
      .mockImplementationOnce(quantitySetAgainst(7));

    await new QueueManager().processQueue();

    expect(sentInputs()[1]).toMatchObject({ quantity: '4', version: 5 });
  });

  it('are sent past a versionless change the device made first', async () => {
    queueStore.addMutation(
      makeQueuedMutation({
        id: 'usage',
        ...queuedMutationFor(CreatePantryItemUsageDocument),
        variables: {
          input: {
            pantryItemId: 'row-1',
            amount: { quantity: 1 },
            purpose: 'CONSUMED',
          },
        },
        createdAt: NOW,
      }),
    );
    queueQuantitySetAtV5();
    mockClient.mutate
      .mockResolvedValueOnce({
        data: {
          createPantryItemUsage: {
            __typename: 'CreatePantryItemUsagePayload',
            pantryItemUsage: {
              __typename: 'PantryItemUsage',
              id: 'usage-1',
              pantryItem: stackAt(6),
            },
          },
        },
      })
      .mockImplementationOnce(options => {
        queueStore.invalidateCache();
        expect(queueStore.getMutation('set')?.variables.input).toMatchObject({
          version: 6,
        });
        return quantitySetAgainst(6)(options);
      });

    await new QueueManager().processQueue();

    expect(sentInputs()[1]).toMatchObject({ version: 6 });
    expect(queueStore.getMutation('set')?.status).toBe(QueueStatus.SUCCESS);
  });

  it('are sent past a versionless restock the device made first', async () => {
    queueStore.addMutation(
      makeQueuedMutation({
        id: 'restock',
        ...queuedMutationFor(RestockPantryItemDocument),
        variables: {
          input: { id: 'row-1', quantity: 2 },
        },
        createdAt: NOW,
      }),
    );
    queueQuantitySetAtV5();
    mockClient.mutate
      .mockResolvedValueOnce({
        data: {
          restockPantryItem: {
            __typename: 'RestockPantryItemPayload',
            pantryItemUsage: {
              __typename: 'PantryItemUsage',
              id: 'usage-1',
              pantryItem: stackAt(6),
            },
          },
        },
      })
      .mockImplementationOnce(quantitySetAgainst(6));

    await new QueueManager().processQueue();

    expect(sentInputs()[1]).toMatchObject({ version: 6 });
    expect(queueStore.getMutation('set')?.status).toBe(QueueStatus.SUCCESS);
  });

  it('still conflict when another device changed the entry in between', async () => {
    queueStore.addMutation(
      makeQueuedMutation({
        id: 'usage',
        ...queuedMutationFor(CreatePantryItemUsageDocument),
        variables: {
          input: {
            pantryItemId: 'row-1',
            amount: { quantity: 1 },
            purpose: 'CONSUMED',
          },
        },
        createdAt: NOW,
      }),
    );
    queueQuantitySetAtV5();
    mockClient.mutate
      .mockResolvedValueOnce({
        data: {
          createPantryItemUsage: {
            __typename: 'CreatePantryItemUsagePayload',
            pantryItemUsage: {
              __typename: 'PantryItemUsage',
              id: 'usage-1',
              pantryItem: stackAt(7),
            },
          },
        },
      })
      .mockImplementationOnce(quantitySetAgainst(7));

    await new QueueManager().processQueue();

    expect(sentInputs()[1]).toMatchObject({ version: 5 });
    expect(queueStore.getMutation('set')).toMatchObject({
      status: QueueStatus.FAILED,
      lastError: { type: 'conflict' },
    });
  });

  const created = (id: string, version: number) => ({
    __typename: 'PantryItem',
    id,
    version,
  });
  const milk = {
    id: 'minted-1',
    pantryId: 'pantry-1',
    item: { inline: { name: 'Milk' } },
    shouldForceAdd: true,
  };

  it.each([
    [
      'a create',
      {
        ...queuedMutationFor(CreatePantryItemDocument),
        variables: { input: milk },
      },
      {
        createPantryItem: {
          __typename: 'CreatePantryItemPayload',
          pantryItem: created('surviving-1', 5),
        },
      },
    ],
    [
      'one of several creates sent together',
      {
        ...queuedMutationFor(BulkCreatePantryItemsDocument),
        variables: { input: { items: [{ ...milk, id: 'minted-0' }, milk] } },
      },
      {
        bulkCreatePantryItems: {
          __typename: 'BulkCreatePantryItemsPayload',
          results: ['minted-0', 'surviving-1'].map((id, index) => ({
            index,
            didSucceed: true,
            failure: null,
            pantryItem: created(id, 5),
          })),
        },
      },
    ],
  ])(
    'move to the row %s survives as when merged, at its version',
    async (_, create, data) => {
      queueStore.addMutation(
        makeQueuedMutation({ id: 'create', ...create, createdAt: NOW }),
      );
      queueStore.addMutation(
        makeQueuedMutation({
          id: 'rename',
          ...queuedMutationFor(UpdatePantryItemDocument),
          variables: {
            input: { id: 'minted-1', itemName: 'Oat milk', version: 1 },
          },
          createdAt: NOW + 1,
        }),
      );
      mockClient.mutate.mockResolvedValueOnce({ data }).mockResolvedValueOnce({
        data: { updatePantryItem: pantryItemPayload('surviving-1', 6) },
      });

      await new QueueManager().processQueue();

      expect(sentInputs()).toEqual([
        create.variables.input,
        { id: 'surviving-1', itemName: 'Oat milk', version: 5 },
      ]);
    },
  );
});

describe("a merged create's queued writes", () => {
  const queuePantryCreate = (overrides: { status?: QueueStatus } = {}) =>
    queueStore.addMutation(
      makeQueuedMutation({
        id: 'create',
        ...queuedMutationFor(CreatePantryItemDocument),
        variables: {
          input: {
            id: 'minted-1',
            pantryId: 'pantry-1',
            item: { inline: { name: 'Milk' } },
            quantity: 2,
          },
        },
        createdAt: NOW,
        ...overrides,
      }),
    );
  const pantryMerge = {
    data: {
      createPantryItem: {
        __typename: 'CreatePantryItemPayload',
        pantryItem: { __typename: 'PantryItem', id: 'surviving-1', version: 5 },
      },
    },
  };
  const queueAfterCreate = (
    id: string,
    document: Parameters<typeof queuedMutationFor>[0],
    input: Record<string, unknown>,
    offset = 1,
  ) =>
    queueStore.addMutation(
      makeQueuedMutation({
        id,
        ...queuedMutationFor(document),
        variables: { input },
        createdAt: NOW + offset,
      }),
    );
  const queueShoppingAdd = () =>
    queueAfterCreate(
      'add',
      AddItemToShoppingListDocument,
      {
        shoppingListId: 'list-1',
        items: [{ id: 'minted-2', item: { inline: { name: 'Milk' } } }],
      },
      0,
    );
  const shoppingMerge = {
    data: {
      addItemsToShoppingList: {
        __typename: 'AddItemsToShoppingListPayload',
        results: [
          {
            __typename: 'AddShoppingListItemOutcome',
            index: 0,
            didSucceed: true,
            item: {
              __typename: 'ShoppingListItem',
              id: 'surviving-2',
              version: 3,
            },
          },
        ],
      },
    },
  };
  const managerWithHandlers = () => {
    const manager = new QueueManager();
    const failed = jest.fn();
    const kept = jest.fn();
    manager.setFailureHandler(failed);
    manager.setMergedRowKeptHandler(kept);
    return { manager, failed, kept };
  };

  it('drop a removal of the created entry, and say the shared one stays', async () => {
    queuePantryCreate({ status: QueueStatus.AUTH_ERROR });
    queueAfterCreate('delete', DeletePantryItemDocument, { id: 'minted-1' });
    queueStore.revivePendingAuthErrors('user-1');
    mockClient.mutate.mockResolvedValueOnce(pantryMerge);
    const { manager, failed, kept } = managerWithHandlers();

    await manager.processQueue();

    expect(mockClient.mutate).toHaveBeenCalledTimes(1);
    expect(queueStore.getMutation('delete')).toBeNull();
    expect(failed).not.toHaveBeenCalled();
    expect(kept).toHaveBeenCalledTimes(1);
  });

  it('drop a removal queued while the create was replaying', async () => {
    queuePantryCreate();
    mockClient.mutate.mockImplementationOnce(() => {
      queueAfterCreate('delete', DeletePantryItemDocument, { id: 'minted-1' });
      return Promise.resolve(pantryMerge);
    });
    const { manager, failed, kept } = managerWithHandlers();

    await manager.processQueue();

    expect(mockClient.mutate).toHaveBeenCalledTimes(1);
    expect(queueStore.getMutation('delete')).toBeNull();
    expect(failed).not.toHaveBeenCalled();
    expect(kept).toHaveBeenCalledTimes(1);
  });

  // The merged row may hold another member's line: a clear never follows it,
  // and it still removes the other rows it names.
  it('keep the other rows of a clear queued while the create was replaying', async () => {
    queueShoppingAdd();
    mockClient.mutate.mockImplementationOnce(() => {
      queueAfterCreate('clear', BulkRemoveItemsFromShoppingListDocument, {
        shoppingListId: 'list-1',
        ids: ['minted-2', 'sli-1'],
        versions: ['minted-2', 'sli-1'].map(id => ({ id, version: 1 })),
      });
      return Promise.resolve(shoppingMerge);
    });
    const { manager, failed, kept } = managerWithHandlers();

    await manager.processQueue();

    expect(queueStore.getMutation('clear')).toMatchObject({
      status: QueueStatus.PENDING,
      variables: {
        input: {
          shoppingListId: 'list-1',
          ids: ['sli-1'],
          versions: [{ id: 'sli-1', version: 1 }],
        },
      },
    });
    expect(failed).not.toHaveBeenCalled();
    expect(kept).toHaveBeenCalledTimes(1);
  });

  it('withdraw a quantity overwrite as a conflict on the created entry', async () => {
    queuePantryCreate();
    queueAfterCreate('set', UpdatePantryItemQuantityDocument, {
      id: 'minted-1',
      quantity: '4',
      version: 1,
    });
    mockClient.mutate.mockResolvedValueOnce(pantryMerge);
    const { manager, failed, kept } = managerWithHandlers();

    await manager.processQueue();

    expect(mockClient.mutate).toHaveBeenCalledTimes(1);
    expect(failed).toHaveBeenCalledTimes(1);
    expect(failed).toHaveBeenCalledWith(
      expect.objectContaining({
        mutationId: 'set',
        entityId: 'minted-1',
        error: expect.objectContaining({ type: 'conflict' }),
      }),
    );
    expect(queueStore.getMutation('set')?.status).toBe(QueueStatus.FAILED);
    expect(kept).not.toHaveBeenCalled();
  });

  it('leave the merged entry as the service stated it, and say the overwrite lost', async () => {
    // Held by the detail reads, as on device; unreachable rows are collected.
    mockClient.cache.restore({
      ROOT_QUERY: {
        __typename: 'Query',
        'pantryItem:{"id":"minted-1"}': { __ref: 'PantryItem:minted-1' },
        'pantryItem:{"id":"surviving-1"}': { __ref: 'PantryItem:surviving-1' },
      },
      'PantryItem:minted-1': {
        __typename: 'PantryItem',
        id: 'minted-1',
        quantity: 4,
      },
      'PantryItem:surviving-1': {
        __typename: 'PantryItem',
        id: 'surviving-1',
        quantity: 5,
        version: 5,
      },
    });
    queuePantryCreate();
    queueAfterCreate('set', UpdatePantryItemQuantityDocument, {
      id: 'minted-1',
      quantity: '4',
      version: 1,
    });
    mockClient.mutate.mockResolvedValueOnce(pantryMerge);
    const manager = new QueueManager();
    manager.setFailureHandler(handleQueueFailure);

    await manager.processQueue();

    const held = mockClient.cache.extract();
    expect(held['PantryItem:minted-1']).toBeUndefined();
    expect(held['PantryItem:surviving-1']).toMatchObject({ quantity: 5 });
    expect(toastService.error).toHaveBeenCalledWith(
      t('errors.queuedClashKeptResource', {
        resource: t('errors.resourceNames.PantryItem'),
      }),
      undefined,
    );
  });

  it('withdraw an edit that sets the quantity of a merged shopping line', async () => {
    queueShoppingAdd();
    queueAfterCreate('edit', UpdateShoppingListItemDocument, {
      id: 'minted-2',
      quantity: 3,
      version: 1,
    });
    mockClient.mutate.mockResolvedValueOnce(shoppingMerge);
    const { manager, failed } = managerWithHandlers();

    await manager.processQueue();

    expect(mockClient.mutate).toHaveBeenCalledTimes(1);
    expect(failed).toHaveBeenCalledWith(
      expect.objectContaining({
        mutationId: 'edit',
        entityId: 'minted-2',
        error: expect.objectContaining({ type: 'conflict' }),
      }),
    );
  });

  it('take their held change onto the merged entry', async () => {
    queueShoppingAdd();
    queueStore.addMutation(
      makeQueuedMutation({
        id: 'check',
        ...queuedMutationFor(UpdateShoppingListItemDocument),
        variables: {
          input: {
            id: 'minted-2',
            version: 1,
            purchaseTracking: { isPurchased: true },
          },
        },
        pendingWrite: { id: 'held-tick', inputs: {} },
        createdAt: NOW + 1,
      }),
    );
    const pending = pendingWritesOf(mockClient.cache);
    pending.restore(queueStore.getPendingWrites());
    let heldWhenSent: unknown;
    mockClient.mutate.mockResolvedValueOnce(shoppingMerge);
    mockClient.mutate.mockImplementationOnce(() => {
      heldWhenSent = pending.get('held-tick')?.variables.input;
      return Promise.resolve({ data: {} });
    });
    const { manager } = managerWithHandlers();

    await manager.processQueue();

    expect(heldWhenSent).toMatchObject({ id: 'surviving-2', version: 3 });
  });

  it('carry a consumption and a check-off onto the merged entries', async () => {
    queuePantryCreate();
    queueShoppingAdd();
    queueAfterCreate(
      'usage',
      CreatePantryItemUsageDocument,
      {
        pantryItemId: 'minted-1',
        amount: { quantity: 1 },
        purpose: 'CONSUMED',
      },
      2,
    );
    // A tick states the flag alone, so it overwrites no quantity the merge set.
    queueAfterCreate(
      'check',
      UpdateShoppingListItemDocument,
      { id: 'minted-2', version: 1, purchaseTracking: { isPurchased: true } },
      3,
    );
    mockClient.mutate
      .mockResolvedValueOnce(pantryMerge)
      .mockResolvedValueOnce(shoppingMerge)
      .mockResolvedValue({ data: {} });
    const { manager, failed, kept } = managerWithHandlers();

    await manager.processQueue();

    expect(sentInputs().slice(2)).toEqual([
      expect.objectContaining({ pantryItemId: 'surviving-1' }),
      {
        id: 'surviving-2',
        version: 3,
        purchaseTracking: { isPurchased: true },
      },
    ]);
    expect(failed).not.toHaveBeenCalled();
    expect(kept).not.toHaveBeenCalled();
  });

  it('follow a meal the service merged into one already planned', async () => {
    queueAfterCreate(
      'plan',
      CreateMealPlanItemDocument,
      {
        id: 'm1',
        mealPlanId: 'plan-1',
        date: '2026-10-01',
        mealType: 'DINNER',
        meal: { recipeId: 'recipe-1' },
      },
      0,
    );
    // Marked done while still offline: it states the version the local row
    // was written at.
    queueAfterCreate('done', UpdateMealPlanItemDocument, {
      id: 'm1',
      isCompleted: true,
      completedAt: '2026-10-01T18:00:00.000Z',
      version: 1,
    });
    mockClient.mutate
      .mockResolvedValueOnce({
        data: {
          createMealPlanItem: {
            __typename: 'CreateMealPlanItemPayload',
            // Another device planned and edited this meal: its row is at 4.
            mealPlanItem: { __typename: 'MealPlanItem', id: 's1', version: 4 },
          },
        },
      })
      .mockResolvedValueOnce({
        data: {
          updateMealPlanItem: {
            __typename: 'UpdateMealPlanItemPayload',
            mealPlanItem: { __typename: 'MealPlanItem', id: 's1', version: 5 },
          },
        },
      });
    const { manager, failed } = managerWithHandlers();

    await manager.processQueue();

    // `updateMealPlanItem` refuses a stale version, so the completion is sent
    // at the surviving row's, not at the one the minted row was written at.
    expect(sentInputs()[1]).toEqual({
      id: 's1',
      isCompleted: true,
      completedAt: '2026-10-01T18:00:00.000Z',
      version: 4,
    });
    expect(failed).not.toHaveBeenCalled();
  });

  it('settle a removal of a meal the service no longer has', async () => {
    queueAfterCreate('remove', DeleteMealPlanItemDocument, { id: 'gone-1' }, 0);
    mockClient.mutate.mockResolvedValueOnce({
      data: {
        deleteMealPlanItem: {
          __typename: 'NotFoundError',
          code: ErrorCode.NotFound,
          message: 'MealPlanItem not found',
          resource: 'MealPlanItem',
        },
      },
    });
    const { manager, failed } = managerWithHandlers();

    await manager.processQueue();

    expect(failed).not.toHaveBeenCalled();
    expect(queueStore.getMutation('remove')?.status).toBe(QueueStatus.SUCCESS);
  });
});

/** Peanuts restricted as an allergy, which the account held as a preference. */
describe('what a merged add leaves to send', () => {
  const ALLERGY = { id: 'held', severity: 'ALLERGY' };
  const INTOLERANCE = {
    id: 'held',
    severity: 'INTOLERANCE',
    expectedSeverity: 'PREFERENCE',
  };
  const raiseTo = (severityChange: typeof ALLERGY) => ({
    restrictionChanges: [{ severityChange }],
  });
  const restriction = (severity: string) => ({
    __typename: 'DietaryRestriction',
    id: 'held',
    severity,
  });
  const answers = {
    add: {
      data: {
        addRestriction: {
          __typename: 'AddRestrictionPayload',
          dietaryRestriction: restriction('PREFERENCE'),
        },
      },
    },
    raise: (failure: { code: string } | null) => ({
      data: {
        bulkUpdateRestrictions: {
          __typename: 'BulkUpdateRestrictionsPayload',
          results: [
            {
              index: 0,
              didSucceed: !failure,
              failure: failure && { ...failure, disposition: 'FAIL' },
              dietaryRestriction: failure ? null : restriction('ALLERGY'),
            },
          ],
        },
      },
    }),
    change: {
      data: {
        updateRestriction: {
          __typename: 'UpdateRestrictionPayload',
          dietaryRestriction: restriction('INTOLERANCE'),
        },
      },
    },
  };

  const queueAdd = () =>
    queueStore.addMutation(
      makeQueuedMutation({
        id: 'add',
        ...queuedMutationFor(AddDietaryRestrictionDocument),
        variables: {
          input: {
            id: 'minted',
            restrictionKind: { intolerance: 'PEANUT' },
            severity: 'ALLERGY',
          },
        },
        pendingWrite: {
          id: 'held-add',
          inputs: { fields: { itemName: 'Peanuts' } },
        },
        createdAt: NOW,
      }),
    );

  /** What the person made of it after, both as a launch finds them. */
  const queueChange = () => {
    queueStore.addMutation(
      makeQueuedMutation({
        id: 'change',
        ...queuedMutationFor(UpdateDietaryRestrictionDocument),
        variables: {
          input: {
            id: 'minted',
            severity: 'INTOLERANCE',
            expectedSeverity: 'ALLERGY',
          },
        },
        pendingWrite: { id: 'held-change', inputs: {} },
        createdAt: NOW + 1,
      }),
    );
    pendingWritesOf(mockClient.cache).restore(queueStore.getPendingWrites());
  };

  it('goes before the later writes to its row, under a key of its own', async () => {
    queueAdd();
    queueChange();
    mockClient.mutate
      .mockResolvedValueOnce(answers.add)
      .mockResolvedValueOnce(answers.raise(null))
      .mockResolvedValueOnce(answers.change);

    await new QueueManager().processQueue();

    expect(sentInputs().slice(1)).toEqual([raiseTo(INTOLERANCE), INTOLERANCE]);
    const keys = mockClient.mutate.mock.calls.map(
      ([{ context }]) => context.pendingWriteId,
    );
    expect(new Set(keys).size).toBe(3);
    expect(queueStore.getPendingMutationsForUser('user-1')).toEqual([]);
  });

  it('is kept when the app is killed as it goes, and still goes first', async () => {
    queueAdd();
    queueChange();
    mockClient.mutate.mockResolvedValueOnce(answers.add);
    await new Promise<void>(sending => {
      mockClient.mutate.mockImplementationOnce(() => {
        sending();
        return new Promise(() => {});
      });
      void new QueueManager().processQueue();
    });
    mockClient.mutate.mockClear();
    queueStore.invalidateCache();
    mockClient.mutate
      .mockResolvedValueOnce(answers.raise(null))
      .mockResolvedValueOnce(answers.change);

    await new QueueManager().processQueue();

    expect(sentInputs()).toEqual([raiseTo(INTOLERANCE), INTOLERANCE]);
  });

  it('is nothing once the person took it off, wherever the app closes as the answer comes', async () => {
    queueAdd();
    queueStore.addMutation(
      makeQueuedMutation({
        id: 'removal',
        ...queuedMutationFor(RemoveDietaryRestrictionDocument),
        variables: { input: { id: 'minted', expectedSeverity: 'ALLERGY' } },
        pendingWrite: { id: 'held-removal', inputs: {} },
        createdAt: NOW + 1,
      }),
    );
    mockClient.mutate.mockResolvedValue(answers.add);
    const launchAndDrain = () => {
      mockClient.cache = makeCache();
      pendingWritesOf(mockClient.cache).restore(queueStore.getPendingWrites());
      return new QueueManager().processQueue();
    };
    const closedOn = new Set<string>();
    const stop = queueStore.subscribe(() => {
      closedOn.add(storage.getString(QUEUE_STORAGE_KEY) ?? '');
    });
    await launchAndDrain();
    stop();

    expect(closedOn.size).toBeGreaterThan(1);
    for (const queue of closedOn) {
      storage.set(QUEUE_STORAGE_KEY, queue);
      queueStore.invalidateCache();
      await launchAndDrain();
    }

    expect(sentInputs()).not.toContainEqual(raiseTo(ALLERGY));
  });

  it('is kept for the person when the server refuses it, named as they added it', async () => {
    queueAdd();
    mockClient.mutate
      .mockResolvedValueOnce(answers.add)
      .mockResolvedValueOnce(answers.raise({ code: ErrorCode.Forbidden }));
    const manager = new QueueManager();
    manager.setFailureHandler(handleQueueFailure);

    await manager.processQueue();

    expect(queueStore.getRefused()).toMatchObject([
      { variables: { input: raiseTo(ALLERGY) }, name: 'Peanuts' },
    ]);
  });
});

// USM-3: a stack merged into another between enqueue and replay. A delta
// naming it lands on the survivor, which the answer names; the rest of the
// queue follows the user's rule: deltas move, sets do not. (A removal queued
// after a use collapses into the removal before any replay.)
describe('a delta queued against a stack merged since', () => {
  const useOnMerged = {
    data: {
      createPantryItemUsage: {
        __typename: 'CreatePantryItemUsagePayload',
        pantry: { __typename: 'Pantry', id: 'pantry-1' },
        pantryItemUsage: {
          __typename: 'PantryItemUsage',
          id: 'usage-1',
          pantryItem: {
            __typename: 'PantryItem',
            id: 'survivor-1',
            version: 9,
          },
        },
      },
    },
  };
  const queue = (
    id: string,
    document: Parameters<typeof queuedMutationFor>[0],
    input: Record<string, unknown>,
    offset: number,
  ) =>
    queueStore.addMutation(
      makeQueuedMutation({
        id,
        ...queuedMutationFor(document),
        variables: { input },
        createdAt: NOW + offset,
      }),
    );
  const queueUse = () =>
    queue(
      'use',
      CreatePantryItemUsageDocument,
      {
        pantryItemId: 'merged-1',
        amount: { quantity: 1 },
        purpose: 'CONSUMED',
      },
      0,
    );
  const managerWithHandlers = () => {
    const manager = new QueueManager();
    const failed = jest.fn();
    const kept = jest.fn();
    manager.setFailureHandler(failed);
    manager.setMergedRowKeptHandler(kept);
    return { manager, failed, kept };
  };

  it('lands on the survivor, with no withdrawal, and later deltas follow', async () => {
    queueUse();
    queue(
      'restock',
      RestockPantryItemDocument,
      { id: 'merged-1', quantity: 2 },
      1,
    );
    mockClient.mutate.mockResolvedValueOnce(useOnMerged).mockResolvedValueOnce({
      data: {
        restockPantryItem: {
          __typename: 'RestockPantryItemPayload',
          pantryItemUsage: {
            __typename: 'PantryItemUsage',
            id: 'usage-1',
            pantryItem: {
              __typename: 'PantryItem',
              id: 'survivor-1',
              version: 10,
            },
          },
        },
      },
    });
    const { manager, failed } = managerWithHandlers();

    await manager.processQueue();

    expect(failed).not.toHaveBeenCalled();
    expect(queueStore.getMutation('use')?.status).toBe(QueueStatus.SUCCESS);
    expect(sentInputs()[1]).toMatchObject({ id: 'survivor-1' });
  });

  it('withdraws a recount of the merged stack as a conflict', async () => {
    queueUse();
    queue(
      'recount',
      UpdatePantryItemQuantityDocument,
      { id: 'merged-1', quantity: '4', version: 3 },
      1,
    );
    mockClient.mutate.mockResolvedValueOnce(useOnMerged);
    const { manager, failed } = managerWithHandlers();

    await manager.processQueue();

    expect(mockClient.mutate).toHaveBeenCalledTimes(1);
    expect(failed).toHaveBeenCalledWith(
      expect.objectContaining({
        mutationId: 'recount',
        error: expect.objectContaining({ type: 'conflict' }),
      }),
    );
  });
});
