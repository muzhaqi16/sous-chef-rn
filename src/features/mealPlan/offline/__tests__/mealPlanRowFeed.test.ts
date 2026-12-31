import { createElement, type PropsWithChildren } from 'react';
import type { ApolloClient } from '@apollo/client';
import { ApolloProvider } from '@apollo/client/react';
import { renderHook } from '@testing-library/react-native';
import { registerApolloClient } from '#apollo/clientRegistry';
import { clearPositions } from '#replica/feedPositions';
import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import { ROW_MUTATORS } from '#apollo/pendingWrites/localWriteRegistry';
import { SyncPageStatus } from '#graphql/generated/schemaTypes';
import {
  endReplicaProcess,
  holdsScope,
  restoreReplica,
} from '#replica/localReplica';
import { showReplicaIn } from '#apollo/pendingWrites/pendingWrites';
import { heldReplica, heldReplicaWrites } from '#replica/heldReplica';
import { useStore } from '#store';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import {
  aPlanToday,
  clientOver,
  fault,
  page,
  pulled,
  wholeList,
  type Server,
} from '#/test-utils/feedServer';
import { MEAL_PLAN_TABLES } from '#entities/mealPlan/planReads';
import { usePlannedRecipe } from '#features/mealPlan/hooks/usePlannedRecipe';
import { UpdateMealPlanItemDocument } from '#features/mealPlan/graphql/mealPlan.generated';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { todayKey } from '#utils/dateUtils';
import { heldMealPlan, heldPlanMeals } from '../useRowMealPlans';
import { mealPlanFeedOnStore } from '../mealPlanRowFeed';

/**
 * The plan feed over the replica: a page lands as rows and its position in one
 * transaction, a full read replaces the plan's rows, and a plan the person
 * cannot reach leaves with its meals and its selection.
 */

const PLAN = 'plan-1';

const plan = (name: string) => ({
  __typename: 'MealPlan',
  id: PLAN,
  version: 1,
  name,
});

const meal = (id: string) => ({
  __typename: 'MealPlanItem',
  id,
  version: 1,
  mealPlanId: PLAN,
  recipe: null,
});

const mealIds = () => heldPlanMeals(PLAN).map(({ id }) => id);

const cursorOf = (scope: string) =>
  heldReplica()?.read('SELECT cursor FROM sync_cursor WHERE scope_id = ?', [
    scope,
  ])[0]?.cursor;

/** A launch over `server`, the plans held as rows. */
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

/** Asks for the plan covering today, and lands what came. */
async function readFirst(client: ApolloClient): Promise<boolean> {
  const land = await mealPlanFeedOnStore.readFirst?.(client, () => true);
  land?.();
  return !!land;
}

const holdsPlan = () => {
  const store = heldReplica();
  return !!store && holdsScope(store, PLAN, MEAL_PLAN_TABLES);
};

