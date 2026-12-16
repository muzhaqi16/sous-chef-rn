import { ApolloClient } from '@apollo/client';
import { MockLink } from '@apollo/client/testing';
import { makeCache } from '#apollo/cache';
import { APOLLO_DEFAULT_OPTIONS } from '#apollo/defaultOptions';
import { pendingWritesOf } from '#apollo/pendingWrites/pendingWrites';
import { registerQueueFailureHandler } from '#apollo/offlineQueue/queueFailureHandler';
import { queueManager } from '#apollo/offlineQueue/queueManager';
import { queueStore } from '#apollo/offlineQueue/queueStore';
import { RECIPE_INGREDIENTS_PAGE_SIZE } from '#domain/recipeIngredientsPaging';
import { heldRecipe } from '#entities/recipe/heldRecipes';
import { UpdateRecipeDocument } from '#features/recipes/graphql/recipe.generated';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { toastService } from '#services/toastService';
import { storage } from '#store/deviceStorage';
import { useStore } from '#store';
import {
  completeMockedResponse,
  recordMock,
  type RecordedMock,
} from '#/test-utils/apolloMockProvider';
import { landRecipes, recipeRow } from '#/test-utils/fixtures/recipeFixtures';
import {
  attachReplicaForSeeds,
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import {
  makeQueuedMutation,
  queuedMutationFor,
} from '#/test-utils/queuedMutation';
import { RecipeForConflictDocument } from '../recipeConflict.generated';

/**
 * A recipe edit made offline against a version the server has moved past
 * settles from the recipe's row as the server holds it, on a real client,
 * queue and replica. Only the server is scripted.
 */

let mockClient: ApolloClient | null = null;
jest.mock('#apollo/clientRegistry', () => ({
  getApolloClient: () => mockClient,
  requireApolloClient: () => mockClient,
  registerApolloClient: jest.fn(),
  clearApolloClient: jest.fn(),
}));

const RECIPE_ID = 'recipe-1';
const HELD = recipeRow({
  id: RECIPE_ID,
  version: 3,
  name: 'Soup',
  notes: 'old notes',
});

const stale = () =>
  recordMock(UpdateRecipeDocument, {
    data: {
      updateRecipe: {
        __typename: 'ConflictError',
        code: ErrorCode.VersionConflict,
        message: 'stale',
      },
    },
    maxUsageCount: 1,
  });

const accepted = (version: number, fields: Record<string, unknown>) =>
  recordMock(UpdateRecipeDocument, {
    data: {
      updateRecipe: {
        __typename: 'UpdateRecipePayload',
        recipe: {
          id: RECIPE_ID,
          name: HELD.name,
          notes: HELD.notes,
          ...fields,
          version,
        },
      },
    },
    maxUsageCount: 1,
  });

const serverRow = (fields: Record<string, unknown>) =>
  recordMock(RecipeForConflictDocument, {
    data: {
      recipe: {
        id: RECIPE_ID,
        name: HELD.name,
        notes: HELD.notes,
        status: HELD.status,
        ...fields,
      },
    },
    maxUsageCount: 1,
  });

/** The server, answering in this order. */
function serverAnswers(...answers: RecordedMock[]): ApolloClient {
  const cache = makeCache();
  attachReplicaForSeeds(cache);
  landRecipes([HELD]);
  const client = new ApolloClient({
    cache,
    dataMasking: true,
    defaultOptions: APOLLO_DEFAULT_OPTIONS,
    link: new MockLink(answers.map(({ mock }) => completeMockedResponse(mock))),
  });
  mockClient = client;
  return client;
}

/** An edit made offline at version 3 and queued: the notes, unless stated. */
function queueEdit(
  client: ApolloClient,
  id: string,
  edit: { name?: string; notes?: string } = { notes: 'my notes' },
): void {
  const recipe = { id: RECIPE_ID, version: 3, ...edit };
  const variables = {
    input: recipe,
    ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE,
  };
  const writes = pendingWritesOf(client.cache);
  const write = writes.begin(UpdateRecipeDocument, variables, { recipe });
  writes.markQueued(write.id);
  queueStore.addMutation(
    makeQueuedMutation({
      id,
      ...queuedMutationFor(UpdateRecipeDocument),
      variables,
      pendingWrite: { id: write.id, inputs: write.inputs },
    }),
  );
}

const drain = () => queueManager.processQueue();

let toastError: jest.SpyInstance;
// A sent entry leaves the queue on a timer, which must find nothing of a later test's.
let entries = 0;
let EDIT = '';

beforeEach(() => {
  entries += 1;
  EDIT = `recipe-edit-${entries}`;
  openReplicaForSeeds();
  storage.clearAll();
  queueStore.invalidateCache();
  queueStore.setCurrentUserId('user-1');
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'test@souschef.dev',
      isEmailVerified: true,
      isOnboarded: true,
    },
    accessToken: 'token',
    isOnline: true,
    apiReachable: true,
  });
  registerQueueFailureHandler();
  toastError = jest.spyOn(toastService, 'error').mockImplementation();
});

