import { ApolloClient } from '@apollo/client';
import type { DocumentNode } from 'graphql';
import type { LocalInputs } from '#replica/pendingWrite';
import { MockLink } from '@apollo/client/testing';
import { makeCache } from '#apollo/cache';
import { APOLLO_DEFAULT_OPTIONS } from '#apollo/defaultOptions';
import { pendingWritesOf } from '#apollo/pendingWrites/pendingWrites';
import { CombinedGraphQLErrors } from '@apollo/client/errors';
import {
  ErrorCode,
  RestrictionSeverity,
  TopLevelErrorCode,
} from '#graphql/generated/schemaTypes';
import { t } from '#i18n';
import { toastService } from '#services/toastService';
import { storage } from '#store/deviceStorage';
import {
  completeMockedResponse,
  recordMock,
  type MockDataFor,
  type RecordedMock,
} from '#/test-utils/apolloMockProvider';
import { heldRow } from '#replica/useRow';
import { SHOPPING_LIST_TABLE } from '#entities/shoppingList/listRows.generated';
import { DIETARY_RESTRICTION_TABLE } from '#entities/account/accountRows.generated';
import {
  DISLIKED_FOOD_TABLE,
  type DislikedFoodFields,
} from '#entities/dislikedFood/dislikedFoodRows.generated';
import { UpdateFoodDislikeDocument } from '#features/profile/hooks/useFoodDislikes.generated';
import { UpdateHomeDocument } from '#operations/home/home.generated';
import { RemoveDietaryRestrictionDocument } from '#operations/user/user.generated';
import { landListSeed } from '#/test-utils/scopeRowSeed';
import { heldStack } from '#/test-utils/fixtures/pantryFixtures';
import {
  heldLine,
  holdListsInReplica,
  homeShoppingList,
  landLines,
  landLists,
  landPurchaseRecord,
  listLine,
} from '#/test-utils/fixtures/shoppingListFixtures';
import { attachReplicaForSeeds, landListRows } from '#/test-utils/listRowSeed';
import {
  makeQueuedMutation,
  queuedMutationFor,
} from '#/test-utils/queuedMutation';
import { useStore } from '#store';
import { MarkRecipeAsCookedDocument } from '#features/recipes/graphql/recipe.generated';
import { OpenPantryItemBatchDocument } from '#entities/pantryItem/pantryItemWrites.generated';
import {
  AdjustPantryItemQuantityDocument,
  CorrectPantryItemPackageSizeDocument,
  UpdatePantryItemDocument,
  WastePantryItemBatchDocument,
} from '#features/pantry/graphql/pantry.generated';
import {
  AddItemToShoppingListDocument,
  BulkRemoveItemsFromShoppingListDocument,
  CorrectPurchasedItemsStoreDocument,
  CreateShoppingListDocument,
  DeleteShoppingListDocument,
  RemoveItemFromShoppingListDocument,
  UpdateShoppingListDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import { ShoppingListForConflictDocument } from '#features/shoppingList/offline/shoppingListConflict.generated';
import { MovePurchasedItemsToPantryDocument } from '#features/shoppingList/hooks/useBatchMoveToPantry.generated';
import { PantryItemForConflictDocument } from '#features/pantry/offline/pantryItemConflict.generated';
import { CreateReceiptCheckInDocument } from '#features/receipts/hooks/useReceiptCheckIn.generated';
import { useReceiptDraftStore } from '#features/receipts/store/receiptDraftStore';
import { seedDraft } from '#features/receipts/__tests__/helpers/receiptFixtures';
import {
  registerQueueFailureHandler,
  setChangesNotSavedOpener,
} from '../queueFailureHandler';
import { queueManager } from '../queueManager';
import { queueStore } from '../queueStore';
import {
  discardRefusedChange,
  namesNoRow,
  retryRefusedChange,
} from '../refusedChanges';
import { noteCleanAnswer } from '../serverAnswers';
import { QUEUE_FULL_CODE, QueueStatus } from '../types';

/**
 * What becomes of a stale write and a refused one, on a real client, cache,
 * queue and failure handler. Only the server is scripted.
 */

let mockClient: ApolloClient | null = null;
jest.mock('#apollo/clientRegistry', () => ({
  getApolloClient: () => mockClient,
  requireApolloClient: () => mockClient,
  registerApolloClient: jest.fn(),
  clearApolloClient: jest.fn(),
}));

const USER = {
  id: 'user-1',
  email: 'test@souschef.dev',
  isEmailVerified: true,
  isOnboarded: true,
};
const ITEM_ID = 'item-1';
const ROW = {
  __typename: 'PantryItem',
  id: ITEM_ID,
  version: 3,
  itemName: 'Milk',
  storageNotes: 'top shelf',
  expiresOn: '2027-01-10',
  minQuantity: { __typename: 'Quantity', value: 1, unitId: 'unit-pc' },
} as const;
/** The one package the device holds of it. */
const PACKAGE = {
  __typename: 'PantryItemBatch',
  id: 'batch-1',
  version: 1,
  pantryItemId: ITEM_ID,
  status: 'ACTIVE',
  openedAt: null,
  expiresOn: '2027-01-10',
} as const;
/** The stack's packages in use as the server holds them, by their dates. */
const packagesOn = (dates: Record<string, string>) => ({
  batchesConnection: {
    edges: Object.entries(dates).map(([id, expiresOn]) => ({
      node: { id, version: 1, expiresOn },
    })),
  },
});

const stale = () =>
  recordMock(UpdatePantryItemDocument, {
    data: {
      updatePantryItem: {
        __typename: 'ConflictError',
        code: ErrorCode.VersionConflict,
        message: 'stale',
      },
    },
    maxUsageCount: 1,
  });

const accepted = (version: number, fields: Record<string, unknown>) =>
  recordMock(UpdatePantryItemDocument, {
    data: {
      updatePantryItem: {
        __typename: 'UpdatePantryItemPayload',
        pantryItem: { ...ROW, ...fields, version },
      },
    },
    maxUsageCount: 1,
  });

const notFound = () =>
  recordMock(UpdatePantryItemDocument, {
    data: {
      updatePantryItem: {
        __typename: 'NotFoundError',
        code: ErrorCode.NotFound,
        message: 'gone',
        resource: 'PantryItem',
      },
    },
    maxUsageCount: 1,
  });

const serverRow = (fields: Record<string, unknown>) =>
  recordMock(PantryItemForConflictDocument, {
    data: { pantryItem: { ...ROW, ...fields } },
    maxUsageCount: 1,
  });

/** The server, answering in this order. */
function serverAnswers(...answers: RecordedMock[]): ApolloClient {
  const cache = makeCache();
  attachReplicaForSeeds(cache);
  landListSeed([{ ...ROW, pantryId: 'pantry-1' }, PACKAGE]);
  const client = new ApolloClient({
    cache,
    dataMasking: true,
    defaultOptions: APOLLO_DEFAULT_OPTIONS,
    link: new MockLink(answers.map(({ mock }) => completeMockedResponse(mock))),
  });
  mockClient = client;
  return client;
}

/** Queues a change as the device makes it offline, `place` in turn. */
function queueWrite(
  client: ApolloClient,
  { id, place = 0 }: { id: string; place?: number },
  document: DocumentNode,
  input: Record<string, unknown>,
  inputs: LocalInputs,
): void {
  const writes = pendingWritesOf(client.cache);
  const variables = { input };
  const write = writes.begin(document, variables, inputs);
  const orderedBy = writes.orderOf(write);
  writes.markQueued(write.id);
  queueStore.addMutation(
    makeQueuedMutation({
      id,
      createdAt: Date.now() + place,
      ...queuedMutationFor(document),
      variables,
      pendingWrite: { id: write.id, inputs: write.inputs },
      ...(orderedBy && { orderedBy }),
    }),
  );
}

/** An edit of the notes unless stated, made offline at version 3 and queued. */
function queueEdit(
  client: ApolloClient,
  id: string,
  fields: { storageNotes: string } | { expiresOn: string } = {
    storageNotes: 'my notes',
  },
  dated: { expiresOnBatchIds?: string[] } = {},
): void {
  queueWrite(
    client,
    { id },
    UpdatePantryItemDocument,
    { id: ITEM_ID, version: 3, ...fields, ...dated },
    {
      entity: { __typename: 'PantryItem', id: ITEM_ID },
      fields: { ...fields, updatedAt: '2026-11-01T10:00:00.000Z' },
    },
  );
}

const NOW = '2026-12-01T12:00:00.000Z';

/** A change of the item or its package, made offline with the device at 3 and 1. */
interface OwnChange {
  document: DocumentNode;
  input: Record<string, unknown>;
  inputs: LocalInputs;
  /** The versions its rows are at once the server has it. */
  answer: (at: { stack: number; batch: number }) => Record<string, unknown>;
  /** The version it goes at behind another change of the item. */
  landsAt?: number;
}

/** The item and its package as an answer states them. */
const stackAt = ({ stack, batch }: { stack: number; batch: number }) => ({
  __typename: 'PantryItem',
  id: ITEM_ID,
  version: stack,
  batchesConnection: {
    edges: [{ node: { id: PACKAGE.id, version: batch } }],
  },
});

const COUNT: OwnChange = {
  document: AdjustPantryItemQuantityDocument,
  input: {
    id: ITEM_ID,
    version: 3,
    reason: 'Counted',
    quantity: { value: 1, unit: { id: 'unit-pc' } },
  },
  inputs: { held: 1, now: NOW },
  answer: at => ({
    adjustPantryItemQuantity: {
      __typename: 'AdjustPantryItemQuantityPayload',
      pantryItem: stackAt(at),
    },
  }),
  landsAt: 4,
};
const COOK: OwnChange = {
  document: MarkRecipeAsCookedDocument,
  input: { id: 'log-1', recipeId: 'recipe-1' },
  inputs: { draws: [{ pantryItemId: ITEM_ID, delta: -1 }], now: NOW },
  answer: at => ({
    markRecipeAsCooked: {
      __typename: 'MarkRecipeAsCookedPayload',
      pantryItems: [stackAt(at)],
    },
  }),
};
const WASTE: OwnChange = {
  document: WastePantryItemBatchDocument,
  input: { batchId: PACKAGE.id, version: 1 },
  inputs: { pantryItemId: ITEM_ID, held: 1, reason: 'SPOILED', now: NOW },
  answer: at => ({
    wastePantryItemBatch: {
      __typename: 'WastePantryItemBatchPayload',
      pantryItem: stackAt(at),
    },
  }),
};
const OPEN: OwnChange = {
  document: OpenPantryItemBatchDocument,
  input: { batchId: PACKAGE.id, version: 1 },
  inputs: {
    pantryItemId: ITEM_ID,
    entity: { __typename: 'PantryItemBatch', id: PACKAGE.id },
    fields: { isOpened: true, openedAt: NOW },
  },
  answer: at => ({
    openPantryItemBatch: {
      __typename: 'OpenPantryItemBatchPayload',
      pantryItem: stackAt(at),
    },
  }),
  landsAt: 2,
};
const CORRECT: OwnChange = {
  document: CorrectPantryItemPackageSizeDocument,
  input: {
    batchId: PACKAGE.id,
    version: 3,
    reason: 'Misread',
    correction: { portionsPerTrackingUnit: 10 },
  },
  inputs: { pantryItemId: ITEM_ID, portions: 10 },
  answer: at => ({
    correctPantryItemPackageSize: {
      __typename: 'CorrectPantryItemPackageSizePayload',
      pantryItem: { id: ITEM_ID, version: at.stack },
    },
  }),
  landsAt: 4,
};

/** The row as the device shows it, its pending writes included. */
const shownRow = () => heldStack(ITEM_ID);

const drain = () => queueManager.processQueue();

let toastError: jest.SpyInstance;

holdListsInReplica();

// A sent entry leaves the queue on a timer, which must find nothing of a later test's.
let entries = 0;
let EDIT = '';
let ADD = '';
let EDIT_OF_ADD = '';

beforeEach(() => {
  entries += 1;
  EDIT = `edit-${entries}`;
  ADD = `add-${entries}`;
  EDIT_OF_ADD = `edit-of-add-${entries}`;
  storage.clearAll();
  queueStore.invalidateCache();
  queueStore.setCurrentUserId('user-1');
  useStore.setState({
    user: USER,
    accessToken: 'token',
    isOnline: true,
    apiReachable: true,
  });
  registerQueueFailureHandler();
  toastError = jest.spyOn(toastService, 'error').mockImplementation();
  toastError.mockClear();
});

afterEach(async () => {
  // `whenIdle` runs a pass, which must find nothing left to send.
  storage.clearAll();
  queueStore.invalidateCache();
  await queueManager.whenIdle();
  jest.restoreAllMocks();
});

describe('a version conflict', () => {
  it.each<{
    changed: string;
    theirs: Record<string, unknown>;
    edit: Parameters<typeof queueEdit>[2];
    dated?: Parameters<typeof queueEdit>[3];
  }>([
    {
      changed: 'a different field',
      theirs: { itemName: 'Oat milk' },
      edit: { storageNotes: 'my notes' },
    },
    {
      changed: 'the soonest date, by a package the edit does not name',
      theirs: {
        itemName: 'Oat milk',
        expiresOn: '2027-01-02',
        ...packagesOn({ 'batch-1': '2027-01-10', 'batch-2': '2027-01-02' }),
      },
      edit: { expiresOn: '2027-01-20' },
      dated: { expiresOnBatchIds: ['batch-1'] },
    },
  ])(
    'sends the edit again when another member changed $changed',
    async ({ theirs, edit, dated }) => {
      const first = stale();
      const row = serverRow({ version: 4, ...theirs });
      const second = accepted(5, { itemName: 'Oat milk', ...edit });
      const client = serverAnswers(first, row, second);
      queueEdit(client, EDIT, edit, dated);

      await drain();

      expect(first.fired).toEqual([
        expect.objectContaining({
          input: expect.objectContaining({ version: 3 }),
        }),
      ]);
      expect(second.fired).toEqual([
        expect.objectContaining({
          input: expect.objectContaining({ version: 4 }),
        }),
      ]);
      expect(toastError).not.toHaveBeenCalled();
      expect(queueStore.getRefused()).toEqual([]);
      expect(shownRow()).toMatchObject({ itemName: 'Oat milk', ...edit });
    },
  );

  // Each raises the version of the stack and of the batch it draws on by one.
  it.each<{ change: string; then: string; first: OwnChange; next: OwnChange }>([
    { change: 'a cook', then: 'a count', first: COOK, next: COUNT },
    {
      change: 'a package thrown out',
      then: 'a count',
      first: WASTE,
      next: COUNT,
    },
    { change: 'a package opened', then: 'a count', first: OPEN, next: COUNT },
    { change: 'a count', then: 'a package opened', first: COUNT, next: OPEN },
    {
      change: 'a count',
      then: 'a size corrected',
      first: COUNT,
      next: CORRECT,
    },
  ])(
    'is not met by $then behind $change the person made of the same item',
    async ({ first, next }) => {
      const answers = [first, next].map((change, at) =>
        recordMock(change.document, {
          data: change.answer({ stack: 4 + at, batch: 2 + at }),
          maxUsageCount: 1,
        }),
      );
      const client = serverAnswers(...answers);
      [first, next].forEach(({ document, input, inputs }, place) =>
        queueWrite(
          client,
          { id: `${EDIT}-${place}`, place },
          document,
          input,
          inputs,
        ),
      );

      await drain();

      const sent = answers.map(({ fired }) => fired);
      expect(sent[0]).toHaveLength(1);
      expect(sent[1]).toEqual([
        expect.objectContaining({
          input: expect.objectContaining({ version: next.landsAt }),
        }),
      ]);
    },
  );

  it('is still met by a list’s rename behind a line taken off it, as only the counts are its own', async () => {
    const LIST = 'list-1';
    landLists([{ ...homeShoppingList(LIST, 'Groceries'), version: 3 }]);
    const removed = recordMock(RemoveItemFromShoppingListDocument, {
      data: {
        removeItemFromShoppingList: {
          __typename: 'RemoveItemFromShoppingListPayload',
          shoppingListItem: { __typename: 'ShoppingListItem', id: 'milk' },
          // Another member renamed it since.
          shoppingList: {
            __typename: 'ShoppingList',
            id: LIST,
            version: 4,
            name: 'Party',
          },
        },
      },
      maxUsageCount: 1,
    });
    const renamed = recordMock(UpdateShoppingListDocument, {
      data: {
        updateShoppingList: {
          __typename: 'ConflictError',
          code: ErrorCode.VersionConflict,
          message: 'stale',
        },
      },
      maxUsageCount: 1,
    });
    const row = recordMock(ShoppingListForConflictDocument, {
      data: { shoppingList: { id: LIST, version: 4, name: 'Party' } },
      maxUsageCount: 1,
    });
    const client = serverAnswers(removed, renamed, row);
    queueWrite(
      client,
      { id: `${EDIT}-line` },
      RemoveItemFromShoppingListDocument,
      { id: 'milk' },
      { listId: LIST },
    );
    queueWrite(
      client,
      { id: EDIT, place: 1 },
      UpdateShoppingListDocument,
      { id: LIST, version: 3, name: 'Weekly shop' },
      {
        entity: { __typename: 'ShoppingList', id: LIST },
        fields: { name: 'Weekly shop' },
        baseline: { name: 'Groceries' },
      },
    );

    await drain();

    expect(removed.fired).toHaveLength(1);
    expect(renamed.fired).toEqual([
      { input: { id: LIST, version: 3, name: 'Weekly shop' } },
    ]);
    expect(queueStore.getRefused().map(({ id }) => id)).toEqual([EDIT]);
  });

  it('settles a lost reply without sending or reporting anything more', async () => {
    const first = stale();
    const row = serverRow({ version: 4, storageNotes: 'my notes' });
    const client = serverAnswers(first, row);
    queueEdit(client, EDIT);

    await drain();

    expect(first.fired).toHaveLength(1);
    expect(toastError).not.toHaveBeenCalled();
    expect(queueStore.getMutation(EDIT)).toBeNull();
    expect(queueStore.getRefused()).toEqual([]);
    expect(shownRow()).toMatchObject({
      version: 4,
      storageNotes: 'my notes',
    });
  });

  it('treats both sides choosing the same value as landed, and moves later writes on', async () => {
    const first = stale();
    const row = serverRow({ version: 4, storageNotes: 'my notes' });
    const later = accepted(5, { storageNotes: 'later notes' });
    const client = serverAnswers(first, row, later);
    queueEdit(client, EDIT);
    queueEdit(client, `${EDIT}-later`, { storageNotes: 'later notes' });

    await drain();

    expect(toastError).not.toHaveBeenCalled();
    expect(later.fired).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({ version: 4 }),
      }),
    ]);
  });

  it.each<{
    what: string;
    theirs: Record<string, unknown>;
    edit?: Parameters<typeof queueEdit>[2];
    dated?: Parameters<typeof queueEdit>[3];
    shown: Record<string, unknown>;
  }>([
    {
      what: 'field',
      theirs: { storageNotes: 'their notes' },
      shown: { storageNotes: 'their notes' },
    },
    {
      what: 'package’s date',
      theirs: {
        expiresOn: '2027-01-15',
        ...packagesOn({ 'batch-1': '2027-01-15' }),
      },
      edit: { expiresOn: '2027-01-20' },
      dated: { expiresOnBatchIds: ['batch-1'] },
      shown: { expiresOn: '2027-01-15' },
    },
  ])(
    'keeps the change for the person when both changed the same $what',
    async ({ theirs, edit, dated, shown }) => {
      const onOpen = jest.fn();
      setChangesNotSavedOpener(onOpen);
      const first = stale();
      const row = serverRow({ version: 4, ...theirs });
      const client = serverAnswers(first, row);
      queueEdit(client, EDIT, edit, dated);

      await drain();

      expect(first.fired).toHaveLength(1);
      expect(queueStore.getRefused().map(({ id }) => id)).toEqual([EDIT]);
      expect(shownRow()).toMatchObject(shown);
      const [[, options]] = toastError.mock.calls as [
        [string, { action: { onPress(): void } }],
      ];
      options.action.onPress();
      expect(onOpen).toHaveBeenCalledTimes(1);
    },
  );

  it('leaves the write queued and on screen when the row cannot be read', async () => {
    const first = stale();
    const row = recordMock(PantryItemForConflictDocument, {
      error: new Error('no route to host'),
      maxUsageCount: 1,
    });
    const client = serverAnswers(first, row);
    queueEdit(client, EDIT);

    await drain();

    expect(queueStore.getMutation(EDIT)?.status).toBe(QueueStatus.PENDING);
    expect(queueStore.getRefused()).toEqual([]);
    expect(toastError).not.toHaveBeenCalled();
    expect(shownRow()).toMatchObject({ storageNotes: 'my notes' });
  });

  it('keeps an entry from an older build, which saved no baseline, unless it landed', async () => {
    const first = stale();
    const row = serverRow({ version: 4, itemName: 'Oat milk' });
    const client = serverAnswers(first, row);
    queueEdit(client, EDIT);
    const entry = queueStore.getMutation(EDIT);
    if (!entry?.pendingWrite) throw new Error('not queued');
    queueStore.updateMutation(EDIT, {
      pendingWrite: {
        ...entry.pendingWrite,
        inputs: { fields: { storageNotes: 'my notes' } },
      },
    });

    await drain();

    expect(queueStore.getRefused().map(({ id }) => id)).toEqual([EDIT]);
  });

  it('stops resending a row that keeps moving, and keeps the change', async () => {
    const client = serverAnswers(
      stale(),
      serverRow({ version: 4 }),
      stale(),
      serverRow({ version: 5 }),
      stale(),
    );
    queueEdit(client, EDIT);

    await drain();

    expect(queueStore.getRefused().map(({ id }) => id)).toEqual([EDIT]);
  });
});

