'use no memo';

jest.mock('#services/errorService');

import {
  recordMock,
  renderHookWithApollo,
  seedCache,
} from '#/test-utils/apolloMockProvider';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import { CreateHomeDocument } from '#operations/home/home.generated';
import { feedEngine } from '#apollo/feed/feedEngine';
import { MembershipRole, SyncScopeKind } from '#graphql/generated/schemaTypes';
import { heldReplica, heldReplicaWrites } from '#replica/heldReplica';
import { writePosition, writeReach } from '#replica/localReplica';
import { CreatePantryDocument } from '#features/pantry/graphql/pantry.generated';
import { CreateShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import {
  holdListsInReplica,
  landLists,
  ownShoppingList,
} from '#/test-utils/fixtures/shoppingListFixtures';
import { useStore } from '#store';
import {
  useOnboardingSetup,
  type OnboardingSetupOutcome,
} from '../useOnboardingSetup';

const USER = {
  id: 'user-1',
  email: 'maya@example.com',
  firstName: 'Maya',
  emailVerified: true,
  onBoarded: false,
};

/** The feed has read every home, its member row and its pantries. */
const holdHomes = (
  homes: { id: string; name: string; pantries: string[] }[] = [],
) => {
  heldReplicaWrites()?.applyServer({
    rows: homes.flatMap(home => [
      {
        table: 'home',
        row: { __typename: 'Home', id: home.id, version: 1, name: home.name },
      },
      {
        table: 'home_membership',
        row: {
          __typename: 'Membership',
          id: `member-${home.id}`,
          version: 1,
          homeId: home.id,
          userId: USER.id,
          role: MembershipRole.Owner,
          canManageHome: true,
          canViewPantry: true,
          canEditPantry: true,
          canAddItems: true,
          canRemoveItems: true,
          canInviteOthers: true,
        },
      },
      ...home.pantries.map((id, index) => ({
        table: 'pantry',
        row: {
          __typename: 'Pantry',
          id,
          version: 1,
          homeId: home.id,
          name: 'Pantry',
          isDefault: index === 0,
        },
      })),
    ]),
  });
  heldReplica()?.transaction(tx => {
    const kinds: [string, string[]][] = [
      [SyncScopeKind.Home, homes.map(({ id }) => id)],
      [SyncScopeKind.Pantry, homes.flatMap(({ pantries }) => pantries)],
    ];
    for (const [kind, ids] of kinds) {
      writeReach(tx, kind, ids);
      for (const id of ids) writePosition(tx, kind, id, 'c1', 0);
    }
  });
};

/** The feed has read the account's lists: `lists`, each its default. */
const holdLists = (lists: { id: string }[] = []) =>
  landLists(
    lists.map(({ id }) => ({
      ...ownShoppingList(id, 'List'),
      isDefault: true,
    })),
  );

// Offline, each local-first create is queued and answers with its minted id.
const queuedHome = () =>
  recordMock(CreateHomeDocument, { data: { createHome: null } });
const queuedPantry = () =>
  recordMock(CreatePantryDocument, { data: { createPantry: null } });
const queuedList = () =>
  recordMock(CreateShoppingListDocument, {
    data: { createShoppingList: null },
  });

async function renderSetup(...mocks: ReturnType<typeof recordMock>[]) {
  const cache = seedCache([]);
  const rendered = renderHookWithApollo(() => useOnboardingSetup(), {
    cache,
    operationMocks: mocks.map(m => m.mock),
  });
  await drainTimers();
  expect(rendered.result.current.loading).toBe(false);
  return { ...rendered, cache };
}

async function runSetup(
  rendered: Awaited<ReturnType<typeof renderSetup>>,
  createMissingHome = true,
): Promise<OnboardingSetupOutcome> {
  let outcome: OnboardingSetupOutcome = { status: 'failed', message: '' };
  outcome = await drained(() =>
    rendered.result.current.run({ createMissingHome }),
  );
  return outcome;
}

holdListsInReplica();

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useOnboardingSetup, homes or lists the device does not hold', () => {
  beforeEach(() => {
    useStore.setState({ user: USER });
  });

  afterEach(() => {
    useStore.setState({ user: null, apiReachable: true, isOnline: true });
  });

  it('reads homes it does not hold, offline, as offline, never as "no home"', async () => {
    useStore.setState({ apiReachable: false, isOnline: false });
    holdLists();
    const { result } = await renderSetup();

    expect(result.current.readState).toBe('offline');
    expect(result.current.hasHome).toBe(false);
  });

  it('reads lists it does not hold yet as loading, not as "no list"', async () => {
    holdHomes([{ id: 'home-1', name: 'Home', pantries: ['p1'] }]);
    const rendered = renderHookWithApollo(() => useOnboardingSetup(), {
      cache: seedCache([]),
      operationMocks: [],
    });
    await drainTimers();

    expect(rendered.result.current.loading).toBe(true);
  });

  it('asks the feed again on a retry', async () => {
    const catchUp = jest.spyOn(feedEngine, 'catchUp');
    holdHomes();
    holdLists();
    const { result } = await renderSetup();
    catchUp.mockClear();

    result.current.retryRead();

    expect(catchUp).toHaveBeenCalled();
    catchUp.mockRestore();
  });

  it('keeps the home it holds offline', async () => {
    useStore.setState({ apiReachable: false, isOnline: false });
    holdHomes([{ id: 'home-1', name: 'Home', pantries: [] }]);
    holdLists();
    const { result } = await renderSetup();

    expect(result.current.hasHome).toBe(true);
    expect(result.current.readState).not.toBe('error');
  });
});

