import { act } from '@testing-library/react-native';
import { makeCache } from '#apollo/cache';
import { feedEngine } from '#apollo/feed/feedEngine';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { MarkHomeAsDefaultDocument } from '#operations/home/userSettings.generated';
import { heldReplicaWrites } from '#replica/heldReplica';
import { useStore } from '#store';
import {
  recordMock,
  renderHookWithApollo,
  seedFragment,
} from '#/test-utils/apolloMockProvider';
import { drainTimers } from '#/test-utils/drainTimers';
import { holdHomes } from '#/test-utils/fixtures/homeRows';
import { landPantry } from '#/test-utils/fixtures/pantryFixtures';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { holdScopes } from '#/test-utils/listRowSeed';
import { UseDefaultHomeId_UserFragmentDoc } from '../useDefaultHomeId.generated';
import { useDefaultHome } from '../useDefaultHome';

holdListsInReplica();

interface Held {
  id: string;
  pantries?: Array<{ id: string; isDefault?: boolean }>;
}

/** The homes the feed has read, each with its pantries. */
function holdAll(homes: readonly Held[]) {
  holdHomes(homes.map(({ id }) => ({ id, name: `Home ${id}` })));
  for (const { id: homeId, pantries = [] } of homes) {
    for (const pantry of pantries) landPantry({ ...pantry, homeId });
  }
}

/** A home with one pantry, its default, named after it. */
const home = (id: string): Held => ({
  id,
  pantries: [{ id: `${id}-pantry`, isDefault: true }],
});

/** The account's default home, as sign-in and the settings read state it. */
function defaultIs(cache: ReturnType<typeof makeCache>, homeId: string | null) {
  seedFragment(cache, {
    fragment: UseDefaultHomeId_UserFragmentDoc,
    fragmentName: 'useDefaultHomeId_user',
    data: { __typename: 'User', id: 'user-1', defaultHomeId: homeId },
  });
}

const selected = (homeId: string | null, pantryId: string | null = null) =>
  useStore.setState({ selectedHomeId: homeId, selectedPantryId: pantryId });

const selection = () => {
  const { selectedHomeId, selectedPantryId, isHomeSelectionReady } =
    useStore.getState();
  return { selectedHomeId, selectedPantryId, isHomeSelectionReady };
};

async function renderDefaultHome(defaultHomeId: string | null) {
  const cache = makeCache();
  defaultIs(cache, defaultHomeId);
  const rendered = renderHookWithApollo(() => useDefaultHome(), { cache });
  await drainTimers();
  return { ...rendered, cache };
}

let catchUp: jest.SpyInstance;

beforeEach(() => {
  jest.useFakeTimers();
  catchUp = jest.spyOn(feedEngine, 'catchUp').mockReturnValue();
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'member@example.com',
      emailVerified: true,
      onBoarded: true,
    },
    accessToken: 'access',
    refreshToken: 'refresh',
    isOnline: true,
    apiReachable: true,
    selectedHomeId: null,
    selectedPantryId: null,
    isHomeSelectionReady: false,
  });
});

afterEach(() => {
  jest.useRealTimers();
  catchUp.mockRestore();
});