describe('a refused change others wait for', () => {
  const NEW_LIST = 'list-new';
  const refused = () =>
    recordMock(CreateShoppingListDocument, {
      data: {
        createShoppingList: {
          __typename: 'ValidationError',
          code: ErrorCode.ValidationFailed,
          message: 'refused',
        },
      },
      maxUsageCount: 1,
    });

  const renamed = () =>
    recordMock(UpdateShoppingListDocument, {
      data: {
        updateShoppingList: {
          __typename: 'UpdateShoppingListPayload',
          shoppingList: {
            __typename: 'ShoppingList',
            id: NEW_LIST,
            version: 2,
            name: 'Weekly shop',
          },
        },
      },
      maxUsageCount: 1,
    });

  /** Queues a change of a list as the device makes it, `place` in turn. */
  const queueListWrite = (
    client: ApolloClient,
    entry: { id: string; place: number },
    document: DocumentNode,
    input: Record<string, unknown>,
    inputs: LocalInputs,
  ) =>
    queueWrite(
      client,
      entry,
      document,
      { shoppingListId: 'list-1', ...input },
      inputs,
    );

  const landHomePantry = () => {
    landLists([homeShoppingList('list-1', 'Groceries')]);
    landListSeed({
      __typename: 'Pantry',
      id: 'pantry-1',
      homeId: 'h1',
      isDefault: true,
    });
  };

  const queueAddThenEdit = () => {
    queueStore.addMutation(
      makeQueuedMutation({
        id: ADD,
        createdAt: Date.now(),
        ...queuedMutationFor(CreateShoppingListDocument),
        variables: { input: { id: NEW_LIST, name: 'Weekly' } },
      }),
    );
    queueStore.addMutation(
      makeQueuedMutation({
        id: EDIT_OF_ADD,
        createdAt: Date.now() + 1,
        ...queuedMutationFor(UpdateShoppingListDocument),
        variables: { input: { id: NEW_LIST, version: 1, name: 'Weekly shop' } },
      }),
    );
  };

  it('takes the writes on its row with it, unsent and listed once', async () => {
    const create = refused();
    const edit = renamed();
    serverAnswers(create, edit);
    queueAddThenEdit();

    await drain();

    expect(create.fired).toHaveLength(1);
    expect(edit.fired).toEqual([]);
    expect(queueStore.getRefused().map(({ id }) => id)).toEqual([ADD]);
    expect(queueStore.getRefusedCount()).toBe(2);
    expect(toastError).toHaveBeenCalledTimes(1);
  });

  it('sends them again in order on a retry', async () => {
    const edit = renamed();
    const create = recordMock(CreateShoppingListDocument, {
      data: {
        createShoppingList: {
          __typename: 'CreateShoppingListPayload',
          shoppingList: {
            __typename: 'ShoppingList',
            id: NEW_LIST,
            version: 1,
            name: 'Weekly',
          },
        },
      },
      maxUsageCount: 1,
    });
    serverAnswers(refused(), create, edit);
    queueAddThenEdit();
    await drain();

    await retryRefusedChange(ADD);

    expect(edit.fired).toHaveLength(1);
    expect(create.fired).toHaveLength(1);
    expect(queueStore.getRefusedCount()).toBe(0);
  });

  it('discards them together', async () => {
    serverAnswers(refused());
    queueAddThenEdit();
    await drain();

    discardRefusedChange(ADD);

    expect(queueStore.getRefusedCount()).toBe(0);
    expect(queueStore.getMutation(EDIT_OF_ADD)).toBeNull();
  });

  it('keeps back only the lines of a batch it holds, each settled with its own', async () => {
    const LINES = ['milk', 'eggs', 'rice'];
    const correction = (line: string, didSucceed: boolean) =>
      recordMock(CorrectPurchasedItemsStoreDocument, {
        data: {
          correctPurchasedItemsStore: {
            __typename: 'CorrectPurchasedItemsStorePayload',
            results: [
              {
                shoppingListItemId: line,
                didSucceed,
                failure: didSucceed
                  ? null
                  : { code: ErrorCode.ValidationFailed },
              },
            ],
          },
        },
        maxUsageCount: 1,
      });
    const moved = (line: string) =>
      recordMock(MovePurchasedItemsToPantryDocument, {
        data: {
          movePurchasedItemsToPantry: {
            __typename: 'MovePurchasedItemsToPantryPayload',
            results: [
              {
                shoppingListItemId: line,
                didSucceed: true,
                failure: null,
                pantryItem: { id: `stack-${line}`, pantryId: 'pantry-1' },
                shoppingListItem: {
                  id: line,
                  shoppingList: { id: 'list-1' },
                  purchaseInfo: { isPurchased: true, movedToPantryAt: NOW },
                },
              },
            ],
          },
        },
        maxUsageCount: 1,
      });
    const moves = [moved('rice'), moved('milk')];
    const client = serverAnswers(
      correction('milk', false),
      correction('eggs', false),
      correction('milk', true),
      ...moves,
    );
    landHomePantry();
    landLines(
      'list-1',
      LINES.map(id => listLine(id, id, { bought: true, quantity: 1 })),
    );
    LINES.forEach(id => landPurchaseRecord(id));
    ['milk', 'eggs'].forEach((line, place) =>
      queueListWrite(
        client,
        { id: `${ADD}-${line}`, place },
        CorrectPurchasedItemsStoreDocument,
        { ids: [line], storeId: 'store-1' },
        { store: { __typename: 'Store', id: 'store-1', name: 'Corner shop' } },
      ),
    );
    queueListWrite(
      client,
      { id: `${ADD}-move`, place: 2 },
      MovePurchasedItemsToPantryDocument,
      {
        today: '2026-12-01',
        shouldRemoveFromList: false,
        lines: LINES.map(line => ({
          shoppingListItemId: line,
          pantryItemId: `stack-${line}`,
        })),
      },
      { now: NOW },
    );
    /** What each move sent, in turn. */
    const sent = () => moves.map(({ fired }) => fired);
    const only = (line: string) => [
      {
        input: expect.objectContaining({
          lines: [{ shoppingListItemId: line, pantryItemId: `stack-${line}` }],
        }),
      },
    ];
    const inPantry = () => LINES.filter(id => heldStack(`stack-${id}`));

    await drain();

    expect(sent()).toEqual([only('rice'), []]);
    expect(inPantry()).toEqual(['rice']);
    expect(heldLine('milk')?.purchaseInfo.movedToPantryAt).toBeNull();
    expect(queueStore.getRefused().map(({ id }) => id)).toEqual([
      `${ADD}-milk`,
      `${ADD}-eggs`,
    ]);
    expect(queueStore.getFollowerCount(`${ADD}-milk`)).toBe(1);

    await retryRefusedChange(`${ADD}-milk`);

    expect(sent()).toEqual([only('rice'), only('milk')]);
    expect(inPantry()).toEqual(['milk', 'rice']);

    discardRefusedChange(`${ADD}-eggs`);
    await drain();

    expect(sent()).toEqual([only('rice'), only('milk')]);
    expect(queueStore.getPendingCount()).toBe(0);
    expect(queueStore.getRefusedCount()).toBe(0);
  });

  it('leaves a food avoided when the list it moves to refuses it, and moves it on a retry', async () => {
    const MOVED = 'restriction-mushrooms';
    const LISTED = 'user:user-1:mushrooms';
    const food: DislikedFoodFields['food'] = {
      __typename: 'Item',
      id: 'mushrooms',
      name: 'Mushrooms',
      displayNames: [],
      version: 1,
    };
    const refusal = recordMock(UpdateFoodDislikeDocument, {
      data: {
        updateFoodDislike: {
          __typename: 'ValidationError',
          code: ErrorCode.ValidationFailed,
          message: 'refused',
        },
      },
      maxUsageCount: 1,
    });
    const taken = recordMock(UpdateFoodDislikeDocument, {
      data: {
        updateFoodDislike: {
          __typename: 'UpdateFoodDislikePayload',
          itemId: food.id,
          isDisliked: true,
        },
      },
      maxUsageCount: 1,
    });
    const removal = recordMock(RemoveDietaryRestrictionDocument, {
      data: {
        removeRestriction: {
          __typename: 'RemoveRestrictionPayload',
          dietaryRestriction: { id: MOVED },
        },
      },
      maxUsageCount: 1,
    });
    const client = serverAnswers(refusal, taken, removal);
    landListRows([
      {
        table: DIETARY_RESTRICTION_TABLE.name,
        row: {
          id: MOVED,
          createdAt: NOW,
          diet: null,
          healthGoal: null,
          intolerance: null,
          religiousDiet: null,
          item: food,
          severity: RestrictionSeverity.Preference,
          notes: null,
        },
      },
    ]);
    queueWrite(
      client,
      { id: ADD, place: 0 },
      UpdateFoodDislikeDocument,
      { itemId: food.id, isDisliked: true },
      {
        userId: USER.id,
        row: { id: LISTED, itemId: food.id, food, createdAt: NOW },
        fields: { itemName: food.name },
      },
    );
    queueWrite(
      client,
      { id: `${ADD}-remove`, place: 1 },
      RemoveDietaryRestrictionDocument,
      { id: MOVED },
      { movedFoodId: food.id },
    );
    /** The lists that show the food. */
    const shownOn = () => ({
      avoided: !!heldRow(DIETARY_RESTRICTION_TABLE, MOVED),
      disliked: !!heldRow(DISLIKED_FOOD_TABLE, LISTED),
    });
    expect(shownOn()).toEqual({ avoided: false, disliked: true });

    await drain();

    expect(shownOn()).toEqual({ avoided: true, disliked: false });
    expect(removal.fired).toEqual([]);
    expect(queueStore.getRefused().map(({ id }) => id)).toEqual([ADD]);

    await retryRefusedChange(ADD);

    expect(removal.fired).toEqual([{ input: { id: MOVED } }]);
    expect(shownOn()).toEqual({ avoided: false, disliked: true });
    expect(queueStore.getRefusedCount()).toBe(0);
  });

  it('sends the rest of a removal that names its line, and a receipt whole', async () => {
    const BOUGHT = ['milk', 'bread'];
    const added = recordMock(AddItemToShoppingListDocument, {
      data: {
        addItemsToShoppingList: {
          __typename: 'AddItemsToShoppingListPayload',
          results: [
            {
              index: 0,
              didSucceed: false,
              item: null,
              failure: { code: ErrorCode.ValidationFailed },
            },
            {
              index: 1,
              didSucceed: true,
              failure: null,
              item: { id: 'oats', shoppingList: { id: 'list-1' } },
            },
          ],
        },
      },
      maxUsageCount: 1,
    });
    const removed = recordMock(BulkRemoveItemsFromShoppingListDocument, {
      data: {
        bulkRemoveItemsFromShoppingList: {
          __typename: 'BulkRemoveItemsFromShoppingListPayload',
          shoppingListItems: [{ id: 'soap' }],
          shoppingList: { id: 'list-1' },
        },
      },
      maxUsageCount: 1,
    });
    const checkedIn = recordMock(CreateReceiptCheckInDocument, {
      data: {
        createReceiptCheckIn: {
          __typename: 'CreateReceiptCheckInPayload',
          results: BOUGHT.map((line, index) => ({
            index,
            didSucceed: line !== 'milk',
            failure:
              line === 'milk' ? { code: ErrorCode.ValidationFailed } : null,
            item: null,
            shoppingListItem: null,
            pantryItem:
              line === 'milk'
                ? null
                : { id: `stack-${line}`, pantryId: 'pantry-1' },
          })),
        },
      },
      maxUsageCount: 1,
    });
    const client = serverAnswers(added, removed, checkedIn);
    landHomePantry();
    landLines('list-1', [listLine('soap', 'soap')]);
    queueListWrite(
      client,
      { id: ADD, place: 0 },
      AddItemToShoppingListDocument,
      { items: ['milk', 'oats'].map(id => ({ id, itemName: id })) },
      {
        listId: 'list-1',
        rows: ['milk', 'oats'].map(id => ({ id, itemName: id })),
      },
    );
    queueListWrite(
      client,
      { id: `${ADD}-remove`, place: 1 },
      BulkRemoveItemsFromShoppingListDocument,
      { ids: ['soap', 'milk'] },
      { listId: 'list-1' },
    );
    seedDraft();
    const receipt = () => useReceiptDraftStore.getState();
    receipt().ensureCheckInIds([0, 1]);
    receipt().markAdded([0, 1]);
    receipt().setCheckInState('queued');
    const checkIn = receipt().draft?.checkIn;
    queueListWrite(
      client,
      { id: `${ADD}-receipt`, place: 2 },
      CreateReceiptCheckInDocument,
      {
        id: checkIn?.ids[0],
        pantryId: 'pantry-1',
        lines: BOUGHT.map((line, index) => ({
          purchaseId: checkIn?.lines[index]?.purchaseId,
          pantryItemId: `stack-${line}`,
          shoppingListItemId: line,
        })),
      },
      {
        pantryId: 'pantry-1',
        listId: 'list-1',
        now: '2026-12-01T12:00:00.000Z',
        lines: BOUGHT.map(line => ({
          stack: {
            id: `stack-${line}`,
            row: { pantryId: 'pantry-1', itemName: line, quantity: 1 },
          },
        })),
      },
    );

    await drain();

    expect(added.fired).toHaveLength(1);
    expect(removed.fired).toEqual([
      { input: { shoppingListId: 'list-1', ids: ['soap'] } },
    ]);
    expect(['soap', 'oats'].filter(heldLine)).toEqual(['oats']);
    expect(checkedIn.fired).toEqual([
      {
        input: expect.objectContaining({
          lines: BOUGHT.map(line =>
            expect.objectContaining({ pantryItemId: `stack-${line}` }),
          ),
        }),
      },
    ]);
    expect(BOUGHT.filter(line => heldStack(`stack-${line}`))).toEqual([
      'bread',
    ]);
    expect(receipt().draft).toMatchObject({
      added: [1],
      checkIn: { state: 'idle' },
    });
  });
});

