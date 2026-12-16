jest.mock('#services/errorService');

import { act } from '@testing-library/react-native';
import { aHome, noHomes } from '#/test-utils/builders/home';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import {
  aShoppingList,
  noShoppingLists,
} from '#/test-utils/builders/shoppingList';
import { CreateHomeDocument } from '#operations/home/home.generated';
import { CreatePantryDocument } from '#features/pantry/graphql/pantry.generated';
import { CreateShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { useStore } from '#store';
import {
  useOnboardingSetup,
  type OnboardingSetupOutcome,
} from '../useOnboardingSetup';

const USER = {
  id: 'user-1',
  email: 'maya@example.com',
  firstName: 'Maya',
  isEmailVerified: true,
  isOnboarded: false,
};

// Each local-first create is queued: the queue answers with no payload.
const queueing = () =>
  new EdgeServer()
    .answers(CreateHomeDocument, { createHome: null })
    .answers(CreatePantryDocument, { createPantry: null })
    .answers(CreateShoppingListDocument, { createShoppingList: null });

function setup(seed: readonly Seed[], server = queueing()) {
  const { result } = renderHookOnDevice(() => useOnboardingSetup(), {
    seed,
    link: server.link,
  });
  return { result, server };
}

async function run(
  result: ReturnType<typeof setup>['result'],
  createMissingHome = true,
) {
  let outcome: OnboardingSetupOutcome = { status: 'failed', message: '' };
  await act(async () => {
    outcome = await result.current.run({ createMissingHome });
  });
  return outcome;
}

/** The id a create minted, as the server received it. */
const mintedId = (requests: Record<string, unknown>[]): unknown => {
  const [first] = requests;
  const input: unknown = first?.input;
  return input && typeof input === 'object' && 'id' in input
    ? input.id
    : undefined;
};

beforeEach(() => {
  useStore.setState({
    user: USER,
    selectedHomeId: null,
    selectedPantryId: null,
    selectedShoppingListId: null,
  });
});

afterEach(() => {
  useStore.setState({ user: null, apiReachable: true, isOnline: true });
});

describe('useOnboardingSetup, homes or lists the device does not hold', () => {
  it('reads homes it does not hold, offline, as offline, never as "no home"', () => {
    useStore.setState({ apiReachable: false, isOnline: false });
    const { result } = setup([noShoppingLists]);

    expect(result.current.readState).toBe('offline');
    expect(result.current.hasHome).toBe(false);
  });

  it('reads lists it does not hold yet as loading, not as "no list"', () => {
    const { result } = setup([
      aHome({ id: 'home-1', name: 'Home', pantries: ['p1'] }),
    ]);

    expect(result.current.loading).toBe(true);
  });

  it('keeps the home it holds offline', () => {
    useStore.setState({ apiReachable: false, isOnline: false });
    const { result } = setup([
      aHome({ id: 'home-1', name: 'Home' }),
      noShoppingLists,
    ]);

    expect(result.current.hasHome).toBe(true);
    expect(result.current.readState).not.toBe('error');
  });
});

describe('useOnboardingSetup', () => {
  it('creates a home, its pantry and a list with default names, and selects them', async () => {
    const { result, server } = setup([noHomes, noShoppingLists]);

    expect(await run(result)).toEqual({ status: 'done' });

    const homes = server.requestsFor(CreateHomeDocument);
    const pantries = server.requestsFor(CreatePantryDocument);
    const lists = server.requestsFor(CreateShoppingListDocument);
    const homeId = mintedId(homes);
    expect(homes).toEqual([
      {
        input: expect.objectContaining({
          name: "Maya's home",
          isJoinLinkEnabled: true,
        }),
      },
    ]);
    expect(pantries).toEqual([
      {
        input: expect.objectContaining({
          homeId,
          name: 'Kitchen Pantry',
          isDefault: true,
        }),
      },
    ]);
    expect(lists).toEqual([
      {
        input: expect.objectContaining({ name: 'Weekly Groceries', homeId }),
      },
    ]);
    const state = useStore.getState();
    expect(state.selectedHomeId).toBe(homeId);
    expect(state.selectedPantryId).toBe(mintedId(pantries));
    expect(state.selectedShoppingListId).toBe(mintedId(lists));
    expect(result.current.hasHome).toBe(true);
  });

  it('creates one home when the screen and an owed setup start together', async () => {
    const { result, server } = setup([noHomes, noShoppingLists]);

    let outcomes: OnboardingSetupOutcome[] = [];
    await act(async () => {
      outcomes = await Promise.all([
        result.current.run({ createMissingHome: true }),
        result.current.run({ createMissingHome: true }),
      ]);
    });

    expect(outcomes).toEqual([{ status: 'done' }, { status: 'done' }]);
    expect(server.requestsFor(CreateHomeDocument)).toHaveLength(1);
  });

  it('creates nothing when the home, its pantry and a list are already there', async () => {
    const { result, server } = setup([
      aHome({ id: 'home-1', name: 'Test Home', pantries: ['pantry-1'] }),
      aShoppingList({ id: 'list-1', isDefault: true }),
    ]);

    expect(await run(result)).toEqual({ status: 'done' });

    expect(server.received).toEqual([]);
    const state = useStore.getState();
    expect(state.selectedHomeId).toBe('home-1');
    expect(state.selectedPantryId).toBe('pantry-1');
    expect(state.selectedShoppingListId).toBe('list-1');
  });

  it('creates only the pantry for a home without one', async () => {
    const { result, server } = setup([
      aHome({ id: 'home-1', name: 'Test Home' }),
      aShoppingList({ id: 'list-1', isDefault: true }),
    ]);

    expect(await run(result)).toEqual({ status: 'done' });

    expect(server.requestsFor(CreateHomeDocument)).toEqual([]);
    expect(server.requestsFor(CreatePantryDocument)).toEqual([
      { input: expect.objectContaining({ homeId: 'home-1' }) },
    ]);
  });

  it('creates no home when told not to, and keeps the list personal', async () => {
    const { result, server } = setup([noHomes, noShoppingLists]);

    expect(await run(result, false)).toEqual({ status: 'done' });

    expect(server.requestsFor(CreateHomeDocument)).toEqual([]);
    const [list] = server.requestsFor(CreateShoppingListDocument);
    expect(list?.input).not.toHaveProperty('homeId', expect.anything());
    expect(useStore.getState().selectedHomeId).toBeNull();
  });

  it('asks for no join code while the email is unverified', async () => {
    useStore.setState({ user: { ...USER, isEmailVerified: false } });
    const { result, server } = setup([noHomes, noShoppingLists]);

    await run(result);

    expect(server.requestsFor(CreateHomeDocument)).toEqual([
      { input: expect.objectContaining({ isJoinLinkEnabled: false }) },
    ]);
  });

  it('reports a refused home and goes no further', async () => {
    const { result, server } = setup(
      [noHomes, noShoppingLists],
      queueing().answers(CreateHomeDocument, {
        createHome: {
          __typename: 'ForbiddenError',
          code: 'FORBIDDEN',
          message: 'Home limit reached',
        },
      }),
    );

    const outcome = await run(result);

    expect(outcome.status).toBe('failed');
    expect(server.requestsFor(CreatePantryDocument)).toEqual([]);
    expect(server.requestsFor(CreateShoppingListDocument)).toEqual([]);
  });
});
