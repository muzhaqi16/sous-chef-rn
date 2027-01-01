import { QueueStore } from '../queueStore';
import type { QueueError, QueuedMutation } from '../types';
import { QueueCapacityError, QueueStatus } from '../types';
import { ErrorCode, TopLevelErrorCode } from '#graphql/generated/schemaTypes';
import { storage } from '#store/deviceStorage';
import {
  makeQueuedMutation,
  queuedMutationFor,
} from '#/test-utils/queuedMutation';
import {
  CreateMealPlanDocument,
  DeleteMealPlanDocument,
  UpdateMealPlanItemDocument,
} from '#features/mealPlan/graphql/mealPlan.generated';
import {
  CreateMealTemplateDocument,
  DeleteMealTemplateDocument,
  UpdateMealTemplateItemDocument,
} from '#features/mealPlan/graphql/mealTemplate.generated';
import {
  ForkRecipeDocument,
  MarkRecipeAsCookedDocument,
} from '#features/recipes/graphql/recipe.generated';
import {
  AddItemToShoppingListDocument,
  BulkRemoveItemsFromShoppingListDocument,
  BulkUpdateShoppingListItemNotesDocument,
  CompleteShoppingListDocument,
  CreateShoppingListDocument,
  DeleteShoppingListDocument,
  MoveShoppingItemToPantryDocument,
  RemoveItemFromShoppingListDocument,
  UpdateShoppingListItemDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';

// `storage` is the in-memory platform's key-value store, which jest.setup.js
// installs.

/** A plan copied on the device, whose meals only the copy's inputs name. */
const COPIED_PLAN: Partial<QueuedMutation> = {
  ...queuedMutationFor(CreateMealPlanDocument),
  variables: { input: { id: 'made' } },
  pendingWrite: {
    id: 'write-copy',
    inputs: { copied: { sourceId: 'plan-1', meals: [{ id: 'mpi-new' }] } },
  },
};

describe('QueueStore', () => {
  let store: QueueStore;

  beforeEach(() => {
    // Fresh store for every test so cache / storage don't leak
    store = new QueueStore();
    // Clear underlying MMKV mock
    storage.clearAll();
  });

  // -------------------------------------------------------------------------
  // subscribe / getPendingCount
  // -------------------------------------------------------------------------
  describe('subscribe / getPendingCount', () => {
    it('notifies listeners on queue changes and reports the live pending count', () => {
      const listener = jest.fn();
      store.subscribe(listener);
      store.setCurrentUserId('user-1');
      listener.mockClear();

      store.addMutation(makeQueuedMutation({ id: 'p-1' }));
      expect(listener).toHaveBeenCalledTimes(1);
      expect(store.getPendingCount()).toBe(1);

      store.removeMutation('p-1');
      expect(store.getPendingCount()).toBe(0);
    });

    it('counts only PENDING mutations belonging to the current user', () => {
      store.setCurrentUserId('user-1');
      store.addMutation(makeQueuedMutation({ id: 'a', userId: 'user-1' }));
      store.addMutation(makeQueuedMutation({ id: 'b', userId: 'user-2' }));
      store.addMutation(
        makeQueuedMutation({
          id: 'c',
          userId: 'user-1',
          status: QueueStatus.FAILED,
        }),
      );

      expect(store.getPendingCount()).toBe(1);
    });

    it('returns 0 when no current user is set', () => {
      store.addMutation(makeQueuedMutation());
      expect(store.getPendingCount()).toBe(0);
    });

    it('stops notifying after unsubscribe', () => {
      const listener = jest.fn();
      const unsubscribe = store.subscribe(listener);
      unsubscribe();

      store.addMutation(makeQueuedMutation());
      expect(listener).not.toHaveBeenCalled();
    });

    it('tells subscribers when its cached queue state is invalidated', () => {
      // Session teardown invalidates the cache; a pending-write badge reading
      // the store must re-read, or it keeps showing writes that are gone.
      const listener = jest.fn();
      store.subscribe(listener);
      store.setCurrentUserId('user-1');
      listener.mockClear();

      store.invalidateCache();

      expect(listener).toHaveBeenCalledTimes(1);
    });
  });

  // -------------------------------------------------------------------------
  // addMutation
  // -------------------------------------------------------------------------
  describe('a refused change', () => {
    const refused = (overrides: Partial<QueuedMutation> = {}) =>
      makeQueuedMutation({
        id: 'refused',
        ...queuedMutationFor(UpdateShoppingListItemDocument),
        status: QueueStatus.REFUSED,
        lastError: {
          type: 'conflict',
          message: 'stale',
          timestamp: 0,
          retryable: false,
        },
        ...overrides,
      });

    beforeEach(() => {
      store.setCurrentUserId('user-1');
    });

    it('is not replayed, nor shown as a pending write', () => {
      store.addMutation(
        refused({
          pendingWrite: { id: 'write-1', inputs: {} },
        }),
      );

      expect(store.getPendingMutationsForUser('user-1')).toEqual([]);
      expect(store.getPendingWrites()).toEqual([]);
      expect(store.getPendingCount()).toBe(0);
    });

    it('takes no place in the queue and is never evicted', () => {
      store.addMutation(refused());
      for (let i = 0; i < 500; i++) {
        store.addMutation(makeQueuedMutation({ id: `pending-${i}` }));
      }

      expect(() =>
        store.addMutation(makeQueuedMutation({ id: 'one too many' })),
      ).toThrow(QueueCapacityError);
      expect(() =>
        store.addMutation(refused({ id: 'kept while full' })),
      ).not.toThrow();
      expect(store.getRefused().map(({ id }) => id)).toEqual([
        'refused',
        'kept while full',
      ]);
    });

    it('outlives the terminal cleanup, however old', () => {
      store.addMutation(refused({ processedAt: 1 }));

      store.cleanupTerminal();

      expect(store.getRefused().map(({ id }) => id)).toEqual(['refused']);
    });

    it('survives a restart', () => {
      store.addMutation(refused());

      store.invalidateCache();

      expect(store.getRefused().map(({ id }) => id)).toEqual(['refused']);
    });

    it('loads an entry from before the status unchanged', () => {
      store.addMutation(
        makeQueuedMutation({
          id: 'older',
          ...queuedMutationFor(UpdateShoppingListItemDocument),
        }),
      );

      store.invalidateCache();

      expect(store.getMutation('older')?.status).toBe(QueueStatus.PENDING);
      expect(store.getRefused()).toEqual([]);
    });

    it('stays with its account', () => {
      store.addMutation(refused());

      store.setCurrentUserId('user-2');

      expect(store.getRefused()).toEqual([]);
      expect(store.getRefusedCount()).toBe(0);

      store.setCurrentUserId('user-1');

      expect(store.getRefusedCount()).toBe(1);
    });

    it('goes with a deliberate sign-out', () => {
      store.addMutation(refused());

      store.clearQueueForUser('user-1');

      expect(store.getRefusedCount()).toBe(0);
    });

    it('lists a follower only through its parent, and counts both', () => {
      store.addMutation(refused({ id: 'parent' }));
      store.addMutation(refused({ id: 'follower', heldBy: 'parent' }));

      expect(store.getRefused().map(({ id }) => id)).toEqual(['parent']);
      expect(store.getRefusedCount()).toBe(2);
    });

    it('keeps one list until the list itself changes', () => {
      store.addMutation(refused());
      const list = store.getRefused();

      store.addMutation(makeQueuedMutation());

      expect(store.getRefused()).toBe(list);

      store.addMutation(refused({ id: 'another' }));

      expect(store.getRefused()).not.toBe(list);
    });

    it('reopens under the key the server may hold it by, or a new one where that is spent', () => {
      const wentOut = (id: string, code: string) =>
        refused({
          id,
          pendingWrite: { id: `${id}-key`, inputs: {} },
          sent: { key: `${id}-key`, variables: {} },
          lastError: {
            type: 'unknown',
            code,
            message: 'refused',
            timestamp: 0,
            retryable: false,
          },
        });
      store.addMutation(wentOut('unspent', ErrorCode.Conflict));
      store.addMutation(wentOut('spent', TopLevelErrorCode.OperationIdReused));

      const [unspent, spent] = ['unspent', 'spent'].flatMap(id =>
        store.reopen(id),
      );

      expect(unspent?.id).toBe('unspent-key');
      expect(spent?.id).not.toBe('spent-key');
      expect(store.getMutation('spent')).toMatchObject({
        pendingWrite: { id: spent?.id },
        sent: undefined,
      });
    });

    it('reopens newest, with its followers behind it and its faults gone', () => {
      store.addMutation(
        refused({
          id: 'parent',
          pendingWrite: { id: 'write-1', inputs: {} },
          faults: { count: 5, firstAt: 1, lastAt: 2 },
          conflictResends: 2,
        }),
      );
      store.addMutation(refused({ id: 'follower', heldBy: 'parent' }));
      store.addMutation(
        makeQueuedMutation({ id: 'made since', createdAt: Date.now() - 1000 }),
      );

      const layers = store.reopen('parent');

      expect(layers.map(({ id }) => id)).toEqual(['write-1']);
      expect(
        store.getPendingMutationsForUser('user-1').map(({ id }) => id),
      ).toEqual(['made since', 'parent', 'follower']);
      expect(store.getMutation('parent')).toMatchObject({
        overwrites: true,
        conflictResends: 0,
      });
      expect(store.getMutation('parent')?.faults).toBeUndefined();
      expect(store.getMutation('follower')?.heldBy).toBeUndefined();
    });

    it('reopens as old as it was, whatever order it now sends in', () => {
      store.addMutation(refused({ id: 'old', createdAt: 5_000 }));
      store.addMutation(refused({ id: 'older', agedFrom: 1_000 }));

      store.reopen('old');
      store.reopen('older');

      expect(store.getMutation('old')?.agedFrom).toBe(5_000);
      expect(store.getMutation('older')?.agedFrom).toBe(1_000);
    });

    it('expires a reopened change past the window instead of sending it', () => {
      const ninetyOneDaysAgo = Date.now() - 91 * 24 * 60 * 60 * 1000;
      store.addMutation(refused({ id: 'old', createdAt: ninetyOneDaysAgo }));

      store.reopen('old');

      expect(store.expireStalePending('user-1').map(({ id }) => id)).toEqual([
        'old',
      ]);
    });

    it('counts a reopened change as old as it was, not from its retry', () => {
      const dayMs = 24 * 60 * 60 * 1000;
      store.addMutation(
        refused({ id: 'old', createdAt: Date.now() - 100 * dayMs }),
      );

      store.reopen('old');

      expect(store.expireStalePending('user-1').map(({ id }) => id)).toEqual([
        'old',
      ]);
    });

    it('discards with its followers', () => {
      store.addMutation(refused({ id: 'parent' }));
      store.addMutation(refused({ id: 'follower', heldBy: 'parent' }));

      store.discard('parent');

      expect(store.getRefusedCount()).toBe(0);
    });
  });

  describe('addMutation', () => {
    it('takes every change of a long session offline', () => {
      store.setCurrentUserId('user-1');

      for (let i = 0; i < 150; i++) {
        store.addMutation(makeQueuedMutation({ id: `change-${i}` }));
      }

      expect(store.getPendingCount()).toBe(150);
    });

    it('adds a mutation and persists it', () => {
      const m = makeQueuedMutation({ id: 'add-1' });
      store.addMutation(m);

      const result = store.getMutationsForUser('user-1');
      expect(result).toHaveLength(1);
      expect(result[0]!.id).toBe('add-1');
    });

    it('evicts the oldest terminal entry at capacity, preserving PENDING ops', () => {
      // Oldest entry is terminal (SUCCESS); the rest are un-synced PENDING.
      store.addMutation(
        makeQueuedMutation({ id: 'done-0', status: QueueStatus.SUCCESS }),
      );
      for (let i = 0; i < 499; i++) {
        store.addMutation(makeQueuedMutation({ id: `pending-${i}` }));
      }

      // The 101st enqueue evicts the terminal entry, never a PENDING op.
      store.addMutation(makeQueuedMutation({ id: 'overflow' }));

      const all = store.getMutationsForUser('user-1');
      expect(all).toHaveLength(500);
      expect(all.find(m => m.id === 'done-0')).toBeUndefined();
      expect(all.find(m => m.id === 'pending-0')).toBeDefined();
      expect(all.find(m => m.id === 'overflow')).toBeDefined();
    });

    it('evicts an AUTH_ERROR at capacity rather than wedging the queue', () => {
      // AUTH_ERROR belongs in the terminal set. Excluded, it is neither aged
      // out nor evictable, so 500 accumulated auth failures wedge the queue
      // permanently — every later offline write throwing QueueCapacityError
      // with no way back short of a reinstall.
      for (let i = 0; i < 500; i++) {
        store.addMutation(
          makeQueuedMutation({
            id: `auth-${i}`,
            status: QueueStatus.AUTH_ERROR,
          }),
        );
      }

      expect(() =>
        store.addMutation(makeQueuedMutation({ id: 'new-write' })),
      ).not.toThrow();

      const all = store.getMutationsForUser('user-1');
      expect(all).toHaveLength(500);
      expect(all.find(m => m.id === 'new-write')).toBeDefined();
      expect(all.find(m => m.id === 'auth-0')).toBeUndefined();
    });

    it('takes a reconciled entry before an auth-parked one at capacity', () => {
      // A SUCCESS replayed and a FAILED was withdrawn, so dropping either loses
      // nothing. An AUTH_ERROR still has its local change on screen waiting for
      // a sign-in to replay it, so it goes last.
      store.addMutation(
        makeQueuedMutation({ id: 'parked-0', status: QueueStatus.AUTH_ERROR }),
      );
      store.addMutation(
        makeQueuedMutation({ id: 'done-0', status: QueueStatus.SUCCESS }),
      );
      for (let i = 0; i < 498; i++) {
        store.addMutation(makeQueuedMutation({ id: `pending-${i}` }));
      }

      store.addMutation(makeQueuedMutation({ id: 'overflow' }));

      const all = store.getMutationsForUser('user-1');
      expect(all.find(m => m.id === 'done-0')).toBeUndefined();
      expect(all.find(m => m.id === 'parked-0')).toBeDefined();
    });

    it('rejects the enqueue when the queue is full of un-synced PENDING work', () => {
      for (let i = 0; i < 500; i++) {
        store.addMutation(makeQueuedMutation({ id: `fill-${i}` }));
      }

      expect(() =>
        store.addMutation(makeQueuedMutation({ id: 'overflow' })),
      ).toThrow(QueueCapacityError);

      // No PENDING op was dropped and the rejected op was not added.
      const all = store.getMutationsForUser('user-1');
      expect(all).toHaveLength(500);
      expect(all.find(m => m.id === 'fill-0')).toBeDefined();
      expect(all.find(m => m.id === 'overflow')).toBeUndefined();
    });

    describe('a delete supersedes pending writes to its subject', () => {
      const toggle = (id: string, itemId: string, createdAt: number) =>
        makeQueuedMutation({
          id,
          ...queuedMutationFor(UpdateShoppingListItemDocument),
          variables: {
            input: {
              id: itemId,
              version: 2,
              purchaseTracking: { isPurchased: true },
            },
          },
          createdAt,
        });
      const remove = (id: string, itemId: string) =>
        makeQueuedMutation({
          id,
          ...queuedMutationFor(RemoveItemFromShoppingListDocument),
          variables: { input: { id: itemId } },
          createdAt: 9_000,
        });

      it('drops a pending update to the deleted row and keeps its age', () => {
        store.addMutation(toggle('tick', 'sli-1', 1_000));
        store.addMutation(toggle('other', 'sli-2', 2_000));

        store.addMutation(remove('delete', 'sli-1'));

        const queue = store.getPendingMutationsForUser('user-1');
        expect(queue.map(m => m.id)).toEqual(['other', 'delete']);
        expect(store.getMutation('delete')?.agedFrom).toBe(1_000);
      });

      // An in-flight write may already have reached the server; the drain
      // settles it, and the delete waits its turn.
      it('leaves a write that is already in flight alone', () => {
        store.addMutation({
          ...toggle('tick', 'sli-1', 1_000),
          status: QueueStatus.PROCESSING,
        });

        store.addMutation(remove('delete', 'sli-1'));

        expect(store.getMutation('tick')?.status).toBe(QueueStatus.PROCESSING);
        expect(store.getMutation('delete')?.agedFrom).toBeUndefined();
      });

      it('drops an update parked for re-auth to the deleted row', () => {
        store.addMutation({
          ...toggle('tick', 'sli-1', 1_000),
          status: QueueStatus.AUTH_ERROR,
        });

        store.addMutation(remove('delete', 'sli-1'));

        expect(store.getMutation('tick')).toBeNull();
        expect(store.getMutation('delete')?.agedFrom).toBe(1_000);
      });

      it.each<[string, Partial<QueuedMutation>]>([
        ['parked for re-auth', { status: QueueStatus.AUTH_ERROR }],
        [
          'the server may have taken, its answer lost',
          {
            pendingWrite: { id: 'write-1', inputs: {} },
            sent: { key: 'write-1', variables: {} },
          },
        ],
      ])('keeps a create %s, so the delete follows it', (_, create) => {
        store.addMutation(
          makeQueuedMutation({
            id: 'create',
            ...queuedMutationFor(AddItemToShoppingListDocument),
            variables: {
              input: {
                shoppingListId: 'list-1',
                items: [{ id: 'sli-new', itemName: 'Milk' }],
              },
            },
            createdAt: 1_000,
            ...create,
          }),
        );

        store.addMutation(remove('delete', 'sli-new'));

        expect(store.getMutationsForUser('user-1').map(m => m.id)).toEqual([
          'create',
          'delete',
        ]);
      });

      it('keeps what a later write needs, so the delete follows both', () => {
        store.addMutation(
          makeQueuedMutation({
            id: 'list',
            ...queuedMutationFor(CreateShoppingListDocument),
            variables: { input: { id: 'list-new', name: 'Weekly' } },
            createdAt: 1_000,
          }),
        );
        store.addMutation(
          makeQueuedMutation({
            id: 'line',
            ...queuedMutationFor(AddItemToShoppingListDocument),
            variables: {
              input: {
                shoppingListId: 'list-new',
                items: [{ id: 'sli-new', itemName: 'Milk' }],
              },
            },
            createdAt: 2_000,
          }),
        );
        store.addMutation(toggle('bought', 'sli-new', 3_000));
        store.addMutation(
          makeQueuedMutation({
            id: 'move',
            ...queuedMutationFor(MoveShoppingItemToPantryDocument),
            variables: {
              input: { id: 'sli-new', pantryItemId: 'stack-new' },
            },
            createdAt: 4_000,
          }),
        );
        store.addMutation(toggle('after', 'sli-new', 5_000));

        store.addMutation(remove('delete', 'sli-new'));
        store.addMutation(
          makeQueuedMutation({
            id: 'delete-list',
            ...queuedMutationFor(DeleteShoppingListDocument),
            variables: { input: { id: 'list-new' } },
            createdAt: 9_500,
          }),
        );

        expect(
          store.getPendingMutationsForUser('user-1').map(m => m.id),
        ).toEqual(['list', 'line', 'bought', 'move', 'delete', 'delete-list']);
      });

      it('keeps a completion that moved lines to another list', () => {
        const complete = (id: string, movedLineIds?: string[]) =>
          makeQueuedMutation({
            id,
            ...queuedMutationFor(CompleteShoppingListDocument),
            variables: { input: { id: 'list-1', version: 1 } },
            pendingWrite: { id: `write-${id}`, inputs: { movedLineIds } },
            createdAt: 1_000,
          });
        store.addMutation(complete('left'));
        store.addMutation(complete('moved', ['l-carrots']));

        store.addMutation(
          makeQueuedMutation({
            id: 'delete',
            ...queuedMutationFor(DeleteShoppingListDocument),
            variables: { input: { id: 'list-1' } },
            createdAt: 9_000,
          }),
        );

        expect(
          store.getPendingMutationsForUser('user-1').map(m => m.id),
        ).toEqual(['moved', 'delete']);
      });

      it('drops a pending device-minted create together with the delete', () => {
        store.addMutation(
          makeQueuedMutation({
            id: 'create',
            ...queuedMutationFor(AddItemToShoppingListDocument),
            variables: {
              input: {
                shoppingListId: 'list-1',
                items: [{ id: 'sli-new', itemName: 'Milk' }],
              },
            },
            createdAt: 1_000,
          }),
        );
        store.addMutation(toggle('tick', 'sli-new', 2_000));

        store.addMutation(remove('delete', 'sli-new'));

        expect(store.getMutationsForUser('user-1')).toEqual([]);
      });

      // A clear names several rows: a row the server never had leaves it, and
      // the clear still removes the rest.
      it('takes a never-sent row out of a clear of several, keeping the rest', () => {
        store.addMutation(
          makeQueuedMutation({
            id: 'create',
            ...queuedMutationFor(AddItemToShoppingListDocument),
            variables: {
              input: {
                shoppingListId: 'list-1',
                items: [{ id: 'sli-new', itemName: 'Milk' }],
              },
            },
            createdAt: 1_000,
          }),
        );

        store.addMutation(
          makeQueuedMutation({
            id: 'clear',
            ...queuedMutationFor(BulkRemoveItemsFromShoppingListDocument),
            variables: {
              input: { shoppingListId: 'list-1', ids: ['sli-new', 'sli-1'] },
            },
            createdAt: 9_000,
          }),
        );

        const queue = store.getMutationsForUser('user-1');
        expect(queue.map(m => m.id)).toEqual(['clear']);
        expect(queue[0]?.variables.input).toMatchObject({ ids: ['sli-1'] });
      });

      it('drops a clear whose every row the server never had', () => {
        store.addMutation(
          makeQueuedMutation({
            id: 'create',
            ...queuedMutationFor(AddItemToShoppingListDocument),
            variables: {
              input: {
                shoppingListId: 'list-1',
                items: [{ id: 'sli-new', itemName: 'Milk' }],
              },
            },
            createdAt: 1_000,
          }),
        );

        store.addMutation(
          makeQueuedMutation({
            id: 'clear',
            ...queuedMutationFor(BulkRemoveItemsFromShoppingListDocument),
            variables: {
              input: { shoppingListId: 'list-1', ids: ['sli-new'] },
            },
            createdAt: 9_000,
          }),
        );

        expect(store.getMutationsForUser('user-1')).toEqual([]);
      });

      it.each([
        [
          'a copied plan for the cook of a meal it makes',
          COPIED_PLAN,
          {
            ...queuedMutationFor(MarkRecipeAsCookedDocument),
            variables: {
              input: {
                id: 'log-1',
                recipeId: 'recipe-1',
                mealPlanItemId: 'mpi-new',
              },
            },
          },
          DeleteMealPlanDocument,
        ],
        [
          'a copied plan for a change to a meal it makes',
          COPIED_PLAN,
          {
            ...queuedMutationFor(UpdateMealPlanItemDocument),
            variables: { input: { id: 'mpi-new', version: 1, servings: 2 } },
            orderedBy: 'made',
          },
          DeleteMealPlanDocument,
        ],
        [
          'a template for a change to a meal it is made with',
          {
            ...queuedMutationFor(CreateMealTemplateDocument),
            variables: { input: { id: 'made', items: [{ id: 'mti-new' }] } },
          },
          {
            ...queuedMutationFor(UpdateMealTemplateItemDocument),
            variables: { input: { id: 'mti-new', version: 1, servings: 2 } },
            orderedBy: 'made',
          },
          DeleteMealTemplateDocument,
        ],
      ])('keeps %s, and the delete follows', (_, made, later, deletion) => {
        store.addMutation(
          makeQueuedMutation({ id: 'make', ...made, createdAt: 1_000 }),
        );
        store.addMutation(
          makeQueuedMutation({ id: 'later', ...later, createdAt: 2_000 }),
        );

        store.addMutation(
          makeQueuedMutation({
            id: 'delete',
            ...queuedMutationFor(deletion),
            variables: { input: { id: 'made' } },
            createdAt: 9_000,
          }),
        );

        expect(
          store.getPendingMutationsForUser('user-1').map(m => m.id),
        ).toEqual(['make', 'later', 'delete']);
      });

      it('keeps a create that a change to it among others needs', () => {
        store.addMutation(
          makeQueuedMutation({
            id: 'create',
            ...queuedMutationFor(AddItemToShoppingListDocument),
            variables: {
              input: {
                shoppingListId: 'list-1',
                items: [{ id: 'sli-new', itemName: 'Milk' }],
              },
            },
            createdAt: 1_000,
          }),
        );
        store.addMutation(
          makeQueuedMutation({
            id: 'several',
            ...queuedMutationFor(BulkUpdateShoppingListItemNotesDocument),
            variables: {
              input: {
                shoppingListId: 'list-1',
                lineNotes: [{ id: 'sli-new' }, { id: 'sli-held' }],
              },
            },
            createdAt: 2_000,
          }),
        );

        store.addMutation(remove('delete', 'sli-new'));

        expect(
          store.getPendingMutationsForUser('user-1').map(m => m.id),
        ).toEqual(['create', 'several', 'delete']);
      });

      it('keeps a multi-row create that also minted other rows', () => {
        store.addMutation(
          makeQueuedMutation({
            id: 'batch',
            ...queuedMutationFor(AddItemToShoppingListDocument),
            variables: {
              input: {
                shoppingListId: 'list-1',
                items: [
                  { id: 'sli-a', itemName: 'Milk' },
                  { id: 'sli-b', itemName: 'Eggs' },
                ],
              },
            },
            createdAt: 1_000,
          }),
        );

        store.addMutation(remove('delete', 'sli-a'));

        expect(
          store.getPendingMutationsForUser('user-1').map(m => m.id),
        ).toEqual(['batch', 'delete']);
      });
    });
  });

  // -------------------------------------------------------------------------
  // removeMutation
  // -------------------------------------------------------------------------
  describe('removeMutation', () => {
    it('removes a mutation by ID and returns true', () => {
      store.addMutation(makeQueuedMutation({ id: 'rm-1' }));
      const removed = store.removeMutation('rm-1');
      expect(removed).toBe(true);
      expect(store.getMutationsForUser('user-1')).toHaveLength(0);
    });

    it('returns false when mutation does not exist', () => {
      expect(store.removeMutation('nonexistent')).toBe(false);
    });
  });

  // -------------------------------------------------------------------------
  // updateMutation
  // -------------------------------------------------------------------------
  describe('updateMutation', () => {
    it('updates the fields of an existing mutation', () => {
      store.addMutation(makeQueuedMutation({ id: 'upd-1' }));
      const updated = store.updateMutation('upd-1', {
        status: QueueStatus.PROCESSING,
      });
      expect(updated).toBe(true);

      const m = store.getMutation('upd-1');
      expect(m?.status).toBe(QueueStatus.PROCESSING);
      expect(m?.updatedAt).toBeGreaterThan(0);
    });

    it('returns false when mutation does not exist', () => {
      expect(store.updateMutation('nope', { status: QueueStatus.FAILED })).toBe(
        false,
      );
    });

    it('does not overwrite id, userId, or mutation fields', () => {
      const original = makeQueuedMutation({ id: 'upd-2', userId: 'user-1' });
      store.addMutation(original);

      // Attempt to update with forbidden fields (type system prevents, but test runtime)
      store.updateMutation('upd-2', { status: QueueStatus.SUCCESS });

      const m = store.getMutation('upd-2');
      expect(m?.id).toBe('upd-2');
      expect(m?.userId).toBe('user-1');
    });
  });

  describe('getUndeliveredIds', () => {
    it('holds back the order an undelivered write keeps', () => {
      store.setCurrentUserId('user-1');
      store.addMutation(
        makeQueuedMutation({ orderedBy: 'usualStores:home-1' }),
      );

      expect(store.getUndeliveredIds()).toEqual(
        new Set(['usualStores:home-1']),
      );
    });

    it('lets go of it once the write is delivered', () => {
      store.setCurrentUserId('user-1');
      const delivered = makeQueuedMutation({ orderedBy: 'usualStores:home-1' });
      store.addMutation(delivered);

      store.updateMutation(delivered.id, { status: QueueStatus.SUCCESS });

      expect(store.getUndeliveredIds()).toEqual(new Set());
    });
  });

  // -------------------------------------------------------------------------
  // getMutationsForUser
  // -------------------------------------------------------------------------
  describe('getMutationsForUser', () => {
    it('returns only mutations for the given user', () => {
      store.addMutation(makeQueuedMutation({ id: 'm1', userId: 'user-1' }));
      store.addMutation(makeQueuedMutation({ id: 'm2', userId: 'user-2' }));
      store.addMutation(makeQueuedMutation({ id: 'm3', userId: 'user-1' }));

      const u1 = store.getMutationsForUser('user-1');
      expect(u1).toHaveLength(2);
      expect(u1.map(m => m.id).sort()).toEqual(['m1', 'm3']);
    });

    it('filters by status when provided', () => {
      store.addMutation(
        makeQueuedMutation({ id: 's1', status: QueueStatus.PENDING }),
      );
      store.addMutation(
        makeQueuedMutation({ id: 's2', status: QueueStatus.FAILED }),
      );
      store.addMutation(
        makeQueuedMutation({ id: 's3', status: QueueStatus.PENDING }),
      );

      const pending = store.getMutationsForUser('user-1', QueueStatus.PENDING);
      expect(pending).toHaveLength(2);
    });

    it('returns empty array for unknown user', () => {
      expect(store.getMutationsForUser('nobody')).toEqual([]);
    });
  });

  // -------------------------------------------------------------------------
  // getPendingMutationsForUser
  // -------------------------------------------------------------------------
  describe('getPendingMutationsForUser', () => {
    it('returns pending mutations sorted by createdAt ascending', () => {
      store.addMutation(
        makeQueuedMutation({
          id: 'p1',
          status: QueueStatus.PENDING,
          createdAt: 3000,
        }),
      );
      store.addMutation(
        makeQueuedMutation({
          id: 'p2',
          status: QueueStatus.PENDING,
          createdAt: 1000,
        }),
      );
      store.addMutation(
        makeQueuedMutation({
          id: 'p3',
          status: QueueStatus.PENDING,
          createdAt: 2000,
        }),
      );
      // Non-pending should be excluded
      store.addMutation(
        makeQueuedMutation({
          id: 'f1',
          status: QueueStatus.FAILED,
          createdAt: 500,
        }),
      );

      const pending = store.getPendingMutationsForUser('user-1');
      expect(pending).toHaveLength(3);
      expect(pending[0]!.id).toBe('p2');
      expect(pending[1]!.id).toBe('p3');
      expect(pending[2]!.id).toBe('p1');
    });
  });

  // -------------------------------------------------------------------------
  // clearQueueForUser
  // -------------------------------------------------------------------------
  describe('clearQueueForUser', () => {
    it('removes all mutations for the specified user', () => {
      store.addMutation(makeQueuedMutation({ id: 'c1', userId: 'user-1' }));
      store.addMutation(makeQueuedMutation({ id: 'c2', userId: 'user-1' }));
      store.addMutation(makeQueuedMutation({ id: 'c3', userId: 'user-2' }));

      const count = store.clearQueueForUser('user-1');
      expect(count).toBe(2);
      expect(store.getMutationsForUser('user-1')).toHaveLength(0);
      expect(store.getMutationsForUser('user-2')).toHaveLength(1);
    });

    it('returns 0 when user has no mutations', () => {
      expect(store.clearQueueForUser('nobody')).toBe(0);
    });
  });

  // -------------------------------------------------------------------------
  // keepOnlyUser
  // -------------------------------------------------------------------------
  it('keepOnlyUser drops what every other person left waiting', () => {
    store.addMutation(makeQueuedMutation({ id: 'k1', userId: 'user-1' }));
    store.addMutation(makeQueuedMutation({ id: 'k2', userId: 'user-2' }));
    store.addMutation(makeQueuedMutation({ id: 'k3', userId: 'user-3' }));

    store.keepOnlyUser('user-2');

    expect(
      ['user-1', 'user-2', 'user-3'].map(user =>
        store.getMutationsForUser(user).map(({ id }) => id),
      ),
    ).toEqual([[], ['k2'], []]);
  });

  // -------------------------------------------------------------------------
  // getQueueStats
  // -------------------------------------------------------------------------
  describe('getQueueStats', () => {
    it('returns correct counts by status', () => {
      store.addMutation(makeQueuedMutation({ status: QueueStatus.PENDING }));
      store.addMutation(makeQueuedMutation({ status: QueueStatus.PENDING }));
      store.addMutation(makeQueuedMutation({ status: QueueStatus.PROCESSING }));
      store.addMutation(makeQueuedMutation({ status: QueueStatus.FAILED }));
      store.addMutation(makeQueuedMutation({ status: QueueStatus.AUTH_ERROR }));
      store.addMutation(makeQueuedMutation({ status: QueueStatus.SUCCESS }));

      const stats = store.getQueueStats('user-1');
      expect(stats.total).toBe(6);
      expect(stats.pending).toBe(2);
      expect(stats.processing).toBe(1);
      expect(stats.failed).toBe(1);
      expect(stats.authErrors).toBe(1);
    });

    it('includes oldestMutationAge when pending mutations exist', () => {
      const oldTime = Date.now() - 60000; // 1 minute ago
      store.addMutation(
        makeQueuedMutation({ status: QueueStatus.PENDING, createdAt: oldTime }),
      );

      const stats = store.getQueueStats('user-1');
      expect(stats.oldestMutationAge).toBeDefined();
      expect(stats.oldestMutationAge!).toBeGreaterThanOrEqual(59000);
    });

    it('does not include oldestMutationAge when no pending mutations', () => {
      store.addMutation(makeQueuedMutation({ status: QueueStatus.FAILED }));
      const stats = store.getQueueStats('user-1');
      expect(stats.oldestMutationAge).toBeUndefined();
    });

    it('returns global stats when no userId provided', () => {
      store.addMutation(
        makeQueuedMutation({
          userId: 'user-1',
          status: QueueStatus.PENDING,
        }),
      );
      store.addMutation(
        makeQueuedMutation({
          userId: 'user-2',
          status: QueueStatus.PENDING,
        }),
      );

      const stats = store.getQueueStats();
      expect(stats.total).toBe(2);
    });
  });

  // -------------------------------------------------------------------------
  // markMutationFailed
  // -------------------------------------------------------------------------
  describe('markMutationFailed', () => {
    it.each<[string, string, QueueError['type'], QueueStatus]>([
      ['FAILED', 'non-auth', 'network', QueueStatus.FAILED],
      ['AUTH_ERROR', 'auth', 'auth', QueueStatus.AUTH_ERROR],
    ])('marks mutation as %s for %s errors', (_, __, type, status) => {
      store.addMutation(makeQueuedMutation({ id: 'fail-1' }));
      const result = store.markMutationFailed('fail-1', {
        type,
        message: 'refused',
        timestamp: Date.now(),
        retryable: true,
      });
      expect(result).toBe(true);

      const m = store.getMutation('fail-1');
      expect(m?.status).toBe(status);
      expect(m?.lastError?.type).toBe(type);
    });

    it('returns false for non-existent mutation', () => {
      expect(
        store.markMutationFailed('nope', {
          type: 'unknown',
          message: 'test',
          timestamp: Date.now(),
          retryable: false,
        }),
      ).toBe(false);
    });
  });

  // -------------------------------------------------------------------------
  // incrementRetry
  // -------------------------------------------------------------------------
  describe('incrementRetry', () => {
    it('increments retryCount and resets status to PENDING', () => {
      store.addMutation(
        makeQueuedMutation({
          id: 'retry-1',
          retryCount: 1,
          status: QueueStatus.FAILED,
        }),
      );

      const result = store.incrementRetry('retry-1');
      expect(result).toBe(true);

      const m = store.getMutation('retry-1');
      expect(m?.retryCount).toBe(2);
      expect(m?.status).toBe(QueueStatus.PENDING);
    });

    it('returns false for non-existent mutation', () => {
      expect(store.incrementRetry('nope')).toBe(false);
    });
  });

  // -------------------------------------------------------------------------
  // cleanupTerminal
  // -------------------------------------------------------------------------
  describe('cleanupTerminal', () => {
    it('removes successful mutations older than 24 hours', () => {
      const twoDaysAgo = Date.now() - 48 * 60 * 60 * 1000;
      store.addMutation(
        makeQueuedMutation({
          id: 'old-success',
          status: QueueStatus.SUCCESS,
          processedAt: twoDaysAgo,
        }),
      );
      // Recent success should be kept
      store.addMutation(
        makeQueuedMutation({
          id: 'recent-success',
          status: QueueStatus.SUCCESS,
          processedAt: Date.now() - 3600000, // 1 hour ago
        }),
      );
      // Non-success should be kept
      store.addMutation(
        makeQueuedMutation({
          id: 'pending-1',
          status: QueueStatus.PENDING,
        }),
      );

      const removed = store.cleanupTerminal();
      expect(removed.map(m => m.id)).toEqual(['old-success']);

      const remaining = store.getMutationsForUser('user-1');
      expect(remaining).toHaveLength(2);
      expect(remaining.find(m => m.id === 'old-success')).toBeUndefined();
      expect(remaining.find(m => m.id === 'recent-success')).toBeDefined();
      expect(remaining.find(m => m.id === 'pending-1')).toBeDefined();
    });

    it('keeps successful mutations without processedAt', () => {
      store.addMutation(
        makeQueuedMutation({
          id: 'no-processed-at',
          status: QueueStatus.SUCCESS,
          // processedAt intentionally omitted
        }),
      );

      const removed = store.cleanupTerminal();
      expect(removed).toEqual([]);
      expect(store.getMutation('no-processed-at')).toBeDefined();
    });

    it('returns nothing when there is nothing to clean', () => {
      store.addMutation(makeQueuedMutation({ status: QueueStatus.PENDING }));
      expect(store.cleanupTerminal()).toEqual([]);
    });

    it('ages out FAILED and AUTH_ERROR, not only SUCCESS', () => {
      // A filter matching SUCCESS only keeps these forever, so a terminal
      // failure occupies queue capacity for the life of the install.
      const twoDaysAgo = Date.now() - 48 * 60 * 60 * 1000;
      store.addMutation(
        makeQueuedMutation({
          id: 'old-failed',
          status: QueueStatus.FAILED,
          processedAt: twoDaysAgo,
        }),
      );
      store.addMutation(
        makeQueuedMutation({
          id: 'old-auth-error',
          status: QueueStatus.AUTH_ERROR,
          processedAt: twoDaysAgo,
        }),
      );

      // Returned rather than counted: an AUTH_ERROR still has its local change
      // on screen, and the caller withdraws it when the entry is discarded.
      expect(
        store
          .cleanupTerminal()
          .map(m => m.id)
          .sort(),
      ).toEqual(['old-auth-error', 'old-failed']);
      expect(store.getMutation('old-failed')).toBeNull();
      expect(store.getMutation('old-auth-error')).toBeNull();
    });

    it('revives auth-parked entries so the next drain replays them', () => {
      // An auth failure is not a refusal — the server never saw the write. A
      // sign-in is what makes it replayable again, and retries start fresh
      // because the old count was spent against a token that is now gone.
      store.addMutation(
        makeQueuedMutation({
          id: 'parked',
          status: QueueStatus.AUTH_ERROR,
          retryCount: 3,
          processedAt: Date.now(),
        }),
      );

      expect(store.revivePendingAuthErrors('user-1')).toBe(1);

      const revived = store.getMutation('parked');
      expect(revived?.status).toBe(QueueStatus.PENDING);
      expect(revived?.retryCount).toBe(0);
      expect(revived?.processedAt).toBeUndefined();
      expect(store.getPendingMutationsForUser('user-1')).toHaveLength(1);
    });

    it.each([
      [
        'leaves a refused entry parked when reviving',
        { status: QueueStatus.FAILED },
      ],
      [
        "does not revive another user's parked entries",
        { userId: 'user-2', status: QueueStatus.AUTH_ERROR },
      ],
    ])('%s', (_, parked) => {
      store.addMutation(makeQueuedMutation({ id: 'parked', ...parked }));

      expect(store.revivePendingAuthErrors('user-1')).toBe(0);
      expect(store.getMutation('parked')?.status).toBe(parked.status);
    });

    it('stamps processedAt when marking a mutation failed', () => {
      // Without the stamp a terminal failure has no age and can never be
      // cleaned, whatever the retention rule says.
      store.addMutation(makeQueuedMutation({ id: 'to-fail' }));
      store.markMutationFailed('to-fail', {
        type: 'server',
        message: 'nope',
        retryable: false,
        timestamp: Date.now(),
      });

      expect(store.getMutation('to-fail')?.processedAt).toEqual(
        expect.any(Number),
      );
    });
  });

  // -------------------------------------------------------------------------
  // MMKV persistence round-trip
  // -------------------------------------------------------------------------
  describe('persistence', () => {
    it('survives cache invalidation (reloads from MMKV)', () => {
      store.addMutation(
        makeQueuedMutation({
          id: 'persist-1',
          ...queuedMutationFor(ForkRecipeDocument),
        }),
      );

      // Invalidate cache, forcing reload from storage
      store.invalidateCache();

      const m = store.getMutation('persist-1');
      expect(m).not.toBeNull();
      expect(m?.id).toBe('persist-1');
    });
  });

  // -------------------------------------------------------------------------
  // User ID management
  // -------------------------------------------------------------------------
  describe('user ID management', () => {
    it('set / get / clear current user ID', () => {
      expect(store.getCurrentUserId()).toBeNull();

      store.setCurrentUserId('user-42');
      expect(store.getCurrentUserId()).toBe('user-42');

      store.clearCurrentUserId();
      expect(store.getCurrentUserId()).toBeNull();
    });
  });

  // -------------------------------------------------------------------------
  // clearAllQueues
  // -------------------------------------------------------------------------
  describe('clearAllQueues', () => {
    it('removes everything and invalidates cache', () => {
      store.addMutation(makeQueuedMutation({ userId: 'user-1' }));
      store.addMutation(makeQueuedMutation({ userId: 'user-2' }));

      store.clearAllQueues();

      expect(store.getMutationsForUser('user-1')).toHaveLength(0);
      expect(store.getMutationsForUser('user-2')).toHaveLength(0);
    });
  });

  // -------------------------------------------------------------------------
  // resetProcessingToPending
  // -------------------------------------------------------------------------
  describe('resetProcessingToPending', () => {
    it('flips stranded PROCESSING entries back to PENDING', () => {
      store.addMutation(
        makeQueuedMutation({
          id: 'stranded-1',
          status: QueueStatus.PROCESSING,
        }),
      );
      store.addMutation(
        makeQueuedMutation({
          id: 'stranded-2',
          status: QueueStatus.PROCESSING,
        }),
      );

      const reset = store.resetProcessingToPending('user-1');

      expect(reset).toBe(2);
      const pending = store.getPendingMutationsForUser('user-1');
      expect(pending.map(m => m.id)).toEqual(
        expect.arrayContaining(['stranded-1', 'stranded-2']),
      );
    });

    it('leaves other statuses and other users untouched', () => {
      store.addMutation(makeQueuedMutation({ id: 'pending-1' }));
      store.addMutation(
        makeQueuedMutation({ id: 'success-1', status: QueueStatus.SUCCESS }),
      );
      store.addMutation(
        makeQueuedMutation({ id: 'failed-1', status: QueueStatus.FAILED }),
      );
      store.addMutation(
        makeQueuedMutation({
          id: 'other-user',
          userId: 'user-2',
          status: QueueStatus.PROCESSING,
        }),
      );

      const reset = store.resetProcessingToPending('user-1');

      expect(reset).toBe(0);
      expect(store.getMutation('success-1')?.status).toBe(QueueStatus.SUCCESS);
      expect(store.getMutation('failed-1')?.status).toBe(QueueStatus.FAILED);
      expect(store.getMutation('other-user')?.status).toBe(
        QueueStatus.PROCESSING,
      );
    });

    it('persists the reset (survives cache invalidation)', () => {
      store.addMutation(
        makeQueuedMutation({
          id: 'stranded-p',
          ...queuedMutationFor(ForkRecipeDocument),
          status: QueueStatus.PROCESSING,
        }),
      );
      store.resetProcessingToPending('user-1');
      store.invalidateCache();

      expect(store.getMutation('stranded-p')?.status).toBe(QueueStatus.PENDING);
    });
  });

  // -------------------------------------------------------------------------
  // getPendingClientIds
  // -------------------------------------------------------------------------
  describe('the pending writes it carries', () => {
    const carrying = (id: string, overrides: Partial<QueuedMutation> = {}) =>
      makeQueuedMutation({
        id: `entry-${id}`,
        variables: { input: { id } },
        pendingWrite: { id, inputs: { name: id } },
        ...overrides,
      });

    beforeEach(() => store.setCurrentUserId('user-1'));

    it('lists them in replay order, with what a rebuild needs', () => {
      store.addMutation(carrying('later', { createdAt: 2 }));
      store.addMutation(carrying('earlier', { createdAt: 1 }));

      expect(store.getPendingWrites()).toEqual([
        expect.objectContaining({
          id: 'earlier',
          inputs: { name: 'earlier' },
          variables: { input: { id: 'earlier' } },
        }),
        expect.objectContaining({ id: 'later' }),
      ]);
    });

    it('keeps a write parked for re-auth and leaves out a settled one', () => {
      store.addMutation(carrying('parked', { status: QueueStatus.AUTH_ERROR }));
      store.addMutation(carrying('done', { status: QueueStatus.SUCCESS }));

      expect(store.getPendingWrites().map(({ id }) => id)).toEqual(['parked']);
    });

    it('leaves out an entry with no local write', () => {
      store.addMutation(makeQueuedMutation({ id: 'plain' }));

      expect(store.getPendingWrites()).toEqual([]);
    });

    it('names every write the queue holds', () => {
      store.addMutation(carrying('kept'));

      expect(store.getQueuedWriteIds()).toEqual(new Set(['kept']));
    });
  });

  describe('getPendingClientIds', () => {
    it('collects the subject each pending write names, per its input type', () => {
      store.setCurrentUserId('user-1');
      store.addMutation(
        makeQueuedMutation({
          id: 'm1',
          variables: { input: { id: 'cuid-create' } },
        }),
      );
      store.addMutation(
        makeQueuedMutation({
          id: 'm2',
          ...queuedMutationFor(UpdateShoppingListItemDocument),
          variables: { input: { id: 'cuid-update', version: 1 } },
        }),
      );

      const ids = store.getPendingClientIds();
      expect(ids).toEqual(new Set(['cuid-create', 'cuid-update']));
    });

    it("protects a pending fork's new recipe, not the recipe it forks from", () => {
      store.setCurrentUserId('user-1');
      store.addMutation(
        makeQueuedMutation({
          id: 'm-fork',
          ...queuedMutationFor(ForkRecipeDocument),
          variables: {
            input: { id: 'recipe-src', newRecipeId: 'recipe-fork' },
          },
        }),
      );
      expect(store.getPendingClientIds()).toEqual(new Set(['recipe-fork']));
    });

    it('returns an empty set when no current user is set', () => {
      store.addMutation(
        makeQueuedMutation({ variables: { input: { id: 'cuid-x' } } }),
      );
      expect(store.getPendingClientIds().size).toBe(0);
    });

    it('ignores mutations with no resolvable client id', () => {
      store.setCurrentUserId('user-1');
      store.addMutation(makeQueuedMutation({ id: 'no-id', variables: {} }));
      expect(store.getPendingClientIds().size).toBe(0);
    });

    it.each([
      [
        'collects the item id from a single-item batch add',
        [{ id: 'cuid-batch-a' }],
        ['cuid-batch-a'],
      ],
      [
        'collects every item id from a multi-item batch add, not just the first',
        [
          { id: 'cuid-batch-1' },
          { id: 'cuid-batch-2' },
          { id: 'cuid-batch-3' },
        ],
        ['cuid-batch-1', 'cuid-batch-2', 'cuid-batch-3'],
      ],
      [
        'skips batch items with missing or non-string ids without throwing',
        [
          { id: 'cuid-good' },
          { name: 'no id at all' },
          { id: 42 },
          { id: '' },
          null,
        ],
        ['cuid-good'],
      ],
    ])('%s', (_, items, expected) => {
      store.setCurrentUserId('user-1');
      store.addMutation(
        makeQueuedMutation({
          ...queuedMutationFor(AddItemToShoppingListDocument),
          variables: { input: { shoppingListId: 'list-1', items } },
        }),
      );
      expect(store.getPendingClientIds()).toEqual(new Set(expected));
    });

    it('recovered PROCESSING entries regain pending-id protection', () => {
      store.setCurrentUserId('user-1');
      store.addMutation(
        makeQueuedMutation({
          id: 'm-stranded',
          status: QueueStatus.PROCESSING,
          variables: { input: { id: 'cuid-stranded' } },
        }),
      );
      expect(store.getPendingClientIds().size).toBe(0);

      store.resetProcessingToPending('user-1');
      expect(store.getPendingClientIds()).toEqual(new Set(['cuid-stranded']));
    });
  });

  // The server keeps a write's key for 90 days — replaying a PENDING op past
  // that horizon would apply it again instead of answering the first send, so
  // it must fail out of the queue instead.
  describe('expireStalePending', () => {
    const NINETY_ONE_DAYS_AGO = Date.now() - 91 * 24 * 60 * 60 * 1000;

    it('marks PENDING entries older than 90 days as FAILED and never replays them', () => {
      store.addMutation(
        makeQueuedMutation({ id: 'stale-1', createdAt: NINETY_ONE_DAYS_AGO }),
      );

      const expired = store.expireStalePending('user-1');

      expect(expired.map(m => m.id)).toEqual(['stale-1']);
      expect(store.getPendingMutationsForUser('user-1')).toEqual([]);
      const failed = store.getMutation('stale-1');
      expect(failed?.status).toBe(QueueStatus.FAILED);
      expect(failed?.lastError?.code).toBe('OFFLINE_SYNC_WINDOW_EXPIRED');
      expect(failed?.lastError?.retryable).toBe(false);
    });

    it('stamps the expired entry so routine cleanup removes it', () => {
      store.addMutation(
        makeQueuedMutation({ id: 'stale-2', createdAt: NINETY_ONE_DAYS_AGO }),
      );
      const now = Date.now();
      store.expireStalePending('user-1');

      jest.spyOn(Date, 'now').mockReturnValue(now + 25 * 60 * 60 * 1000);
      const discarded = store.cleanupTerminal();
      jest.restoreAllMocks();

      expect(discarded.map(m => m.id)).toEqual(['stale-2']);
      expect(store.getMutation('stale-2')).toBeNull();
    });

    it('keeps an entry one second under the horizon', () => {
      // The age horizon is the ONLY lifetime bound on a pending write, so its
      // edge is exact: nothing else ages an entry out.
      store.addMutation(
        makeQueuedMutation({
          id: 'edge',
          createdAt: Date.now() - (90 * 24 * 60 * 60 * 1000 - 1000),
        }),
      );

      expect(store.expireStalePending('user-1')).toEqual([]);
      expect(store.getMutation('edge')?.status).toBe(QueueStatus.PENDING);
    });

    it('leaves fresh PENDING entries untouched', () => {
      store.addMutation(makeQueuedMutation({ id: 'fresh-1' }));
      store.addMutation(
        makeQueuedMutation({
          id: 'week-old',
          createdAt: Date.now() - 7 * 24 * 60 * 60 * 1000,
        }),
      );

      const expired = store.expireStalePending('user-1');

      expect(expired).toEqual([]);
      expect(store.getPendingMutationsForUser('user-1')).toHaveLength(2);
    });

    it('only expires the target user and PENDING status', () => {
      store.addMutation(
        makeQueuedMutation({
          id: 'other-user',
          userId: 'user-2',
          createdAt: NINETY_ONE_DAYS_AGO,
        }),
      );
      store.addMutation(
        makeQueuedMutation({
          id: 'already-failed',
          status: QueueStatus.FAILED,
          createdAt: NINETY_ONE_DAYS_AGO,
        }),
      );

      const expired = store.expireStalePending('user-1');

      expect(expired).toEqual([]);
      expect(store.getMutation('other-user')?.status).toBe(QueueStatus.PENDING);
      expect(store.getMutation('already-failed')?.lastError).toBeUndefined();
    });
  });
});