describe('a delete meant only for an empty list', () => {
  const LIST = 'list-1';

  it.each([
    [
      'puts the list back unsaid where it has a line',
      ErrorCode.Conflict,
      false,
    ],
    [
      'is kept for the person when refused otherwise',
      ErrorCode.Forbidden,
      true,
    ],
  ])('%s', async (_outcome, code, isKept) => {
    landLists([homeShoppingList(LIST, 'Groceries')]);
    const refused = recordMock(DeleteShoppingListDocument, {
      data: {
        deleteShoppingList: {
          __typename: isKept ? 'ForbiddenError' : 'ConflictError',
          code,
          message: 'refused',
        },
      },
      maxUsageCount: 1,
    });
    queueWrite(
      serverAnswers(refused),
      { id: EDIT },
      DeleteShoppingListDocument,
      { id: LIST, onlyIfEmpty: true },
      {},
    );
    expect(heldRow(SHOPPING_LIST_TABLE, LIST)).toBeNull();

    await drain();

    expect(refused.fired).toHaveLength(1);
    expect(heldRow(SHOPPING_LIST_TABLE, LIST)?.name).toBe('Groceries');
    expect(toastError).toHaveBeenCalledTimes(isKept ? 1 : 0);
    expect(queueStore.getRefused().map(({ id }) => id)).toEqual(
      isKept ? [EDIT] : [],
    );
    expect(queueStore.getPendingMutationsForUser('user-1')).toEqual([]);
  });
});