describe('the plan covering today, read ahead of the feed', () => {
  const soup = {
    __typename: 'Recipe',
    id: 'recipe-1',
    version: 1,
    name: 'Soup',
  };

  it('lands every page of its meals at once, each naming its recipe', async () => {
    const asked: unknown[] = [];
    const client = openWith({
      todaysPlan: variables => {
        asked.push(variables);
        return variables.after
          ? aPlanToday(PLAN, [meal('mpi-2')])
          : aPlanToday(
              PLAN,
              [{ ...meal('mpi-1'), recipe: { id: soup.id }, recipeCard: soup }],
              'page-2',
            );
      },
    });

    await readFirst(client);

    expect(asked).toEqual([
      { today: todayKey(), after: null },
      { today: todayKey(), after: 'page-2' },
    ]);
    expect(mealIds()).toEqual(['mpi-1', 'mpi-2']);
    expect(holdsPlan()).toBe(true);
    // The feed still reads it in full: this answer gives no position.
    expect(cursorOf(PLAN)).toBeUndefined();
    const { result } = renderHook(() => usePlannedRecipe('recipe-1'), {
      wrapper: ({ children }: PropsWithChildren) =>
        createElement(ApolloProvider, { client, children }),
    });
    expect(result.current.card?.name).toBe('Soup');
  });

  it.each<[string, Partial<Server>]>([
    ['no plan covers today', {}],
    [
      'another plan covers today by its next page',
      {
        todaysPlan: ({ after }) =>
          after
            ? aPlanToday('plan-2', [])
            : aPlanToday(PLAN, [meal('mpi-1')], 'page-2'),
      },
    ],
  ])('lands nothing where %s', async (_, server) => {
    expect(await readFirst(openWith(server))).toBe(false);

    expect(mealIds()).toEqual([]);
    expect(holdsPlan()).toBe(false);
  });

  // The feed holds its requests for the wait a refusal names.
  it('lands nothing where the read fails, and hands on why', async () => {
    const client = openWith({
      todaysPlan: () => fault('RATE_LIMIT_EXCEEDED', { retryAfter: 30 }),
    });

    await expect(readFirst(client)).rejects.toMatchObject({
      errors: [{ extensions: { code: 'RATE_LIMIT_EXCEEDED', retryAfter: 30 } }],
    });

    expect(holdsPlan()).toBe(false);
  });

  it('is not asked for again while the device holds it', async () => {
    const todaysPlan = jest.fn(() => aPlanToday(PLAN));
    const client = openWith({ todaysPlan });
    await readFirst(client);

    await readFirst(client);

    expect(todaysPlan).toHaveBeenCalledTimes(1);
  });

  // The answer may already hold the change, and does not say so.
  it('leaves the plan to the feed while a change waits to be sent', async () => {
    const client = openWith({ todaysPlan: () => aPlanToday(PLAN) });
    heldReplicaWrites()?.begin({
      id: 'write-1',
      operationName: operationNameOf(UpdateMealPlanItemDocument),
      document: UpdateMealPlanItemDocument,
      variables: { input: { id: 'mpi-1' } },
      inputs: {},
    });

    expect(await readFirst(client)).toBe(false);
  });
});

describe('the plan feed over the replica', () => {
  it('lands a page and its position together, and none of its rows in Apollo', async () => {
    const client = openWith({
      planPull: () =>
        pulled([page(PLAN, { changed: [plan('This week'), meal('mpi-1')] })]),
    });

    const answer = await mealPlanFeedOnStore.pull(client, [
      { id: PLAN, cursor: 'c0' },
    ]);
    answer.data?.forEach(each => each.apply());

    expect(heldMealPlan(PLAN)?.name).toBe('This week');
    expect(mealIds()).toEqual(['mpi-1']);
    expect(cursorOf(PLAN)).toBe(`${PLAN}-next`);
    expect(
      Object.keys(client.cache.extract() as Record<string, unknown>).filter(
        key => key.startsWith('MealPlan'),
      ),
    ).toEqual([]);
  });

  it("replaces a plan's rows with a full read", async () => {
    const client = openWith({
      planSnapshot: () =>
        wholeList([plan('This week'), meal('mpi-1')], { cursor: 'kept' }),
    });
    heldReplicaWrites()?.applyServer({
      rows: [{ table: 'meal_plan_item', row: meal('mpi-gone') }],
    });

    const [answer] =
      (await mealPlanFeedOnStore.snapshots(client, [PLAN])).data ?? [];
    answer?.replace();

    expect(answer?.status).toBe(SyncPageStatus.Current);
    expect(mealIds()).toEqual(['mpi-1']);
    expect(cursorOf(PLAN)).toBe('kept');
  });

  it('takes away a plan it evicts, with its meals, position and selection', async () => {
    const client = openWith({
      planSnapshot: () =>
        wholeList([plan('This week'), meal('mpi-1')], { cursor: 'kept' }),
    });
    (await mealPlanFeedOnStore.snapshots(client, [PLAN])).data?.[0]?.replace();
    useStore.setState({ selectedMealPlanId: PLAN });

    mealPlanFeedOnStore.evict(PLAN);

    expect(heldMealPlan(PLAN)).toBeNull();
    expect(mealIds()).toEqual([]);
    expect(cursorOf(PLAN)).toBeUndefined();
    expect(useStore.getState().selectedMealPlanId).toBeNull();
  });
});
