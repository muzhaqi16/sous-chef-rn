/**
 * The queue stores each entry without its document and reads it back as THIS
 * build's document for its operation, with its variables as stored.
 */
import { gql } from '@apollo/client';
import { storage } from '#store/deviceStorage';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { MUTATION_DOCUMENTS } from '#graphql/generated/mutationDocuments.generated';
import { authoredMutations } from '#/test-utils/queueableOperations';
import {
  makeQueuedMutation,
  queuedMutationFor,
} from '#/test-utils/queuedMutation';
import {
  CreatePantryItemDocument,
  RestockPantryItemDocument,
} from '#features/pantry/graphql/pantry.generated';
import { UpdateShoppingListItemDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { QueueStore } from '../queueStore';

const QUEUE_KEY = 'apollo-mutation-queue';

// The same operation as this build's, with a narrower selection.
const NARROWER_CREATE_PANTRY_ITEM = gql`
  mutation CreatePantryItem($input: CreatePantryItemInput!) {
    createPantryItem(input: $input) {
      __typename
    }
  }
`;

const readBlob = (): unknown => {
  const json = storage.getString(QUEUE_KEY);
  if (json === undefined) throw new Error('the queue wrote no blob');
  return JSON.parse(json);
};

beforeEach(() => {
  storage.clearAll();
});

describe('this build’s mutation documents', () => {
  it('name every mutation the app declares, each under its own operation', () => {
    expect(Object.keys(MUTATION_DOCUMENTS).sort()).toEqual(
      [...authoredMutations().keys()].sort(),
    );
    for (const [name, documentOf] of Object.entries(MUTATION_DOCUMENTS)) {
      expect(operationNameOf(documentOf())).toBe(name);
    }
  });
});

describe('the stored queue', () => {
  it('stores each entry without its document', () => {
    const store = new QueueStore();
    for (let index = 0; index < 60; index += 1) {
      store.addMutation(
        makeQueuedMutation({
          id: `line-${index}`,
          ...queuedMutationFor(
            index % 2 === 0
              ? CreatePantryItemDocument
              : RestockPantryItemDocument,
          ),
          variables: { input: { pantryId: 'p-1' } },
        }),
      );
    }

    const blob = readBlob() as { v: number; entries: object[] };
    expect(blob.v).toBe(4);
    expect(blob.entries).toHaveLength(60);
    expect(blob.entries.every(entry => !('mutation' in entry))).toBe(true);
  });

  it('reads an entry back as this build’s document, with its variables as stored', () => {
    const store = new QueueStore();
    const variables = { input: { pantryId: 'p-1' }, today: '2026-10-06' };
    store.addMutation(
      makeQueuedMutation({
        id: 'create-1',
        ...queuedMutationFor(NARROWER_CREATE_PANTRY_ITEM),
        variables,
      }),
    );

    store.invalidateCache();
    const reloaded = store.getMutation('create-1');

    expect(reloaded?.mutation).toBe(CreatePantryItemDocument);
    expect(reloaded?.variables).toEqual(variables);
  });

  it('keeps a pending write’s id and inputs, which a restart rebuilds it from', () => {
    const store = new QueueStore();
    store.setCurrentUserId('user-1');
    const pendingWrite = { id: 'write-1', inputs: { name: 'Milk' } };
    store.addMutation(
      makeQueuedMutation({
        id: 'create-1',
        ...queuedMutationFor(NARROWER_CREATE_PANTRY_ITEM),
        pendingWrite,
      }),
    );

    store.invalidateCache();

    expect(store.getMutation('create-1')?.pendingWrite).toEqual(pendingWrite);
  });

  it('reads the stored queue once storage opens, after a read before it did', () => {
    const store = new QueueStore();
    store.addMutation(
      makeQueuedMutation({
        id: 'restock-1',
        ...queuedMutationFor(RestockPantryItemDocument),
      }),
    );
    store.invalidateCache();

    const ready = jest.spyOn(storage, 'isReady').mockReturnValue(false);
    const read = jest.spyOn(storage, 'getString').mockImplementation(() => {
      throw new Error('Storage accessed before initialization');
    });
    expect(store.getMutationsForUser('user-1')).toEqual([]);
    ready.mockRestore();
    read.mockRestore();

    expect(store.getMutationsForUser('user-1').map(m => m.id)).toEqual([
      'restock-1',
    ]);
  });

  it('reads a queue it cannot parse once, as empty', () => {
    storage.set(QUEUE_KEY, '[{"operationName":');
    const store = new QueueStore();
    const read = jest.spyOn(storage, 'getString');

    expect(store.getMutationsForUser('user-1')).toEqual([]);
    expect(store.getMutationsForUser('user-1')).toEqual([]);
    expect(read).toHaveBeenCalledTimes(1);
    read.mockRestore();
  });

  it('lists an entry under an operation this build does not declare, and never sends it', () => {
    const store = new QueueStore();
    store.setCurrentUserId('user-1');
    store.addMutation(
      makeQueuedMutation({ id: 'retired', operationName: 'RetiredOperation' }),
    );
    store.addMutation(
      makeQueuedMutation({
        id: 'restock-1',
        ...queuedMutationFor(RestockPantryItemDocument),
      }),
    );

    store.invalidateCache();

    expect(store.getMutationsForUser('user-1').map(m => m.id)).toEqual([
      'restock-1',
    ]);
    expect(store.getBeforeUpdate().map(entry => entry.id)).toEqual(['retired']);
  });
});

describe('a queue an earlier app version stored', () => {
  // As the store build (4.10.6) wrote it: layout 3, the earlier contract's names.
  const earlierEntry = (
    id: string,
    operationName: string,
    status: string,
    createdAt: number,
  ) => ({
    id,
    userId: 'user-1',
    operationName,
    variables: { input: { id: `row-${id}` } },
    pendingWrite: {
      id: `write-${id}`,
      inputs: { fields: { name: `Line ${id}` } },
    },
    name: `Line ${id}`,
    status,
    createdAt,
    updatedAt: createdAt,
    retryCount: 0,
    maxRetries: 3,
  });

  const storeEarlierQueue = () =>
    storage.set(
      QUEUE_KEY,
      JSON.stringify({
        v: 3,
        entries: [
          earlierEntry(
            'tick',
            operationNameOf(UpdateShoppingListItemDocument),
            'pending',
            1,
          ),
          earlierEntry('renamed', 'MarkSuggestionDismissed', 'pending', 2),
          earlierEntry(
            'refused',
            operationNameOf(RestockPantryItemDocument),
            'refused',
            3,
          ),
          earlierEntry(
            'sent',
            operationNameOf(RestockPantryItemDocument),
            'success',
            4,
          ),
        ],
      }),
    );

  const openStore = () => {
    const store = new QueueStore();
    store.setCurrentUserId('user-1');
    return store;
  };

  it('sends none of it, and lists every change it had not saved', () => {
    storeEarlierQueue();
    const store = openStore();

    expect(store.getMutationsForUser('user-1')).toEqual([]);
    expect(store.getPendingWrites()).toEqual([]);
    expect(store.getBeforeUpdate().map(entry => entry.id)).toEqual([
      'tick',
      'renamed',
      'refused',
    ]);
  });

  it('stores the new layout at once, so a restart lists the same changes', () => {
    storeEarlierQueue();
    openStore().getMutationsForUser('user-1');

    const blob = readBlob() as { v: number; entries: object[] };
    expect(blob.v).toBe(4);
    expect(blob.entries).toEqual([]);
    expect(
      openStore()
        .getBeforeUpdate()
        .map(entry => entry.id),
    ).toEqual(['tick', 'renamed', 'refused']);
  });

  it('queues and keeps a change made after the update as usual', () => {
    storeEarlierQueue();
    const store = openStore();
    store.addMutation(
      makeQueuedMutation({
        id: 'after',
        ...queuedMutationFor(RestockPantryItemDocument),
      }),
    );

    store.invalidateCache();

    expect(store.getMutationsForUser('user-1').map(m => m.id)).toEqual([
      'after',
    ]);
    expect(store.getBeforeUpdate()).toHaveLength(3);
  });

  it('lets the person discard one, for good', () => {
    storeEarlierQueue();
    const store = openStore();

    store.discard('renamed');
    store.invalidateCache();

    expect(store.getBeforeUpdate().map(entry => entry.id)).toEqual([
      'tick',
      'refused',
    ]);
  });

  it('leaves nothing of a person who signs out', () => {
    storeEarlierQueue();
    openStore().clearQueueForUser('user-1');

    expect(openStore().getBeforeUpdate()).toEqual([]);
    expect(storage.getString(QUEUE_KEY)).not.toContain('Line tick');
  });

  it('lists only the signed-in person’s changes', () => {
    storeEarlierQueue();
    const store = new QueueStore();
    store.setCurrentUserId('user-2');

    expect(store.getBeforeUpdate()).toEqual([]);
  });
});