describe('useOnboardingSetup, offline', () => {
  beforeEach(() => {
    useStore.setState({
      user: USER,
      apiReachable: false,
      isOnline: false,
      selectedHomeId: null,
      selectedPantryId: null,
      selectedShoppingListId: null,
    });
  });

  afterEach(() => {
    useStore.setState({ user: null, apiReachable: true, isOnline: true });
    jest.clearAllMocks();
  });

  it('creates a home, its pantry and a list with default names, and selects them', async () => {
    const home = queuedHome();
    const pantry = queuedPantry();
    const list = queuedList();
    holdLists();
    holdHomes();
    const rendered = await renderSetup(home, pantry, list);

    expect(await runSetup(rendered)).toEqual({ status: 'done' });

    expect(home.fired[0]).toMatchObject({
      input: { name: "Maya's home", allowJoinCode: true },
    });
    const homeId = (home.fired[0]?.input as { id: string }).id;
    expect(pantry.fired[0]).toMatchObject({
      input: { homeId, name: 'Kitchen Pantry', isDefault: true },
    });
    expect(list.fired[0]).toMatchObject({
      input: { name: 'Weekly Groceries', homeId },
    });

    const state = useStore.getState();
    expect(state.selectedHomeId).toBe(homeId);
    expect(state.selectedPantryId).toBe(
      (pantry.fired[0]?.input as { id: string }).id,
    );
    expect(state.selectedShoppingListId).toBe(
      (list.fired[0]?.input as { id: string }).id,
    );
    expect(
      heldReplica()?.read('SELECT name FROM home WHERE id = ?', [homeId]),
    ).toEqual([{ name: "Maya's home" }]);
  });

  it('creates one home when the screen and an owed setup start together', async () => {
    const home = queuedHome();
    holdLists();
    holdHomes();
    const rendered = await renderSetup(home, queuedPantry(), queuedList());

    const [first, second] = await drained(() =>
      Promise.all([
        rendered.result.current.run({ createMissingHome: true }),
        rendered.result.current.run({ createMissingHome: true }),
      ]),
    );

    expect(first).toEqual({ status: 'done' });
    expect(second).toEqual({ status: 'done' });
    expect(home.fired).toHaveLength(1);
  });

  it('creates nothing when the home, its pantry and a list are already there', async () => {
    const home = queuedHome();
    const pantry = queuedPantry();
    const list = queuedList();
    holdLists([{ id: 'list-1' }]);
    holdHomes([{ id: 'home-1', name: 'Test Home', pantries: ['pantry-1'] }]);
    const rendered = await renderSetup(home, pantry, list);

    expect(await runSetup(rendered)).toEqual({ status: 'done' });

    expect(home.fired).toHaveLength(0);
    expect(pantry.fired).toHaveLength(0);
    expect(list.fired).toHaveLength(0);
    const state = useStore.getState();
    expect(state.selectedHomeId).toBe('home-1');
    expect(state.selectedPantryId).toBe('pantry-1');
    expect(state.selectedShoppingListId).toBe('list-1');
  });

  it('creates only the pantry for a home without one', async () => {
    const home = queuedHome();
    const pantry = queuedPantry();
    holdLists([{ id: 'list-1' }]);
    holdHomes([{ id: 'home-1', name: 'Test Home', pantries: [] }]);
    const rendered = await renderSetup(home, pantry);

    expect(await runSetup(rendered)).toEqual({ status: 'done' });

    expect(home.fired).toHaveLength(0);
    expect(pantry.fired[0]).toMatchObject({ input: { homeId: 'home-1' } });
  });

  it('creates no home when told not to, and keeps the list personal', async () => {
    const home = queuedHome();
    const list = queuedList();
    holdLists();
    holdHomes();
    const rendered = await renderSetup(home, list);

    expect(await runSetup(rendered, false)).toEqual({ status: 'done' });

    expect(home.fired).toHaveLength(0);
    expect(list.fired[0]?.input).not.toHaveProperty(
      'homeId',
      expect.anything(),
    );
    expect(useStore.getState().selectedHomeId).toBeNull();
  });

  it('asks for no join code while the email is unverified', async () => {
    useStore.setState({ user: { ...USER, emailVerified: false } });
    const home = queuedHome();
    holdLists();
    holdHomes();
    const rendered = await renderSetup(home, queuedPantry(), queuedList());

    await runSetup(rendered);

    expect(home.fired[0]).toMatchObject({ input: { allowJoinCode: false } });
  });
});

describe('useOnboardingSetup, a refused create', () => {
  beforeEach(() => {
    useStore.setState({ user: USER, apiReachable: true, isOnline: true });
  });

  afterEach(() => {
    useStore.setState({ user: null });
    jest.clearAllMocks();
  });

  it('reports the refusal and goes no further', async () => {
    const refused = recordMock(CreateHomeDocument, {
      error: new Error('Home limit reached'),
    });
    const pantry = queuedPantry();
    const list = queuedList();
    holdLists();
    holdHomes();
    const rendered = await renderSetup(refused, pantry, list);

    const outcome = await runSetup(rendered);

    expect(outcome.status).toBe('failed');
    expect(pantry.fired).toHaveLength(0);
    expect(list.fired).toHaveLength(0);
  });
});
