import { ApolloClient } from '@apollo/client';
import { MockLink } from '@apollo/client/testing';
import { makeCache } from '#apollo/cache';
import { APOLLO_DEFAULT_OPTIONS } from '#apollo/defaultOptions';
import { pendingWritesOf } from '#apollo/pendingWrites/pendingWrites';
import { openSeen, see } from '#apollo/pendingWrites/seen';
import { registerQueueFailureHandler } from '#apollo/offlineQueue/queueFailureHandler';
import { queueManager } from '#apollo/offlineQueue/queueManager';
import { queueStore } from '#apollo/offlineQueue/queueStore';
import { RECIPE_INGREDIENTS_PAGE_SIZE } from '#domain/recipeIngredientsPaging';
import { heldRecipe } from '#entities/recipe/heldRecipes';
import { UpdateRecipeDocument } from '#features/recipes/graphql/recipe.generated';
import { RecipeForConflictDocument } from '#features/recipes/offline/recipeConflict.generated';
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

/**
 * A write judged from what the person saw is sent at the version they looked
 * at and, stale, compared with the record as they saw it, even after the feed
 * moved the row under it: on a real client, queue and replica, the server
 * scripted.
 */

let mockClient: ApolloClient | null = null;
jest.mock('#apollo/clientRegistry', () => ({
  getApolloClient: () => mockClient,
  requireApolloClient: () => mockClient,
  registerApolloClient: jest.fn(),
  clearApolloClient: jest.fn(),
}));

const RECIPE_ID = 'recipe-1';
const LOOKED_AT = recipeRow({
  id: RECIPE_ID,
  version: 3,
  name: 'Soup',
  notes: 'old notes',
});
/** Another member's rename, which the feed lands before the person saves. */
const RENAMED = { ...LOOKED_AT, version: 4, name: 'Leek soup' };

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

const accepted = (fields: Record<string, unknown>) =>
  recordMock(UpdateRecipeDocument, {
    data: {
      updateRecipe: {
        __typename: 'UpdateRecipePayload',
        recipe: {
          id: RECIPE_ID,
          name: RENAMED.name,
          notes: RENAMED.notes,
          ...fields,
          version: 5,
        },
      },
    },
    maxUsageCount: 1,
  });

/** The recipe as the server holds it: renamed by the other member. */
const serverRow = () =>
  recordMock(RecipeForConflictDocument, {
    data: {
      recipe: {
        id: RECIPE_ID,
        name: RENAMED.name,
        notes: RENAMED.notes,
        status: RENAMED.status,
        version: RENAMED.version,
      },
    },
    maxUsageCount: 1,
  });

/** A client over the device's rows, the server answering in this order. */
function serverAnswers(...answers: RecordedMock[]): ApolloClient {
  const cache = makeCache();
  attachReplicaForSeeds(cache);
  const client = new ApolloClient({
    cache,
    dataMasking: true,
    defaultOptions: APOLLO_DEFAULT_OPTIONS,
    link: new MockLink(answers.map(({ mock }) => completeMockedResponse(mock))),
  });
  mockClient = client;
  return client;
}

/**
 * The person looks at version 3; the feed then lands the other member's
 * rename; the edit made from what they saw is queued offline.
 */
function queueSeenEdit(
  client: ApolloClient,
  id: string,
  edit: { name?: string; notes?: string },
  stated?: number,
): void {
  landRecipes([LOOKED_AT]);
  const looked = heldRecipe(RECIPE_ID);
  if (!looked) throw new Error('the recipe is not held');
  const seen = see(looked);
  landRecipes([RENAMED]);

  const lock = openSeen(seen, RECIPE_ID);
  if (!lock) throw new Error('the token does not open');
  const recipe = { id: RECIPE_ID, version: stated ?? lock.version, ...edit };
  const writes = pendingWritesOf(client.cache);
  const write = writes.begin(
    UpdateRecipeDocument,
    { input: recipe, ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE },
    { recipe },
    lock,
  );
  writes.markQueued(write.id);
  queueStore.addMutation(
    makeQueuedMutation({
      id,
      ...queuedMutationFor(UpdateRecipeDocument),
      variables: write.variables,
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
  EDIT = `seen-edit-${entries}`;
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

describe('a seen edit replayed after the feed moved its row', () => {
  it('is sent again at the server version when the other change touched another field', async () => {
    const resent = accepted({ notes: 'my notes' });
    const client = serverAnswers(stale(), serverRow(), resent);
    queueSeenEdit(client, EDIT, { notes: 'my notes' });

    await drain();

    expect(resent.fired).toEqual([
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

  it('is kept for the person when the other change touched the field they edited', async () => {
    const resent = accepted({ name: 'Pea soup' });
    const client = serverAnswers(stale(), serverRow(), resent);
    queueSeenEdit(client, EDIT, { name: 'Pea soup' });

    await drain();

    expect(resent.fired).toEqual([]);
    expect(queueStore.getRefused().map(({ id }) => id)).toEqual([EDIT]);
    expect(heldRecipe(RECIPE_ID)).toMatchObject({
      version: 4,
      name: 'Leek soup',
    });
  });

  it('is sent at the version looked at, whatever its input states', async () => {
    const first = stale();
    const client = serverAnswers(first, serverRow(), accepted({}));
    queueSeenEdit(client, EDIT, { notes: 'my notes' }, RENAMED.version);

    await drain();

    expect(first.fired).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({ version: 3 }),
      }),
    ]);
  });

  it('is judged from what the person saw after the queue is read back from storage', async () => {
    const before = serverAnswers();
    queueSeenEdit(before, EDIT, { notes: 'my notes' });
    // A restart: the queue reloads from storage into a new client's pending writes.
    pendingWritesOf(before.cache).setReplica(null);
    queueStore.invalidateCache();
    queueStore.setCurrentUserId('user-1');
    const resent = accepted({ notes: 'my notes' });
    const client = serverAnswers(stale(), serverRow(), resent);
    pendingWritesOf(client.cache).restore(queueStore.getPendingWrites());

    await drain();

    expect(resent.fired).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({ version: 4, notes: 'my notes' }),
      }),
    ]);
    expect(queueStore.getRefused()).toEqual([]);
  });
});
