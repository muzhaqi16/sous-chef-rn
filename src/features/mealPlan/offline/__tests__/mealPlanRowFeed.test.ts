import { registerApolloClient } from '#apollo/clientRegistry';
import { clearPositions } from '#replica/feedPositions';
import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import { ROW_MUTATORS } from '#apollo/pendingWrites/localWriteRegistry';
import { SyncPageStatus } from '#graphql/generated/schemaTypes';
import { endReplicaProcess, restoreReplica } from '#replica/localReplica';
import { showReplicaIn } from '#apollo/pendingWrites/pendingWrites';
import { heldReplica, heldReplicaWrites } from '#replica/heldReplica';
import { useStore } from '#store';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import {
  clientOver,
  page,
  pulled,
  wholeList,
  type Server,
} from '#/test-utils/feedServer';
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
