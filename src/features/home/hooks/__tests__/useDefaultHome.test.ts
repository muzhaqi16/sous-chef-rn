import { act } from '@testing-library/react-native';
import { MarkHomeAsDefaultDocument } from '#operations/home/userSettings.generated';
import { useStore } from '#store';
import { anAccount } from '#/test-utils/builders/account';
import {
  aHome,
  leftHome,
  noHomes,
  type HomeSeed,
} from '#/test-utils/builders/home';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice, type Seed } from '#/test-utils/builders/seed';
import { useDefaultHome } from '../useDefaultHome';

/** A home with one pantry, its default, named after it. */
const home = (id: string): HomeSeed => ({ id, pantries: [`${id}-pantry`] });

/** The person, `homeId` their account's default, signed in. */
const defaultIs = (homeId: string | null) =>
  anAccount({ id: 'user-1', defaultHomeId: homeId });

/**
 * The device holding `seed`, the selection then where a test starts it, and
 * the hook mounted over them, answered by `server`.
 */
function selecting(
  seed: readonly Seed[],
  [homeId, pantryId]: [string | null, (string | null)?] = [null],
  server = new EdgeServer(),
) {
  seedDevice(...seed);
  useStore.setState({
    selectedHomeId: homeId,
    selectedPantryId: pantryId ?? null,
    isHomeSelectionReady: false,
  });
  renderHookOnDevice(() => useDefaultHome(), { link: server.link });
}

const selection = () => {
  const { selectedHomeId, selectedPantryId, isHomeSelectionReady } =
    useStore.getState();
  return { selectedHomeId, selectedPantryId, isHomeSelectionReady };
};

// The hook asks for the homes only with a session's tokens held.
beforeEach(() =>
  useStore.setState({ accessToken: 'access', refreshToken: 'refresh' }),
);
afterEach(() =>
  useStore.setState({
    accessToken: null,
    refreshToken: null,
    selectedPantryId: null,
    hasInitializedHomeData: false,
  }),
);

describe('the selection on start', () => {
  it('is the account default and its default pantry when nothing is selected', () => {
    selecting([defaultIs('home-1'), aHome(home('home-1'))]);

    expect(selection()).toEqual({
      selectedHomeId: 'home-1',
      selectedPantryId: 'home-1-pantry',
      isHomeSelectionReady: true,
    });
  });

  it('is ready at once when the persisted pair checks out', () => {
    selecting(
      [defaultIs('home-1'), aHome(home('home-1'))],
      ['home-1', 'home-1-pantry'],
    );

    expect(selection()).toEqual({
      selectedHomeId: 'home-1',
      selectedPantryId: 'home-1-pantry',
      isHomeSelectionReady: true,
    });
  });

  it('is not ready while no home is held to check it against', () => {
    selecting([defaultIs('home-1')], ['home-1']);

    expect(useStore.getState().isHomeSelectionReady).toBe(false);
  });

  it('is ready when the account has no homes', () => {
    selecting([defaultIs(null), noHomes]);

    expect(useStore.getState().isHomeSelectionReady).toBe(true);
  });

  // Onboarding creates the home after the homes were read: the selection
  // names a home the device does not hold yet.
  it('asks again for a selected home none of the held names, and follows what lands', () => {
    selecting([defaultIs('home-1'), noHomes], ['home-1']);

    expect(useStore.getState().isHomeSelectionReady).toBe(true);

    act(() => seedDevice(aHome({ id: 'home-1', pantries: ['pantry-1'] })));

    expect(useStore.getState().selectedPantryId).toBe('pantry-1');
  });
});

describe('the selected pantry', () => {
  it("is the default home's default pantry", () => {
    selecting([
      defaultIs('home-1'),
      aHome({
        id: 'home-1',
        pantries: ['pantry-1', 'pantry-2'],
        defaultPantry: 'pantry-2',
      }),
    ]);

    expect(useStore.getState().selectedPantryId).toBe('pantry-2');
  });

  it('is the first when none is marked default', () => {
    selecting([
      defaultIs('home-1'),
      aHome({ id: 'home-1', pantries: ['pantry-1'], defaultPantry: null }),
    ]);

    expect(useStore.getState().selectedPantryId).toBe('pantry-1');
  });

  it("stands while the home's pantries are not read, which could still name it", () => {
    selecting(
      [defaultIs('home-1'), aHome({ id: 'home-1', pantriesRead: false })],
      ['home-1', 'pantry-11'],
    );

    expect(selection()).toEqual({
      selectedHomeId: 'home-1',
      selectedPantryId: 'pantry-11',
      isHomeSelectionReady: true,
    });
  });

  // A cold start can restore a pantry from a home the person has since left;
  // ready opens the pantry read, so it waits for the repoint.
  it('is repointed from another home’s, ready only once it is', () => {
    const seen: Array<{ pantry: string | null; ready: boolean }> = [];
    const stop = useStore.subscribe(state => {
      seen.push({
        pantry: state.selectedPantryId,
        ready: state.isHomeSelectionReady,
      });
    });

    selecting(
      [
        defaultIs('home-1'),
        aHome({
          id: 'home-1',
          pantries: ['pantry-1', 'pantry-2'],
          defaultPantry: 'pantry-2',
        }),
      ],
      ['home-1', 'pantry-from-a-home-i-left'],
    );
    stop();

    expect(useStore.getState().selectedPantryId).toBe('pantry-2');
    expect(
      seen.filter(
        ({ pantry, ready }) => ready && pantry === 'pantry-from-a-home-i-left',
      ),
    ).toEqual([]);
  });
});

