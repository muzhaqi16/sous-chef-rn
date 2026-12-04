import { useStore } from '#store';
import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import { holdHomes } from '#/test-utils/fixtures/homeRows';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { useCurrentHome } from '../useCurrentHome';

holdListsInReplica();

beforeEach(() => {
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'member@example.com',
      emailVerified: true,
      onBoarded: true,
    },
    selectedHomeId: 'home-1',
    isHomeSelectionReady: true,
    isOnline: true,
    apiReachable: true,
  });
});

describe('useCurrentHome', () => {
  it('reads the selected home from the held homes', () => {
    holdHomes([{ id: 'home-1', name: 'Test Home' }]);

    const { result } = renderHookWithApollo(() => useCurrentHome());

    expect(result.current.currentHome?.name).toBe('Test Home');
    expect(result.current.homeCount).toBe(1);
  });

  it('counts no homes until every home reached is held', () => {
    const { result } = renderHookWithApollo(() => useCurrentHome());

    // A list the device never received is unknown, not empty.
    expect(result.current.homeCount).toBeNull();
  });
});