describe('a write past the age limit', () => {
  it('moves to the list rather than being deleted', async () => {
    const client = serverAnswers();
    queueEdit(client, EDIT);
    queueStore.updateMutation(EDIT, {
      createdAt: Date.now() - 91 * 24 * 60 * 60 * 1000,
    });

    await drain();

    expect(queueStore.getRefused().map(({ id }) => id)).toEqual([EDIT]);
    expect(shownRow()).toMatchObject({ storageNotes: 'top shelf' });
  });

  it('sends nothing when retried, as the server no longer knows its key', async () => {
    const never = accepted(6, {});
    const client = serverAnswers(never);
    queueEdit(client, EDIT);
    queueStore.updateMutation(EDIT, {
      createdAt: Date.now() - 91 * 24 * 60 * 60 * 1000,
    });
    await drain();

    await retryRefusedChange(EDIT);

    expect(never.fired).toEqual([]);
    expect(queueStore.getRefused().map(({ id }) => id)).toEqual([EDIT]);
  });
});

describe('a write the queue has no room for', () => {
  it('is kept for the person, who is told plainly why', () => {
    const client = serverAnswers();
    const { id } = pendingWritesOf(client.cache).begin(
      UpdatePantryItemDocument,
      { input: { id: ITEM_ID, version: 3, storageNotes: 'my notes' } },
      {
        entity: { __typename: 'PantryItem', id: ITEM_ID },
        fields: { storageNotes: 'my notes' },
      },
    );

    queueManager.withdrawUnqueueableWrite(
      makeQueuedMutation({
        id: 'no room',
        ...queuedMutationFor(UpdatePantryItemDocument),
        pendingWrite: { id, inputs: {} },
      }),
      {
        type: 'unknown',
        message: 'full',
        code: QUEUE_FULL_CODE,
        timestamp: 0,
        retryable: false,
      },
    );

    expect(queueStore.getRefused().map(entry => entry.id)).toEqual(['no room']);
    expect(toastError).toHaveBeenCalledWith(
      t('errors.queueFull'),
      expect.anything(),
    );
    expect(shownRow()).toMatchObject({ storageNotes: 'top shelf' });
  });
});

