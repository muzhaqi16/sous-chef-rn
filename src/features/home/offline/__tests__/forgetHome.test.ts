import { makeCache } from '#apollo/cache';
import { announceHouseholdLeft } from '#apollo/refetchEvents';
import { seedFragment } from '#/test-utils/apolloMockProvider';
import { holdHomes } from '#/test-utils/fixtures/homeRows';
import { writeUserSettings } from '#/test-utils/fixtures/userSettingsFixtures';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { gql } from '@apollo/client';
import { useStore } from '#store/index';
import { forgetHome } from '../forgetHome';

jest.mock('#apollo/refetchEvents', () => ({
  announceHouseholdLeft: jest.fn(),
}));

holdListsInReplica();

/**
 * The two homes the caller belongs to, held as rows, each also in Apollo's
 * cache as a join or an accept's answer leaves it.
 */
function clientWithHomes() {
  holdHomes([
    { id: 'h1', name: 'h1' },
    { id: 'h2', name: 'h2' },
  ]);
  const cache = makeCache();
  for (const id of ['h1', 'h2']) {
    seedFragment(cache, {
      fragment: gql`
        fragment ForgetHomeHeld on Home {
          id
          name
        }
      `,
      data: { __typename: 'Home', id, name: id },
    });
  }
  return { cache };
}

const holds = (client: { cache: { extract: () => object } }, id: string) =>
  `Home:${id}` in client.cache.extract();

beforeEach(() => {
  jest.mocked(announceHouseholdLeft).mockClear();
  useStore.setState({
    selectedHomeId: 'h1',
    selectedPantryId: 'p1',
    selectedShoppingListId: 'sl1',
    selectedMealPlanId: 'mp1',
  });
});

describe('forgetHome', () => {
  it('moves every pick off the home it forgets, onto the next home', () => {
    const client = clientWithHomes();

    expect(forgetHome(client.cache, 'h1')).toBe('h2');

    expect(holds(client, 'h1')).toBe(false);
    expect(useStore.getState()).toMatchObject({
      selectedHomeId: 'h2',
      selectedPantryId: null,
      selectedShoppingListId: null,
      selectedMealPlanId: null,
    });
  });

  it('moves the picks onto the account’s default home, when it holds it', () => {
    holdHomes([
      { id: 'h1', name: 'h1' },
      { id: 'h2', name: 'h2' },
      { id: 'h3', name: 'h3' },
    ]);
    writeUserSettings({}, { defaultHomeId: 'h3' });

    expect(forgetHome(makeCache(), 'h1')).toBe('h3');

    expect(useStore.getState().selectedHomeId).toBe('h3');
  });

  it('leaves the picks alone when another home is selected', () => {
    const client = clientWithHomes();

    expect(forgetHome(client.cache, 'h2')).toBeNull();

    expect(holds(client, 'h2')).toBe(false);
    expect(useStore.getState()).toMatchObject({
      selectedHomeId: 'h1',
      selectedShoppingListId: 'sl1',
      selectedMealPlanId: 'mp1',
    });
  });

  // What the household holds stays with it, the caller's own lists and plans
  // included, so every screen showing it is asked again.
  it('resyncs what the app shows', () => {
    const client = clientWithHomes();

    forgetHome(client.cache, 'h2');

    expect(announceHouseholdLeft).toHaveBeenCalledTimes(1);
  });
});