describe('the account default on a restart', () => {
  it('is restored over a home selected last session', () => {
    // An accepted invitation selects its home, but not as the default.
    selecting(
      [
        defaultIs('default-home'),
        aHome(home('default-home')),
        aHome(home('accepted-home')),
      ],
      ['accepted-home', 'accepted-home-pantry'],
    );

    expect(selection()).toEqual({
      selectedHomeId: 'default-home',
      selectedPantryId: 'default-home-pantry',
      isHomeSelectionReady: true,
    });
  });

  it('leaves the selection with no account default', () => {
    selecting([defaultIs(null), aHome({ id: 'some-home' })], ['some-home']);

    expect(useStore.getState().selectedHomeId).toBe('some-home');
  });
});

// The server makes a first created or joined home the default itself; a sync
// sent from here raced the create and was refused.
describe('the reference data', () => {
  it('may warm once the session holds its tokens', () => {
    selecting([defaultIs('home-1'), aHome(home('home-1'))]);

    expect(useStore.getState().hasInitializedHomeData).toBe(true);
  });

  it('waits while the session holds none', () => {
    useStore.setState({ accessToken: null, refreshToken: null });
    selecting([defaultIs('home-1'), aHome(home('home-1'))]);

    expect(useStore.getState().hasInitializedHomeData).toBe(false);
  });
});

it('selects a first home with no account default here, sending nothing', () => {
  const server = new EdgeServer();

  selecting([defaultIs(null), aHome(home('new-home'))], [null], server);

  expect(selection()).toEqual({
    selectedHomeId: 'new-home',
    selectedPantryId: 'new-home-pantry',
    isHomeSelectionReady: true,
  });
  expect(server.requestsFor(MarkHomeAsDefaultDocument)).toEqual([]);
});

describe('when the account default changes after the selection was made', () => {
  /**
   * The selection on `start` over its homes, `meanwhile` what the person does
   * before the answer, then the answer: its default, and the homes the person
   * has left.
   */
  const startThenAnswer = (
    start: { homes: readonly string[]; default: string; selected: string },
    answer: { default: string; left?: readonly string[] },
    meanwhile: () => void = () => undefined,
  ) => {
    selecting(
      [defaultIs(start.default), ...start.homes.map(id => aHome(home(id)))],
      [start.selected, `${start.selected}-pantry`],
    );
    act(() => {
      meanwhile();
    });
    act(() =>
      seedDevice(
        ...(answer.left ?? []).map(leftHome),
        defaultIs(answer.default),
      ),
    );
  };

  it('follows the new default once the server answers for a deleted selection', () => {
    startThenAnswer(
      {
        homes: ['deleted', 'kept', 'fresh'],
        default: 'deleted',
        selected: 'deleted',
      },
      { default: 'fresh', left: ['deleted'] },
    );

    expect(selection()).toMatchObject({
      selectedHomeId: 'fresh',
      selectedPantryId: 'fresh-pantry',
    });
  });

  it('follows a default changed on another device', () => {
    startThenAnswer(
      { homes: ['old', 'other'], default: 'old', selected: 'old' },
      { default: 'other' },
    );

    expect(selection()).toMatchObject({
      selectedHomeId: 'other',
      selectedPantryId: 'other-pantry',
    });
  });

  it('follows the server past a default deleted here, from the stand-in picked meanwhile', () => {
    startThenAnswer(
      {
        homes: ['deleted', 'stand-in', 'picked'],
        default: 'deleted',
        selected: 'deleted',
      },
      { default: 'picked', left: ['deleted'] },
      () =>
        useStore.setState({
          selectedHomeId: 'stand-in',
          selectedPantryId: 'stand-in-pantry',
        }),
    );

    expect(selection()).toMatchObject({
      selectedHomeId: 'picked',
      selectedPantryId: 'picked-pantry',
    });
  });

  it('leaves a home picked this session, as a join or a deep link picks one', () => {
    startThenAnswer(
      { homes: ['old', 'joined', 'other'], default: 'old', selected: 'old' },
      { default: 'other' },
      () =>
        useStore.setState({
          selectedHomeId: 'joined',
          selectedPantryId: 'joined-pantry',
        }),
    );

    expect(selection()).toMatchObject({
      selectedHomeId: 'joined',
      selectedPantryId: 'joined-pantry',
    });
  });
});
