import { eq } from 'drizzle-orm';
import { registerApolloClient } from '#apollo/clientRegistry';
import { FeedEngine } from '#apollo/feed/feedEngine';
import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import { ROW_MUTATORS } from '#apollo/pendingWrites/localWriteRegistry';
import { showReplicaIn } from '#apollo/pendingWrites/pendingWrites';
import {
  RECIPE_TABLE,
  recipeIngredientRows,
  recipeReviewRows,
  recipeRows,
} from '#entities/recipe/recipeRows.generated';
import {
  SyncPageStatus,
  SyncPokeKind,
  SyncScopeKind,
} from '#graphql/generated/schemaTypes';
import { clearPositions } from '#replica/feedPositions';
import { heldReplica } from '#replica/heldReplica';
import { endReplicaProcess, restoreReplica } from '#replica/localReplica';
import { rowDb } from '#replica/rowDb';
import { getDeviceId } from '#services/auth/deviceId';
import { useStore } from '#store';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import {
  clientOver,
  listed,
  page,
  pulled,
  wholeList,
  type Scope,
  type Server,
} from '#/test-utils/feedServer';
import { recipeFeedOnStore } from '../recipeRowFeed';

jest.mock('#services/auth/deviceId');

/**
 * The recipe feed over the replica: a recipe lands with its lines and reviews,
 * a full read replaces them, an evicted one leaves with them, and a save made
 * elsewhere brings its recipe.
 */

const RECIPE = 'recipe-1';

const recipe = (name: string) => ({
  __typename: 'Recipe',
  id: RECIPE,
  version: 1,
  name,
  createdBy: {
    __typename: 'User',
    id: 'author-1',
    displayName: 'Ana',
    profile: null,
  },
});

const line = (id: string) => ({
  __typename: 'RecipeIngredient',
  id,
  recipeId: RECIPE,
});

const review = (id: string) => ({
  __typename: 'RecipeReview',
  id,
  version: 1,
  recipeId: RECIPE,
});

function db() {
  const store = heldReplica();
  if (!store) throw new Error('The replica is not open');
  return rowDb(store);
}

const heldRecipe = () =>
  db().select().from(recipeRows).where(eq(recipeRows.id, RECIPE)).get() ?? null;

const idsIn = (table: typeof recipeIngredientRows | typeof recipeReviewRows) =>
  db()
    .select({ id: table.id })
    .from(table)
    .all()
    .map(({ id }) => id)
    .sort();

const cursorOf = (scope: string) =>
  heldReplica()?.read('SELECT cursor FROM sync_cursor WHERE scope_id = ?', [
    scope,
  ])[0]?.cursor;

function openWith(server: Partial<Server>) {
  const client = clientOver(server);
  registerApolloClient(client);
  restoreReplica(REPLICA_SCOPES, ROW_MUTATORS, showReplicaIn(client.cache));
  return client;
}

afterEach(() => {
  resetSessionScopedStores();
  endReplicaProcess();
  clearPositions();
});

describe('the recipe feed over the replica', () => {
  it('lands a recipe with its lines and reviews, and its author', async () => {
    const client = openWith({
      recipePull: () =>
        pulled([
          page(RECIPE, {
            changed: [recipe('Dal'), line('line-1'), review('review-1')],
          }),
        ]),
    });

    const answer = await recipeFeedOnStore.pull(client, [
      { id: RECIPE, cursor: 'c0' },
    ]);
    answer.data?.forEach(each => each.apply());

    expect(heldRecipe()).toMatchObject({
      name: 'Dal',
      createdById: 'author-1',
    });
    expect(idsIn(recipeIngredientRows)).toEqual(['line-1']);
    expect(idsIn(recipeReviewRows)).toEqual(['review-1']);
    expect(cursorOf(RECIPE)).toBe(`${RECIPE}-next`);
  });

  it("replaces a recipe's lines and reviews with a full read", async () => {
    const client = openWith({
      recipeSnapshot: () =>
        wholeList([recipe('Dal'), line('line-1'), review('review-1')], {
          cursor: 'kept',
        }),
    });
    const [first] =
      (await recipeFeedOnStore.snapshots(client, [RECIPE])).data ?? [];
    first?.replace();
    const again = openWith({
      recipeSnapshot: () =>
        wholeList([recipe('Dal'), line('line-2')], { cursor: 'kept' }),
    });

    const [answer] =
      (await recipeFeedOnStore.snapshots(again, [RECIPE])).data ?? [];
    answer?.replace();

    expect(answer?.status).toBe(SyncPageStatus.Current);
    expect(idsIn(recipeIngredientRows)).toEqual(['line-2']);
    expect(idsIn(recipeReviewRows)).toEqual([]);
  });

  it('takes away a recipe it evicts, with its lines, reviews and position', async () => {
    const client = openWith({
      recipeSnapshot: () =>
        wholeList([recipe('Dal'), line('line-1'), review('review-1')], {
          cursor: 'kept',
        }),
    });
    (await recipeFeedOnStore.snapshots(client, [RECIPE])).data?.[0]?.replace();

    recipeFeedOnStore.evict(RECIPE);

    expect(heldRecipe()).toBeNull();
    expect(idsIn(recipeIngredientRows)).toEqual([]);
    expect(idsIn(recipeReviewRows)).toEqual([]);
    expect(cursorOf(RECIPE)).toBeUndefined();
  });
});

describe('a recipe saved on another device', () => {
  let engine: FeedEngine;
  let reach: Scope[];

  beforeEach(() => {
    jest.mocked(getDeviceId).mockReturnValue('this-device');
    useStore.setState({ isOnline: true, apiReachable: true });
    reach = [];
    openWith({
      scopes: () => listed(reach),
      recipeSnapshot: () =>
        wholeList([recipe('Dal'), line('line-1')], { cursor: 'kept' }),
    });
    engine = new FeedEngine();
  });

  afterEach(() => engine.stop());

  it('brings the recipe once the change of reach is announced', async () => {
    engine.start([SyncScopeKind.Recipe]);
    await engine.whenSettled();
    expect(heldRecipe()).toBeNull();

    reach = [{ id: RECIPE, cursor: 'c', kind: SyncScopeKind.Recipe }];
    // Read in full after the pass, as no plan names it.
    const landed = new Promise<void>(resolve => {
      const stop = heldReplica()?.watch([RECIPE_TABLE.name], () => {
        stop?.();
        resolve();
      });
    });
    engine.receivePoke({
      __typename: 'SyncPoke',
      kind: SyncPokeKind.ReachChanged,
      scope: null,
      originDeviceId: 'other-device',
      originOperationId: null,
      work: null,
    });
    await landed;

    expect(heldRecipe()).toMatchObject({ name: 'Dal' });
    expect(idsIn(recipeIngredientRows)).toEqual(['line-1']);
  });
});