describe('a write that always crashes', () => {
  it('moves to the list once the server has answered others past it', async () => {
    const HOUR = 60 * 60 * 1000;
    const crash = recordMock(UpdatePantryItemDocument, {
      error: new CombinedGraphQLErrors({
        data: null,
        errors: [
          {
            message: 'Internal server error',
            extensions: { code: TopLevelErrorCode.InternalServerError },
          },
        ],
      }),
    });
    const client = serverAnswers(crash);
    queueEdit(client, EDIT);
    const entry = queueStore.getMutation(EDIT);
    if (!entry) throw new Error('not queued');
    queueStore.updateMutation(EDIT, {
      retryCount: entry.maxRetries,
      faults: { count: 5, firstAt: 1, lastAt: 1 + HOUR },
    });
    noteCleanAnswer();

    await queueManager['processMutation']({
      ...entry,
      retryCount: entry.maxRetries,
      faults: { count: 5, firstAt: 1, lastAt: 1 + HOUR },
    });

    expect(queueStore.getRefused().map(({ id }) => id)).toEqual([EDIT]);
  });
});

describe('a kept change', () => {
  const refuse = async (...more: RecordedMock[]) => {
    const client = serverAnswers(
      stale(),
      serverRow({ version: 4, storageNotes: 'their notes' }),
      ...more,
    );
    queueEdit(client, EDIT);
    await drain();
  };

  it('shows again at once on a retry, and goes out at the row’s version', async () => {
    const again = stale();
    const row = serverRow({ version: 5, storageNotes: 'their notes' });
    const last = accepted(6, { storageNotes: 'my notes' });
    await refuse(again, row, last);

    const retried = retryRefusedChange(EDIT);

    expect(shownRow()).toMatchObject({ storageNotes: 'my notes' });
    expect(queueStore.getRefused()).toEqual([]);

    await retried;

    expect(last.fired).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({ version: 5 }),
      }),
    ]);
    expect(queueStore.getRefused()).toEqual([]);
  });

  it('goes out on a retry at the version the device holds by then, where nothing compares the two', async () => {
    const HOME = 'home-1';
    const answer = (payload: MockDataFor<typeof UpdateHomeDocument>) =>
      recordMock(UpdateHomeDocument, { data: payload, maxUsageCount: 1 });
    const refusal = answer({
      updateHome: {
        __typename: 'ConflictError',
        code: ErrorCode.VersionConflict,
        message: 'stale',
      },
    });
    const last = answer({
      updateHome: {
        __typename: 'UpdateHomePayload',
        home: { id: HOME, version: 6, name: 'Our house' },
      },
    });
    const client = serverAnswers(refusal, last);
    const holdHomeAt = (version: number, name: string) =>
      landListSeed([{ __typename: 'Home', id: HOME, version, name }]);
    holdHomeAt(3, 'Home');
    queueWrite(
      client,
      { id: EDIT },
      UpdateHomeDocument,
      { id: HOME, version: 3, name: 'Our house' },
      {
        entity: { __typename: 'Home', id: HOME },
        fields: { name: 'Our house' },
      },
    );
    await drain();
    expect(queueStore.getRefused().map(({ id }) => id)).toEqual([EDIT]);
    // The feed brings the other member's rename.
    holdHomeAt(5, 'The flat');

    await retryRefusedChange(EDIT);

    expect(last.fired).toEqual([
      { input: { id: HOME, version: 5, name: 'Our house' } },
    ]);
    expect(queueStore.getRefused()).toEqual([]);
  });

  it('goes out on a retry for the line of a removal kept alone, at the version the device holds by then', async () => {
    const answer = (...lines: { id: string; isGone: boolean }[]) =>
      recordMock(BulkRemoveItemsFromShoppingListDocument, {
        data: {
          bulkRemoveItemsFromShoppingList: {
            __typename: 'BulkRemoveItemsFromShoppingListPayload',
            results: lines.map(({ id, isGone }) => ({
              shoppingListItemId: id,
              didSucceed: isGone,
              failure: isGone ? null : { code: ErrorCode.VersionConflict },
            })),
            shoppingList: { id: 'list-1' },
          },
        },
        maxUsageCount: 1,
      });
    const last = answer({ id: 'milk', isGone: true });
    const client = serverAnswers(
      answer({ id: 'soap', isGone: true }, { id: 'milk', isGone: false }),
      last,
    );
    landLines('list-1', [listLine('soap', 'soap'), listLine('milk', 'milk')]);
    queueWrite(
      client,
      { id: EDIT },
      BulkRemoveItemsFromShoppingListDocument,
      {
        shoppingListId: 'list-1',
        ids: ['soap', 'milk'],
        versions: ['soap', 'milk'].map(id => ({ id, version: 1 })),
      },
      { listId: 'list-1' },
    );
    await drain();
    const [kept, ...others] = queueStore.getRefused();
    expect(others).toEqual([]);
    // The feed brings what another member changed of it.
    landLines('list-1', [{ ...listLine('milk', 'milk'), version: 4 }]);

    await retryRefusedChange(kept!.id);

    expect(last.fired).toEqual([
      {
        input: {
          shoppingListId: 'list-1',
          ids: ['milk'],
          versions: [{ id: 'milk', version: 4 }],
        },
      },
    ]);
    expect(queueStore.getRefused()).toEqual([]);
  });

  it('sends nothing once discarded', async () => {
    const never = accepted(6, {});
    await refuse(never);

    discardRefusedChange(EDIT);
    await drain();

    expect(never.fired).toEqual([]);
    expect(queueStore.getRefused()).toEqual([]);
    expect(queueStore.getMutation(EDIT)).toBeNull();
    expect(shownRow()).toMatchObject({ storageNotes: 'their notes' });
  });

  it('says the row is gone when a retry finds it deleted', async () => {
    await refuse(notFound());

    await retryRefusedChange(EDIT);

    expect(namesNoRow(queueStore.getRefused()[0]?.lastError)).toBe(true);
  });
});