afterEach(async () => {
  storage.clearAll();
  queueStore.invalidateCache();
  await queueManager.whenIdle();
  dropReplicaForSeeds();
  jest.restoreAllMocks();
});

describe('a stale recipe edit', () => {
  it('is sent again at the server version when another change touched other fields', async () => {
    const first = stale();
    const second = accepted(5, { name: 'Leek soup', notes: 'my notes' });
    const client = serverAnswers(
      first,
      serverRow({ version: 4, name: 'Leek soup' }),
      second,
    );
    queueEdit(client, EDIT);

    await drain();

    expect(second.fired).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({ version: 4, notes: 'my notes' }),
      }),
    ]);
    expect(toastError).not.toHaveBeenCalled();
    expect(queueStore.getRefused()).toEqual([]);
    expect(heldRecipe(RECIPE_ID)).toMatchObject({
      version: 5,
      name: 'Leek soup',
      notes: 'my notes',
    });
  });

  it('settles as landed when the server already holds it', async () => {
    const first = stale();
    const client = serverAnswers(
      first,
      serverRow({ version: 4, notes: 'my notes' }),
    );
    queueEdit(client, EDIT);

    await drain();

    expect(first.fired).toHaveLength(1);
    expect(toastError).not.toHaveBeenCalled();
    expect(queueStore.getMutation(EDIT)).toBeNull();
    expect(heldRecipe(RECIPE_ID)).toMatchObject({
      version: 4,
      notes: 'my notes',
    });
  });

  it('is kept for the person when both changed the same field, the row showing the server', async () => {
    const client = serverAnswers(
      stale(),
      serverRow({ version: 4, notes: 'their notes' }),
    );
    queueEdit(client, EDIT);

    await drain();

    expect(queueStore.getRefused().map(({ id }) => id)).toEqual([EDIT]);
    expect(heldRecipe(RECIPE_ID)).toMatchObject({ notes: 'their notes' });
  });

  it('is kept for the person when the device took a change after the form read the recipe', async () => {
    const resent = accepted(5, { name: 'Soup', notes: 'my notes' });
    const client = serverAnswers(
      stale(),
      serverRow({ version: 4, name: 'Leek soup' }),
      resent,
    );
    landRecipes([{ ...HELD, version: 4, name: 'Leek soup' }]);
    // The form read version 3 and sends all of it: the name it showed, and the new notes.
    queueEdit(client, EDIT, { name: 'Soup', notes: 'my notes' });

    await drain();

    expect(resent.fired).toEqual([]);
    expect(queueStore.getRefused().map(({ id }) => id)).toEqual([EDIT]);
    expect(heldRecipe(RECIPE_ID)).toMatchObject({
      version: 4,
      name: 'Leek soup',
    });
  });
});