describe('useDefaultHome', () => {
  it('selects the account default when nothing is selected', async () => {
    holdAll([home('home-1')]);

    await renderDefaultHome('home-1');

    expect(selection()).toEqual({
      selectedHomeId: 'home-1',
      selectedPantryId: 'home-1-pantry',
      isHomeSelectionReady: true,
    });
  });

  it('asks the feed once when a home is selected but none is held, and follows what lands', async () => {
    // Onboarding creates the home after the homes were read: the selection
    // names a home the device does not hold yet.
    holdAll([]);
    selected('home-1');

    await renderDefaultHome('home-1');
    expect(catchUp).toHaveBeenCalledTimes(1);

    act(() => holdAll([{ id: 'home-1', pantries: [{ id: 'pantry-1' }] }]));
    await drainTimers();

    expect(useStore.getState().selectedPantryId).toBe('pantry-1');
  });

  it('does not keep asking when the account genuinely has no homes', async () => {
    holdAll([]);
    selected('home-1');

    await renderDefaultHome(null);
    await drainTimers();

    expect(catchUp).toHaveBeenCalledTimes(1);
    expect(useStore.getState().isHomeSelectionReady).toBe(true);
  });

  it('is ready at once when the persisted pair checks out', async () => {
    holdAll([
      { id: 'home-1', pantries: [{ id: 'pantry-1', isDefault: true }] },
    ]);
    selected('home-1', 'pantry-1');

    await renderDefaultHome('home-1');

    expect(selection()).toEqual({
      selectedHomeId: 'home-1',
      selectedPantryId: 'pantry-1',
      isHomeSelectionReady: true,
    });
  });

  it('is not ready while no home is held to check a selection against', () => {
    selected('home-1');

    renderHookWithApollo(() => useDefaultHome());

    expect(useStore.getState().isHomeSelectionReady).toBe(false);
  });

  describe('home selection ready state', () => {
    it('is ready when the account has no homes', async () => {
      holdAll([]);

      await renderDefaultHome(null);

      expect(useStore.getState().isHomeSelectionReady).toBe(true);
    });

    it("does not repoint a pantry while the home's pantries are not held", async () => {
      // Only the home is read: its pantries could still name this one.
      heldReplicaWrites()?.applyServer({
        rows: [
          {
            table: 'home',
            row: { __typename: 'Home', id: 'home-1', version: 1, name: 'Home' },
          },
        ],
      });
      holdScopes(SyncScopeKind.Home, ['home-1']);
      selected('home-1', 'pantry-11');

      await renderDefaultHome('home-1');

      expect(selection()).toEqual({
        selectedHomeId: 'home-1',
        selectedPantryId: 'pantry-11',
        isHomeSelectionReady: true,
      });
    });

    it('repoints a persisted pantry that belongs to another home, and holds ready until it does', async () => {
      // A cold start can restore a pantry from a home the person has since
      // left; ready opens the pantry read, so it waits for the repoint.
      holdAll([
        {
          id: 'home-1',
          pantries: [
            { id: 'pantry-1', isDefault: false },
            { id: 'pantry-2', isDefault: true },
          ],
        },
      ]);
      selected('home-1', 'pantry-from-a-home-i-left');
      const seen: Array<{ pantry: string | null; ready: boolean }> = [];
      const unsubscribe = useStore.subscribe(state => {
        seen.push({
          pantry: state.selectedPantryId,
          ready: state.isHomeSelectionReady,
        });
      });

      await renderDefaultHome('home-1');
      unsubscribe();

      expect(useStore.getState().selectedPantryId).toBe('pantry-2');
      expect(
        seen.filter(
          ({ pantry, ready }) =>
            ready && pantry === 'pantry-from-a-home-i-left',
        ),
      ).toEqual([]);
    });
  });

  describe('default pantry', () => {
    it("selects the default home's default pantry", async () => {
      holdAll([
        {
          id: 'home-1',
          pantries: [{ id: 'pantry-1' }, { id: 'pantry-2', isDefault: true }],
        },
      ]);

      await renderDefaultHome('home-1');

      expect(useStore.getState().selectedPantryId).toBe('pantry-2');
    });

    it('falls back to the first pantry when none is marked default', async () => {
      holdAll([{ id: 'home-1', pantries: [{ id: 'pantry-1' }] }]);

      await renderDefaultHome('home-1');

      expect(useStore.getState().selectedPantryId).toBe('pantry-1');
    });
  });

  describe('the account default on a restart', () => {
    it('restores the default over a home selected last session', async () => {
      // An accepted invitation selects its home, but not as the default.
      holdAll([home('default-home'), home('accepted-home')]);
      selected('accepted-home', 'accepted-home-pantry');

      await renderDefaultHome('default-home');

      expect(selection()).toEqual({
        selectedHomeId: 'default-home',
        selectedPantryId: 'default-home-pantry',
        isHomeSelectionReady: true,
      });
    });

    it('keeps a selection that is the default', async () => {
      holdAll([home('home-1')]);
      selected('home-1', 'home-1-pantry');

      await renderDefaultHome('home-1');

      expect(selection()).toEqual({
        selectedHomeId: 'home-1',
        selectedPantryId: 'home-1-pantry',
        isHomeSelectionReady: true,
      });
    });

    it('keeps the selection with no account default', async () => {
      holdAll([{ id: 'some-home' }]);
      selected('some-home');

      await renderDefaultHome(null);

      expect(useStore.getState().selectedHomeId).toBe('some-home');
    });
  });

  describe('a first home with no account default', () => {
    // The server makes a first created or joined home the default itself; a
    // sync sent from here raced the create and was refused.
    const recordMarkDefault = () =>
      recordMock(MarkHomeAsDefaultDocument, { data: {} });

    it('is selected locally and never sent to MarkHomeAsDefault', async () => {
      const markDefault = recordMarkDefault();
      holdAll([home('new-home')]);
      const cache = makeCache();
      defaultIs(cache, null);

      renderHookWithApollo(() => useDefaultHome(), {
        cache,
        operationMocks: [markDefault.mock],
      });
      await drainTimers();

      expect(selection()).toEqual({
        selectedHomeId: 'new-home',
        selectedPantryId: 'new-home-pantry',
        isHomeSelectionReady: true,
      });
      expect(markDefault.fired).toEqual([]);
    });

    it('stays unsent once that home is already selected', async () => {
      const markDefault = recordMarkDefault();
      holdAll([home('invited-home')]);
      selected('invited-home');
      const cache = makeCache();
      defaultIs(cache, null);

      renderHookWithApollo(() => useDefaultHome(), {
        cache,
        operationMocks: [markDefault.mock],
      });
      await drainTimers();

      expect(useStore.getState().isHomeSelectionReady).toBe(true);
      expect(markDefault.fired).toEqual([]);
    });
  });

  describe('when the account default changes after a selection was made', () => {
    /**
     * Renders over `held` with `before` the default, runs `meanwhile` (what
     * the person does before the answer), then lands `answered` with `after`
     * the default, as a resync would.
     */
    const startThenAnswer = async (
      [held, before]: [Held[], string],
      [answered, after]: [Held[], string],
      meanwhile: () => void = () => undefined,
    ) => {
      holdAll(held);
      const { cache } = await renderDefaultHome(before);
      act(() => {
        meanwhile();
      });
      await drainTimers();
      const kept = new Set(answered.map(({ id }) => id));
      act(() => {
        heldReplicaWrites()?.applyServer({
          removed: held
            .filter(({ id }) => !kept.has(id))
            .map(({ id }) => ({ table: 'home', id })),
        });
        holdAll(answered);
        defaultIs(cache, after);
      });
      await drainTimers();
    };

    it('follows the new default once the server answers for a deleted selection', async () => {
      selected('deleted', 'deleted-pantry');

      await startThenAnswer(
        [[home('deleted'), home('kept')], 'deleted'],
        [[home('kept'), home('fresh')], 'fresh'],
      );

      expect(useStore.getState().selectedHomeId).toBe('fresh');
      expect(useStore.getState().selectedPantryId).toBe('fresh-pantry');
    });

    it('follows a default changed on another device', async () => {
      selected('old', 'old-pantry');

      await startThenAnswer(
        [[home('old'), home('other')], 'old'],
        [[home('old'), home('other')], 'other'],
      );

      expect(useStore.getState().selectedHomeId).toBe('other');
      expect(useStore.getState().selectedPantryId).toBe('other-pantry');
    });

    it('follows the server past a default deleted here, from the stand-in picked meanwhile', async () => {
      selected('deleted', 'deleted-pantry');

      await startThenAnswer(
        [[home('deleted'), home('stand-in'), home('picked')], 'deleted'],
        [[home('stand-in'), home('picked')], 'picked'],
        () => selected('stand-in', 'stand-in-pantry'),
      );

      expect(useStore.getState().selectedHomeId).toBe('picked');
      expect(useStore.getState().selectedPantryId).toBe('picked-pantry');
    });

    it('leaves a home picked this session, as a join or a deep link picks one', async () => {
      selected('old', 'old-pantry');

      await startThenAnswer(
        [[home('old'), home('joined'), home('other')], 'old'],
        [[home('old'), home('joined'), home('other')], 'other'],
        () => selected('joined', 'joined-pantry'),
      );

      expect(useStore.getState().selectedHomeId).toBe('joined');
      expect(useStore.getState().selectedPantryId).toBe('joined-pantry');
    });
  });
});
